const {randomUUID}=require('node:crypto');
const {BookingError,hash,iso,today,date}=require('./dangung-core.cjs');
const {OFFERS,BASE_GUESTS,EXTRA_GUEST_FEE,CLEANING_FEE,dayStart,partyInterval}=require('./dangung-party-offers.cjs');
const bookableOffers = [OFFERS.overnight, OFFERS.afternoon, OFFERS.evening];
const fail=(message,status=400)=>{throw new BookingError(message,status);};
const expired=(row,current)=>row.status==='requested'&&!!row.request_until&&new Date(row.request_until)<=current;
const guestActive="('requested','confirming','confirmed','cancelling')";
const active="('requested','confirming','confirmed','cancelling','blocked')";
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
function validatePartyConfig(value){
 if(!value||typeof value.enabled!=='boolean'||
 typeof value.refundTerms!=='string'||value.refundTerms.length>4000||(value.enabled&&value.refundTerms.trim().length<10)||
 !integer(value.maxGuests,8,80)||!integer(value.minLeadDays,1,30)||
 !Array.isArray(value.weekendDays)||value.weekendDays.length===0||new Set(value.weekendDays).size!==value.weekendDays.length||!value.weekendDays.every(d=>integer(d,0,6)))fail('파티룸 운영 조건을 확인해 주세요.');
 return {enabled:value.enabled,maxGuests:value.maxGuests,minLeadDays:value.minLeadDays,weekendDays:value.weekendDays,refundTerms:value.refundTerms.trim()};
}
async function partyClash(c,interval,now){
 const r=await c.query(`SELECT 1 FROM dangung_party_reservations WHERE status IN ${active} AND (status<>'requested' OR request_until>$3) AND start_minute<$2 AND end_minute>$1 LIMIT 1`,[interval.start,interval.end,now]);
 return Boolean(r.rows.length);
}
const nextDay=(day,n)=>new Date((dayStart(day)+n*1440)*60000).toISOString().slice(0,10);
function offerOf(value){if(!bookableOffers.some(offer=>offer.id===value))fail('파티룸 이용상품을 선택해 주세요.');return OFFERS[value];}
const isWeekend=(day,config)=>config.weekendDays.includes(new Date(day+'T00:00:00Z').getUTCDay());
function publicOrder(r,current){return {id:r.id,status:expired(r,current)?'expired':r.status,quote:r.quote,expiresAt:r.request_until,receiptUrl:r.receipt_url,refundAmount:r.status==='cancelled'?r.refund_amount:null};}
/** @param {any} pool @param {{now?:()=>Date, provider?:{confirm:(data:{orderId:string,paymentKey:string,amount:number})=>Promise<any>,lookup:(id:string)=>Promise<any>,cancel:(key:string,amount:number,reason:string,id:string)=>Promise<any>}|null, ready?:()=>boolean}} [options] */
function serviceParty(pool,{now=()=>new Date(),provider=null,ready=()=>Boolean(provider)}={}){
 async function tx(fn){
  const c=await pool.connect();try{await c.query('BEGIN');const {rows:[s]}=await c.query('SELECT config,version FROM dangung_party_settings WHERE id=1 FOR UPDATE');if(!s)fail('예약 설정을 준비 중입니다.',503);const result=await fn(c,s);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }
 function configFor(s){const cfg=s.config;if(!cfg?.enabled||!ready())fail('파티룸 온라인 예약은 아직 열리지 않았습니다.',409);return validatePartyConfig(cfg);}
 async function bookedDay(c,day,current){
  const r=await c.query(`SELECT 1 FROM dangung_party_reservations WHERE day=$1 AND (status IN ${guestActive} OR (status='blocked' AND offer_id='team-block')) AND (status<>'requested' OR request_until>$2) LIMIT 1`,[day,current]);
  return Boolean(r.rows.length);
 }
 async function dateGrid(config){
  const nowAt=now(),todayKey=today(nowAt),first=nextDay(todayKey,config.minLeadDays),last=nextDay(todayKey,180);
  const {rows}=await pool.query(`SELECT day::text AS day,status,offer_id,start_minute,end_minute FROM dangung_party_reservations
   WHERE status IN ${active} AND (status<>'requested' OR request_until>$3)
   AND end_minute>$1 AND start_minute<$2`,[dayStart(first),dayStart(last)+2880,nowAt]);
  const reserved=new Set(rows.filter(r=>r.status!=='blocked'||r.offer_id==='team-block').map(r=>r.day));
  const dates=[];
  for(let day=first;day<=last;day=nextDay(day,1)){
   const offers=reserved.has(day)?[]:bookableOffers.filter(offer=>{
    const {start,end}=partyInterval(day,offer);
    return !rows.some(r=>r.start_minute<end&&r.end_minute>start);
   });
   dates.push({day,available:offers.length>0,price:offers.length?Math.min(...offers.map(o=>isWeekend(day,config)?o.weekend:o.weekday)):null});
  }
  return {enabled:true,today:todayKey,first,last,maxGuests:config.maxGuests,dates};
 }
 function amount(day,offer,guests,config,version){
  if(!integer(guests,1,config.maxGuests))fail('이용 인원을 확인해 주세요.');
  const base=isWeekend(day,config)?offer.weekend:offer.weekday;
  const extra=Math.max(0,guests-BASE_GUESTS)*EXTRA_GUEST_FEE;
  return {day,offerId:offer.id,title:offer.title,start:offer.start,end:offer.end,guests,base,extra,cleaning:CLEANING_FEE,total:base+extra+CLEANING_FEE,refundTerms:config.refundTerms,version};
 }
 function verifyDay(day,cfg){
  const d=date(day), first=nextDay(today(now()),cfg.minLeadDays);
  if(d<first||d>nextDay(today(now()),180))fail('예약 가능 날짜를 선택해 주세요.');
  return d;
 }
 async function expire(c){await c.query("UPDATE dangung_party_reservations SET status='expired',updated_at=$1 WHERE status='requested' AND request_until<=$1",[now()]);}
 async function check(c,interval){
  if(await partyClash(c,interval,now()))fail('해당 시간대는 이미 예약되었거나 운영자가 확인 중입니다.',409);
 }
 async function availability(day){
  const {rows:[s]}=await pool.query('SELECT config,version FROM dangung_party_settings WHERE id=1');
  if(!s?.config?.enabled||!ready())return {enabled:false};
  const cfg=configFor(s);
  if(day===undefined)return dateGrid(cfg);
  return tx(async(c,current)=>{
   const live=configFor(current),d=verifyDay(day,live);
   const reserved=await bookedDay(c,d,now());
   const slots=[];
   for(const offer of bookableOffers){
    let available=!reserved;
    if(available)try{await check(c,partyInterval(d,offer));}catch(e){if(!(e instanceof BookingError)||e.status!==409)throw e;available=false;}
    slots.push({id:offer.id,available,price:isWeekend(d,live)?offer.weekend:offer.weekday});
   }
   return {enabled:true,day:d,maxGuests:live.maxGuests,version:current.version,refundTerms:live.refundTerms,slots};
  });
 }
 async function request(input,owner){
  return tx(async(c,s)=>{
   const version=input.version;
   if(!idPattern.test(input.requestId||'')||typeof input.buyerName!=='string'||input.buyerName.trim().length<2||input.buyerName.length>40||
    typeof input.buyerPhone!=='string'||!/^01[016789]\d{7,8}$/.test(input.buyerPhone)||typeof input.memo!=='string'||input.memo.length>300)fail('예약자 이름·휴대폰 번호·요청사항을 확인해 주세요.');
   const ownerHash=hash(owner);
   await expire(c);
   const {rows:[old]}=await c.query('SELECT * FROM dangung_party_reservations WHERE owner_hash=$1 AND request_id=$2',[ownerHash,input.requestId]);
   if(old){
    if(iso(old.day)!==input.day||old.offer_id!==input.offerId||old.guests!==input.guests||old.buyer_name!==input.buyerName.trim()||old.buyer_phone!==input.buyerPhone||old.memo!==input.memo||old.quote.total!==input.total)fail('이미 사용한 예약 요청입니다. 다시 진행해 주세요.',409);
    return publicOrder(old,now());
   }
   const offer=offerOf(input.offerId),cfg=configFor(s),day=verifyDay(input.day,cfg),q=amount(day,offer,input.guests,cfg,s.version);
   if(input.agreed!==true||version!==s.version||input.total!==q.total)fail('요금 또는 운영 조건이 변경되었습니다. 다시 확인해 주세요.',409);
   const {rows:[counts]}=await c.query("SELECT count(*)::int AS n FROM dangung_party_reservations WHERE (status IN ('confirming','cancelling') OR (status='requested' AND request_until>$3)) AND (owner_hash=$1 OR buyer_phone=$2)",[ownerHash,input.buyerPhone,now()]);
   if(counts.n>=2)fail('이미 접수된 예약 요청을 먼저 확인해 주세요.',409);
   if(await bookedDay(c,day,now()))fail('파티룸은 하루 한 팀만 이용할 수 있습니다. 다른 날짜를 선택해 주세요.',409);
   const interval=partyInterval(day,offer);
   await check(c,interval);
   const {rows:[r]}=await c.query(`INSERT INTO dangung_party_reservations(id,request_id,owner_hash,status,day,offer_id,start_minute,end_minute,guests,buyer_name,buyer_phone,memo,quote,request_until)
   VALUES($1,$2,$3,'requested',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,[randomUUID(),input.requestId,ownerHash,day,offer.id,interval.start,interval.end,input.guests,input.buyerName.trim(),input.buyerPhone,input.memo,JSON.stringify(q),new Date(now().getTime()+15*60000)]);
   return publicOrder(r,now());
  });
 }
 async function status(id,owner,byRequest=false){
  if(!idPattern.test(id||''))fail('예약 요청을 찾을 수 없습니다.',404);
  const {rows:[r]}=await pool.query(byRequest?
   'SELECT * FROM dangung_party_reservations WHERE request_id=$1 AND owner_hash=$2':
   'SELECT * FROM dangung_party_reservations WHERE id=$1 AND owner_hash=$2',[id,hash(owner)]);
  if(!r)fail('예약 요청을 찾을 수 없습니다.',404);
  return publicOrder(r,now());
 }
 async function configure(input){
  const cfg=validatePartyConfig(input.config);
  if(cfg.enabled&&!ready())fail('토스 실결제와 휴대폰 인증 설정을 확인해 주세요.',409);
  if(cfg.enabled&&input.existingReviewed!==true)fail('기존 예약 및 사용 불가 시간대를 먼저 등록해 주세요.');
  return tx(async(c,s)=>{
   if(input.version!==s.version)fail('운영 조건이 변경되었습니다. 새로고침해 주세요.',409);
   await c.query("UPDATE dangung_party_settings SET config=$1::jsonb,version=version+1 WHERE id=1",[JSON.stringify(cfg)]);
   await c.query('INSERT INTO dangung_audit(action,detail) VALUES($1,$2)',['party_settings_changed',JSON.stringify({enabled:cfg.enabled})]);
   return {ok:true};
  });
 }
 async function block(input){
  const day=date(input.day), legacyTeam=input.legacyTeam===true;
  if(day<today(now())||day>nextDay(today(now()),365)||!integer(input.start,0,1439)||!integer(input.end,1,2879)||input.end<=input.start||typeof input.memo!=='string'||input.memo.trim().length<1||input.memo.length>300)fail('차단 날짜·시간과 사유를 확인해 주세요.');
  return tx(async(c,s)=>{
   const interval={start:dayStart(day)+input.start,end:dayStart(day)+input.end};
   await expire(c);
   if(legacyTeam&&await bookedDay(c,day,now()))fail('이미 그 날짜에 파티룸 이용팀이 등록되어 있습니다.',409);
   await check(c,interval);
   const id=randomUUID();
   await c.query(`INSERT INTO dangung_party_reservations(id,request_id,owner_hash,status,day,offer_id,start_minute,end_minute,guests,buyer_name,buyer_phone,memo,quote)
   VALUES($1,$1,'admin-block','blocked',$2,$6,$3,$4,1,'운영 일정','',$5,'{}')`,[id,day,interval.start,interval.end,input.memo.trim(),legacyTeam?'team-block':'block']);
   return {ok:true,id};
  });
 }
 /** @param {any} c @param {string} id @param {string|null} [owner] */
 async function order(c,id,owner=null){
  if(typeof id!=='string'||!idPattern.test(id))fail('예약을 찾을 수 없습니다.',404);
  const {rows:[r]}=await c.query('SELECT * FROM dangung_party_reservations WHERE id=$1',[id]);
  if(!r||(owner!==null&&r.owner_hash!==hash(owner)))fail('예약을 찾을 수 없습니다.',404);
  return r;
 }
 async function audit(c,action,id,extra={}){
  await c.query('INSERT INTO dangung_audit(action,detail) VALUES($1,$2)',['party_'+action,JSON.stringify({id,...extra})]);
 }
 async function finish(id,p){
  return tx(async c=>{
   const r=await order(c,id);
   if(!p||p.orderId!==r.id||p.paymentKey!==r.payment_key||p.currency!=='KRW'||p.totalAmount!==r.quote.total)fail('토스 결제 정보와 예약 정보가 일치하지 않습니다. 결제하지 말고 문의해 주세요.',409);
   if(r.status==='confirming'){
    if(p.status==='DONE'&&p.balanceAmount===r.quote.total){
     const receipt=typeof p.receipt?.url==='string'&&p.receipt.url.startsWith('https://')?p.receipt.url:null;
     await c.query("UPDATE dangung_party_reservations SET status='confirmed',receipt_url=$2,paid_at=$3,updated_at=$3 WHERE id=$1",[id,receipt,now()]);
     await audit(c,'payment_confirmed',id);
    }else if(['ABORTED','EXPIRED'].includes(p.status)){
     await c.query("UPDATE dangung_party_reservations SET status='expired',updated_at=$2 WHERE id=$1",[id,now()]);
     await audit(c,'payment_expired',id);
    }else if(p.status==='CANCELED'&&p.balanceAmount===0){
     await c.query("UPDATE dangung_party_reservations SET status='cancelled',refund_amount=$2,updated_at=$3 WHERE id=$1",[id,r.quote.total,now()]);
     await audit(c,'payment_reversed',id);
    }
   }else if(r.status==='cancelling'||r.status==='confirmed'){
    const actual=r.quote.total-p.balanceAmount;
    const matched=integer(p.balanceAmount,0,r.quote.total)&&((actual===r.quote.total&&p.status==='CANCELED')||(actual>0&&actual<r.quote.total&&p.status==='PARTIAL_CANCELED'));
    if(matched&&(r.status==='cancelling'?actual===r.refund_amount:actual===r.quote.total)){
     await c.query("UPDATE dangung_party_reservations SET status='cancelled',refund_amount=$2,updated_at=$3 WHERE id=$1",[id,actual,now()]);
     await audit(c,'payment_refunded',id,{amount:actual});
    }
   }
   return publicOrder(await order(c,id),now());
  });
 }
 async function confirm(input,owner){
  if(typeof input.paymentKey!=='string'||input.paymentKey.length<10||input.paymentKey.length>300)fail('토스 결제 정보를 확인해 주세요.');
  const r=await tx(async c=>{
   const r=await order(c,input.orderId,owner);
   if(input.amount!==r.quote.total)fail('결제 금액이 일치하지 않습니다.',409);
   if(r.payment_key&&r.payment_key!==input.paymentKey)fail('이미 다른 결제 정보가 연결된 예약입니다.',409);
   if(r.status==='confirmed'||r.status==='cancelling'||r.status==='cancelled')return r;
   if(r.status==='requested'&&!expired(r,now())){
    await c.query("UPDATE dangung_party_reservations SET status='confirming',payment_key=$2,updated_at=$3 WHERE id=$1",[r.id,input.paymentKey,now()]);
    await audit(c,'payment_confirming',r.id);
   }else if(r.status!=='confirming')fail('결제 가능 시간이 만료되었습니다. 새로 결제하기 전에 예약 상태를 확인해 주세요.',409);
   return r;
  });
  if(!['requested','confirming'].includes(r.status))return publicOrder(r,now());
  try{
   return await finish(r.id,await provider.confirm({orderId:r.id,paymentKey:input.paymentKey,amount:r.quote.total}));
  }catch{
   // An interrupted approval may still have settled. Never release its slot on a failed lookup.
   return reconcile(r.id,owner);
  }
 }
 /** @param {string} id @param {string|null} [owner] */
 async function reconcile(id,owner=null){
  const r=await tx(c=>order(c,id,owner));
  if(!['confirming','confirmed','cancelling'].includes(r.status))return publicOrder(r,now());
  let payment;
  try{payment=await provider.lookup(id);}catch{fail('토스에서 결제 결과를 확인 중입니다. 중복 결제하지 말고 다시 확인해 주세요.',503);}
  return finish(id,payment);
 }
 async function cancel(id,amount,reason){
  if(typeof reason!=='string'||reason.trim().length<2||reason.length>200)fail('취소 사유를 입력해 주세요.');
  reason=reason.trim();
  const r=await tx(async c=>{
   const r=await order(c,id);
   if(!integer(amount,0,r.quote.total))fail('환불 금액을 확인해 주세요.');
   if(r.status==='cancelled')return r;
   if(r.status==='cancelling'){
    if(r.refund_amount!==amount||r.cancel_reason!==reason)fail('진행 중인 환불 내역을 먼저 확인해 주세요.',409);
    return r;
   }
   if(r.status!=='confirmed'||!r.payment_key||!r.paid_at)fail('토스 결제가 확정된 예약만 취소할 수 있습니다.',409);
   if(amount===0){
    await c.query("UPDATE dangung_party_reservations SET status='cancelled',refund_amount=0,cancel_reason=$2,updated_at=$3 WHERE id=$1",[id,reason,now()]);
    await audit(c,'cancelled_no_refund',id,{reason});
    return order(c,id);
   }
   await c.query("UPDATE dangung_party_reservations SET status='cancelling',refund_amount=$2,cancel_reason=$3,updated_at=$4 WHERE id=$1",[id,amount,reason,now()]);
   await audit(c,'refund_started',id,{amount,reason});
   return order(c,id);
  });
  if(r.status==='cancelled')return publicOrder(r,now());
  // Check the exact provider balance before submitting any refund, including retries.
  let current;
  try{current=await provider.lookup(r.id);}catch{fail('토스 환불 상태를 확인하지 못했습니다. 예약 시간을 유지하고 있으니 다시 확인해 주세요.',503);}
  const checked=await finish(r.id,current);
  if(checked.status==='cancelled')return checked;
  if(current.status!=='DONE'||current.balanceAmount!==r.quote.total)fail('토스에 다른 환불 내역이 있습니다. 기존 거래를 먼저 확인해 주세요.',409);
  try{return await finish(r.id,await provider.cancel(r.payment_key,amount,reason,r.id));}
  catch{return reconcile(r.id);}
 }
 async function releaseBlock(id){
  return tx(async c=>{
   const r=await order(c,id);
   if(r.status!=='blocked')fail('운영 차단만 해제할 수 있습니다.',409);
   await c.query("UPDATE dangung_party_reservations SET status='cancelled',updated_at=$2 WHERE id=$1",[id,now()]);
   await audit(c,'block_released',id);
   return {ok:true};
  });
 }
 async function admin(){
  const {rows:[s]}=await pool.query('SELECT config,version FROM dangung_party_settings WHERE id=1');
  const {rows}=await pool.query(`SELECT id,CASE WHEN status='requested' AND request_until<=$1 THEN 'expired' ELSE status END AS status,day::text AS day,offer_id,start_minute,end_minute,guests,buyer_name,buyer_phone,memo,quote,refund_amount,cancel_reason FROM dangung_party_reservations
   ORDER BY (status IN ('confirming','cancelling')) DESC, (status='requested' AND request_until>$1) DESC,created_at DESC LIMIT 300`,[now()]);
  return {version:s.version,config:s.config??null,reservations:rows};
 }
 return {availability,request,status,admin,configure,block,releaseBlock,confirm,reconcile,cancel};
}
module.exports={serviceParty,validatePartyConfig};
