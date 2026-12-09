const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {nightlyPrice,PRICING_PLAN,ORIGINAL_RANGES,PRICING_REVISION}=require('../lib/dangung-pricing.cjs');
const {roll}=require('../scripts/roll-dangung-calendar.cjs');
const {APPROVED_SETTINGS}=require('../lib/dangung-policy.cjs');
const {service}=require('../lib/dangung-core.cjs');
test('approved nightly prices: boundaries, Friday/Saturday stacking, summer and year-end',()=>{
 for(const [day,price] of [
 ['2026-09-16',450000],['2026-09-18',550000],['2026-09-19',550000],['2026-09-20',450000],
 ['2027-07-11',450000],['2027-07-12',550000],['2027-07-14',550000],['2027-07-15',550000],['2027-07-16',650000],['2027-07-24',650000],
 ['2027-07-25',600000],['2027-07-30',700000],['2027-08-09',600000],['2027-08-10',550000],['2027-08-24',550000],['2027-08-25',550000],['2027-08-27',650000],['2027-08-28',550000],['2027-08-29',450000],
 ['2026-12-23',450000],['2026-12-24',550000],['2026-12-25',550000],['2026-12-31',550000],['2027-01-01',550000],['2028-02-29',450000]
 ])assert.equal(nightlyPrice(day).price,price,day);
 assert.throws(()=>nightlyPrice('2027-02-29'));assert.throws(()=>nightlyPrice('garbage'));
 // Peak wins if a future editor overlaps annual ranges; no +100k/+150k double season charge.
 assert.equal(nightlyPrice('2027-07-30',{...PRICING_PLAN,shoulderRanges:[['07-01','08-31']]}).price,700000);
});
test('sale launch is atomic; rolling dates preserve pauses, overrides and booked quote amounts',async t=>{
 const db=new PGlite();let failUpdate=false;
 const query=async(sql,args)=>{if(failUpdate&&sql.startsWith('UPDATE dangung_settings')){failUpdate=false;throw Error('simulated write failure');}return db.query(sql,args);};
 const pool={query,connect:async()=>({query,release(){}})};
 const now=new Date('2026-09-15T01:00:00Z');
 try{
  await db.exec(fs.readFileSync('scripts/dangung.sql','utf8'));
  const {rows:[s]}=await db.query('SELECT config FROM dangung_settings WHERE id=1');
  await db.query('UPDATE dangung_settings SET config=$1',[JSON.stringify({...s.config,...APPROVED_SETTINGS})]);
  await t.test('scheduled extension never opens a not-yet-launched sale',async()=>{
   assert.equal((await roll(pool,{now})).skipped,true);
   assert.equal((await db.query('SELECT count(*)::int n FROM dangung_dates')).rows[0].n,0);
  });
  await t.test('failure rolls back date generation and sale activation together',async()=>{
   failUpdate=true;await assert.rejects(roll(pool,{launch:true,now}));
   assert.equal((await db.query('SELECT count(*)::int n FROM dangung_dates')).rows[0].n,0);
   assert.equal((await db.query('SELECT config FROM dangung_settings')).rows[0].config.enabled,false);
  });
  await t.test('launch opens September 16 onward with 365 priced nights',async()=>{
   const r=await roll(pool,{launch:true,now});assert.equal(r.opened,true);assert.equal(r.enabled,true);assert.equal(r.inserted,365);assert.equal(r.first,'2026-09-16');assert.equal(r.last,'2027-09-15');
   const api=service(pool,{}, {now:()=>now});
   const q=await api.getQuote({checkIn:'2026-09-18',checkOut:'2026-09-21',guests:8,infants:2,bbq:true,monitor:false});
   assert.equal(q.lodging,1550000);assert.equal(q.extra,40000);assert.equal(q.total,1640000);assert.equal(q.depositAmount,100000);
   const {randomUUID}=require('node:crypto');
   const rsv=await api.reserve({...q,buyerName:'격리테스트',buyerPhone:'01000000000',memo:'',requestId:randomUUID(),bbq:true,monitor:false,amount:q.total,agreed:true},'isolated-owner');
   await api.setDates({start:'2026-09-18',end:'2026-09-19',weekdayPrice:770000,weekendPrice:770000,season:'관리자 수정',available:false});
   await roll(pool,{launch:true,now});
   assert.equal((await api.status(rsv.id,'isolated-owner')).amount,1640000);
  });
  await t.test('repeated deploy is idempotent and does not reopen admin-paused sales or dates',async()=>{
   await db.query("UPDATE dangung_settings SET config=jsonb_set(config,'{enabled}','false')");
   const before=(await db.query('SELECT version FROM dangung_settings')).rows[0].version;
   const r=await roll(pool,{launch:true,now});assert.equal(r.enabled,false);assert.equal(r.inserted,0);assert.equal(r.opened,false);
   assert.equal((await db.query('SELECT version FROM dangung_settings')).rows[0].version,before);
   const d=(await db.query("SELECT * FROM dangung_dates WHERE day='2026-09-18'")).rows[0];assert.equal(d.price,770000);assert.equal(d.available,false);
  });
  await t.test('next-day extension uses KST and inserts only one new night without enabling sale',async()=>{
   const r=await roll(pool,{now:new Date('2026-09-15T15:00:00Z')});assert.equal(r.first,'2026-09-17');assert.equal(r.last,'2027-09-16');assert.equal(r.inserted,1);assert.equal(r.enabled,false);
  });
 }finally{await db.close();}
});

test('season revision atomically updates generated dates while preserving bookings, closures and admin overrides',async()=>{
 const db=new PGlite();let fail=false;
 const query=async(sql,args)=>{if(fail&&sql.startsWith('UPDATE dangung_settings')){fail=false;throw Error('simulated migration failure');}return db.query(sql,args);};
 const pool={query,connect:async()=>({query,release(){}})},now=new Date('2026-09-15T01:00:00Z');
 try{
  await db.exec(fs.readFileSync('scripts/dangung.sql','utf8'));
  const {rows:[s]}=await db.query('SELECT config FROM dangung_settings WHERE id=1');
  await db.query('UPDATE dangung_settings SET config=$1',[JSON.stringify({...s.config,...APPROVED_SETTINGS})]);
  await roll(pool,{launch:true,now});
  const oldPlan={...PRICING_PLAN,...ORIGINAL_RANGES};
  await db.query("UPDATE dangung_settings SET config=jsonb_set(config-'pricingRevision','{pricingPlan}',$1)",[JSON.stringify(oldPlan)]);
  for(const day of ['2027-07-12','2027-07-13','2027-07-14','2027-08-25','2027-08-26','2027-08-27']){
   const old=nightlyPrice(day,oldPlan);await db.query('UPDATE dangung_dates SET price=$2,season=$3 WHERE day=$1',[day,old.price,old.season]);
  }
  const api=service(pool,{}, {now:()=>now});
  const q=await api.getQuote({checkIn:'2027-07-12',checkOut:'2027-07-13',guests:6,infants:0,bbq:false,monitor:false});
  const rsv=await api.reserve({...q,buyerName:'격리테스트',buyerPhone:'01000000000',memo:'',requestId:require('node:crypto').randomUUID(),bbq:false,monitor:false,amount:q.total,agreed:true},'migration-test');
  await db.query("UPDATE dangung_dates SET available=false WHERE day='2027-07-13'");
  await db.query("UPDATE dangung_dates SET price=770000 WHERE day='2027-07-14'");
  // An explicit admin edit equal to the old generated value must also be preserved.
  await api.setDates({start:'2027-08-25',end:'2027-08-26',weekdayPrice:450000,weekendPrice:550000,season:'일반 · 일~목',available:true});
  await db.query("UPDATE dangung_settings SET config=jsonb_set(config,'{enabled}','false')");
  fail=true;await assert.rejects(roll(pool,{launch:true,now}));
  assert.equal((await db.query("SELECT price FROM dangung_dates WHERE day='2027-08-27'")).rows[0].price,550000);
  assert.equal((await db.query('SELECT config FROM dangung_settings')).rows[0].config.pricingRevision,undefined);
  assert.equal((await db.query("SELECT count(*)::int n FROM dangung_audit WHERE action='pricing_plan_updated'")).rows[0].n,0);
  const result=await roll(pool,{launch:true,now});assert.equal(result.revised,true);assert.equal(result.repriced,2);assert.equal(result.enabled,false);
  const d=async day=>(await db.query('SELECT price,available FROM dangung_dates WHERE day=$1',[day])).rows[0];
  assert.equal((await d('2027-07-12')).price,450000);assert.equal((await api.status(rsv.id,'migration-test')).amount,450000);
  assert.equal((await d('2027-07-13')).available,false);assert.equal((await d('2027-07-14')).price,770000);
  assert.equal((await d('2027-08-25')).price,450000);assert.equal((await d('2027-08-26')).price,550000);assert.equal((await d('2027-08-27')).price,650000);
  const config=(await db.query('SELECT config FROM dangung_settings')).rows[0].config;
  assert.equal(config.pricingRevision,PRICING_REVISION);assert.deepEqual(config.pricingPlan.shoulderRanges,PRICING_PLAN.shoulderRanges);
  assert.equal((await roll(pool,{launch:true,now})).revised,false);
 }finally{await db.close();}
});

test('offer rollout changes future automatic rates and new quotes, retaining seasonal rules and established reservations',async()=>{
 const db=new PGlite(),query=(sql,args)=>db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const now=new Date('2026-11-30T02:30:00Z'),api=service(pool,{}, {now:()=>now});
 try{
  await db.exec(fs.readFileSync('scripts/dangung.sql','utf8'));
  await query('UPDATE dangung_settings SET config=config || $1::jsonb',[JSON.stringify(APPROVED_SETTINGS)]);
  await roll(pool,{launch:true,now});
  const old=await api.calendar();
  const reserveInput={checkIn:'2026-12-01',checkOut:'2026-12-02',guests:8,bbq:false,memo:'',buyerName:'격리 테스트',buyerPhone:'01000000000',requestId:require('node:crypto').randomUUID(),agreed:true};
  const oldQuote=await api.getQuote(reserveInput);
  const saved=await api.reserve({...reserveInput,version:oldQuote.version,amount:oldQuote.total},'test-owner');
  await api.setDates({start:'2026-12-05',end:'2026-12-06',weekdayPrice:550000,weekendPrice:550000,season:'일반 · 금·토',available:true});
  await api.setDates({start:'2026-12-07',end:'2026-12-08',weekdayPrice:370000,weekendPrice:370000,season:'판매 중지',available:false});
  assert.equal((await roll(pool,{now})).offerRatesChanged,false);
  const rolled=await roll(pool,{launch:true,offerRates:true,now});assert.equal(rolled.offerRatesChanged,true);assert.ok(rolled.offerRatesRepriced>0);
  const after=await api.calendar(),get=day=>after.dates.find(d=>d.day===day);
  assert.equal(after.config.baseGuests,8);assert.equal(after.config.cleaningFee,50000);assert.equal(after.config.extraGuestFee,20000);
  for(const [day,price] of [['2026-12-02',290000],['2026-12-04',350000],['2026-12-05',550000],['2026-12-07',370000],['2026-12-24',390000],['2027-07-25',440000],['2027-07-30',500000]])assert.equal(get(day).price,price,day);
  assert.equal(get('2026-12-07').available,false);
  for(const night of ['2027-01-01','2027-01-02'])assert.equal(get(night).available,false);
  assert.equal(get('2027-01-03').available,true);
  assert.equal(get('2026-12-01').occupied,true);
  const oldSaved=await api.status(saved.id,'test-owner');assert.equal(oldSaved.amount,490000);assert.equal(oldSaved.quote.cleaning,undefined);
  const oldRetried=await api.reserve({...reserveInput,version:oldQuote.version,amount:oldQuote.total},'test-owner');assert.equal(oldRetried.id,saved.id);
  const input={checkIn:'2026-12-02',checkOut:'2026-12-05',guests:8,bbq:false};
  await assert.rejects(api.getQuote(input),e=>e.status===409&&e.message.includes('새로고침'));
  const q=await api.getQuote({...input,pricingDisplay:2});
  assert.equal(q.lodging,930000);assert.equal(q.extra,0);assert.equal(q.cleaning,50000);assert.equal(q.total,980000);assert.equal(q.depositAmount,100000);
  const q9=await api.getQuote({...input,pricingDisplay:2,guests:9,monitor:false,bbq:true});
  assert.equal(q9.extra,20000);assert.equal(q9.total,1050000);
  const stale={...reserveInput,...input,pricingDisplay:2,requestId:require('node:crypto').randomUUID(),version:old.version,amount:q.total};
  await assert.rejects(api.reserve(stale,'test-owner'),e=>e.status===409);
  await assert.rejects(api.settings(old.config,old.version),e=>e.status===409);
  const newSaved=await api.reserve({...stale,version:q.version},'test-owner');
  assert.equal(newSaved.quote.cleaning,50000);assert.equal(newSaved.amount,980000);
  assert.equal((await roll(pool,{launch:true,offerRates:true,now})).offerRatesChanged,false);
  assert.equal((await api.calendar()).version,after.version);
  assert.equal((await query("SELECT count(*)::int n FROM dangung_audit WHERE action='offer_rates_updated'")).rows[0].n,1);
 }finally{await db.close();}
});
