const {today,validateConfig}=require('../lib/dangung-core.cjs');
const {LAUNCH_REVISION,PRICING_REVISION,ORIGINAL_RANGES,PRICING_PLAN,nightlyPrice}=require('../lib/dangung-pricing.cjs');
const add=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
// Settings lock shared with booking. Routine extension adds only new dates; explicit revisions preserve overrides and bookings.
const NOVEMBER_RATES='2026-11-30-offer-rates-v1';

async function applyOfferRates(c,config,first){
 if(config.offerRateRevision===NOVEMBER_RATES)return {config,repriced:0,changed:false};
 const previous=config.pricingPlan;
 if(!previous||JSON.stringify(previous.weekendDays)!=='[5,6]'||!Array.isArray(previous.shoulderRanges)||!Array.isArray(previous.peakRanges))throw Error('Current Dangung pricing plan could not be safely identified');
 const plan={...previous,basePrice:290000,weekendSurcharge:60000};
 const next={...config,pricingPlan:plan,baseGuests:8,extraGuestFee:20000,cleaningFee:50000,offerRateRevision:NOVEMBER_RATES};
 validateConfig(next);
 const {rows:existing}=await c.query('SELECT day::text,price,season FROM dangung_dates WHERE day >= $1 AND available ORDER BY day',[first]);
 const changes=existing.flatMap(row=>{
  const old=nightlyPrice(row.day,previous),price=nightlyPrice(row.day,plan).price;
  return row.price===old.price&&row.season===old.season&&row.price!==price?[{day:row.day,price,oldPrice:row.price,season:row.season}]:[];
 });
 // The settings lock is shared with booking/admin writes. The reservation's quote, paid amount and occupancy are untouched.
 const result=changes.length?await c.query(`UPDATE dangung_dates d SET price=x.price
 FROM jsonb_to_recordset($1::jsonb) AS x(day date,price integer,"oldPrice" integer,season text)
 WHERE d.day=x.day AND d.price=x."oldPrice" AND d.season=x.season AND d.available
 AND NOT EXISTS(SELECT 1 FROM dangung_audit a WHERE a.action='dates_changed' AND d.day::text >= a.detail->>'start' AND d.day::text < a.detail->>'end')
 RETURNING d.day`,[JSON.stringify(changes)]):{rows:[]};
 const repriced=result.rows.length;
 await c.query('INSERT INTO dangung_audit(action,detail) VALUES($1,$2)',['offer_rates_updated',JSON.stringify({revision:NOVEMBER_RATES,first,previousPlan:previous,plan,repriced})]);
 return {config:next,repriced,changed:true};
}

async function roll(pool,{launch=false,offerRates=false,now=new Date()}={}){
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const {rows:[settings]}=await c.query('SELECT * FROM dangung_settings WHERE id=1 FOR UPDATE');
  if(!settings)throw Error('Dangung settings missing');
  let config=settings.config;
  const initial=launch&&!config.saleLaunchRevision;
  if(initial){
   config={...config,enabled:true,saleLaunchRevision:LAUNCH_REVISION,saleStart:'2026-09-16',rollingCalendar:true,pricingRevision:PRICING_REVISION,pricingPlan:PRICING_PLAN};
   validateConfig(config);
  }
  if(config.saleLaunchRevision!==LAUNCH_REVISION||!config.rollingCalendar){
   if(offerRates&&config.offerRateRevision!==NOVEMBER_RATES)throw Error('Dangung offer rates not applied: rolling sale pricing is not active');
   await c.query('COMMIT');return {skipped:true};
  }
  const first=[config.saleStart,add(today(now),config.minLeadDays)].sort().at(-1),last=add(today(now),365);
  let revised=false,repriced=0;
  // Explicit deployment migration only; never change admin-managed periods or nightly overrides.
  if(launch&&!config.pricingRevision&&Object.keys(ORIGINAL_RANGES).every(k=>JSON.stringify(config.pricingPlan?.[k])===JSON.stringify(ORIGINAL_RANGES[k]))){
   const previous=config.pricingPlan;
   config={...config,pricingRevision:PRICING_REVISION,pricingPlan:{...previous,shoulderRanges:PRICING_PLAN.shoulderRanges,peakRanges:PRICING_PLAN.peakRanges}};
   const {rows:existing}=await c.query('SELECT day::text FROM dangung_dates WHERE day >= $1 ORDER BY day',[first]);
   for(const {day} of existing){
    const old=nightlyPrice(day,previous),next=nightlyPrice(day,config.pricingPlan);
    if(old.price===next.price&&old.season===next.season)continue;
    const changed=await c.query(`UPDATE dangung_dates d SET price=$2,season=$3
     WHERE d.day=$1 AND d.available AND d.price=$4 AND d.season=$5
     AND NOT EXISTS(SELECT 1 FROM dangung_occupancy o WHERE o.day=d.day)
     AND NOT EXISTS(SELECT 1 FROM dangung_audit a WHERE a.action='dates_changed'
       AND d.day::text >= a.detail->>'start' AND d.day::text < a.detail->>'end') RETURNING day`,[day,next.price,next.season,old.price,old.season]);
    repriced+=changed.rows.length;
   }
   revised=true;
   await c.query('INSERT INTO dangung_audit(action,detail) VALUES($1,$2)',['pricing_plan_updated',JSON.stringify({revision:PRICING_REVISION,previous,plan:config.pricingPlan,repriced})]);
  }
  const offer=offerRates?await applyOfferRates(c,config,first):{config,repriced:0,changed:false};
  config=offer.config;
  const dates=[];
  for(let day=first;day<=last;day=add(day,1))dates.push(nightlyPrice(day,config.pricingPlan));
  const inserted=await c.query(`INSERT INTO dangung_dates(day,price,season,available)
   SELECT x.day,x.price,x.season,x.available FROM jsonb_to_recordset($1::jsonb) AS x(day date,price integer,season text,available boolean)
   ON CONFLICT(day) DO NOTHING RETURNING day`,[JSON.stringify(dates)]);
  let closedNewYear=false;
  if(launch && first<='2027-01-02' && last>='2027-01-02'){
   const audit='house_jan_1_2_2027_closed';
   const previous=await c.query('SELECT 1 FROM dangung_audit WHERE action=$1 LIMIT 1',[audit]);
   if(!previous.rows.length){
    const nights=['2027-01-01','2027-01-02'];
    await c.query('UPDATE dangung_dates SET available=false WHERE day=ANY($1::date[])',[nights]);
    await c.query('INSERT INTO dangung_audit(action,detail) VALUES($1,$2)',[audit,JSON.stringify({nights})]);
    closedNewYear=true;
   }
  }
  if(initial||revised||offer.changed||inserted.rows.length||closedNewYear){
   await c.query('UPDATE dangung_settings SET config=$1,version=version+1 WHERE id=1',[JSON.stringify(config)]);
   if(initial||inserted.rows.length)await c.query('INSERT INTO dangung_audit(action,detail) VALUES($1,$2)',[initial?'sale_opened':'calendar_extended',JSON.stringify({revision:LAUNCH_REVISION,first,last,inserted:inserted.rows.length})]);
  }
  await c.query('COMMIT');
  return {enabled:config.enabled,first,last,inserted:inserted.rows.length,opened:initial,revised,repriced,offerRatesChanged:offer.changed,offerRatesRepriced:offer.repriced,offerRateRevision:config.offerRateRevision};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
module.exports={roll};
if(require.main===module){
 require('@next/env').loadEnvConfig(process.cwd(),false);
 const {Pool}=require('pg');
 const launch=process.argv.includes('--launch');
 // The production deploy already calls --launch after rebuilding and restarting the checkout.
 // Routine calendar extension never runs the price revision.
 const offerRates=launch;
 if(launch&&(!process.env.TOSS_CLIENT_KEY?.startsWith('live_ck_')||!process.env.TOSS_SECRET_KEY?.startsWith('live_sk_')))throw Error('Live payment configuration required');
 if(!process.env.SHOP_DATABASE_URL)throw Error('Shop database required');
 const pool=new Pool({connectionString:process.env.SHOP_DATABASE_URL,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
 roll(pool,{launch,offerRates}).then(r=>console.log('Dangung calendar: '+JSON.stringify(r))).catch(()=>{console.error('Dangung calendar update failed; transaction rolled back');process.exitCode=1;}).finally(()=>pool.end());
}
