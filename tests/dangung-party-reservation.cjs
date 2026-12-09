'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {randomUUID}=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');
const {serviceParty}=require('../lib/dangung-party.cjs');
const {service}=require('../lib/dangung-core.cjs');
const {APPROVED_SETTINGS}=require('../lib/dangung-policy.cjs');
const {OFFERS}=require('../lib/dangung-party-offers.cjs');
const {load}=require('./support/load.cjs');

test('separate party slots, overnight boundaries, serialized writes, idempotency and Toss-backed automatic confirmation',async()=>{
 const db=new PGlite(),query=(sql,args)=>db.query(sql,args);
 let queue=Promise.resolve();
 const pool={query,connect:async()=>{const pending=queue;let release;queue=new Promise(r=>{release=r;});await pending;return {query,release};}};
 const start=new Date('2026-11-30T02:00:00Z');let now=start;
 const payments=new Map();let calls=0,behavior='normally',cancelCalls=0;
 const provider={
  async confirm({orderId,paymentKey,amount}){
   calls++;
   const p={orderId,paymentKey,totalAmount:amount,balanceAmount:amount,currency:'KRW',status:'DONE',receipt:{url:'https://receipt.example/test'}};
   if(behavior==='notFound')throw Error('result unavailable');
   if(behavior==='mismatch')return {...p,totalAmount:amount+1};
   payments.set(orderId,p);
   if(behavior==='timeout')throw Error('gateway response lost');
   return p;
  },
  async lookup(id){if(!payments.has(id))throw Error('not found');return payments.get(id);},
  async cancel(key,amount,reason,id){
   cancelCalls++;const old=payments.get(id);
   const p={...old,balanceAmount:old.totalAmount-amount,status:amount===old.totalAmount?'CANCELED':'PARTIAL_CANCELED'};
   payments.set(id,p);if(behavior==='timeout')throw Error('lost response');return p;
  },
 };
 const party=serviceParty(pool,{now:()=>now,provider});const house=service(pool,{}, {now:()=>now});
 const config={enabled:true,maxGuests:16,minLeadDays:1,weekendDays:[5,6],refundTerms:'테스트 전용 파티룸 취소 환불 규정입니다.'};
 const req=(day,offerId,total,guests=8)=>({action:'request',day,offerId,total,version:2,guests,buyerName:'격리 테스트',buyerPhone:'01000000001',memo:'',requestId:randomUUID(),agreed:true});
 try{
  await db.exec(fs.readFileSync('scripts/dangung-party.sql','utf8'));await db.exec(fs.readFileSync('scripts/dangung-party.sql','utf8'));
  await db.exec(fs.readFileSync('scripts/dangung.sql','utf8'));
  await query('UPDATE dangung_settings SET config=config||$1::jsonb',[JSON.stringify({...APPROVED_SETTINGS,enabled:true})]);
  await house.setDates({start:'2026-12-01',end:'2026-12-10',weekdayPrice:290000,weekendPrice:350000,available:true,season:'fixture'});
  assert.deepEqual(await party.availability(),{enabled:false});
  await assert.rejects(party.configure({config,version:1}),e=>e.status===400);
  await assert.rejects(party.configure({config:{...config,refundTerms:''},version:1,existingReviewed:true}),e=>e.status===400);
  await party.configure({config,version:1,existingReviewed:true});
  const partyVersion=(await party.admin()).version, houseVersion=(await house.calendar()).version;
  assert.equal(partyVersion,2);
  assert.equal((await party.availability()).first,'2026-12-01');
  assert.throws(()=>OFFERS.overnight.to=1,TypeError);
  const closed=req('2026-11-30','afternoon',230000);await assert.rejects(party.request(closed,'closed'),e=>e.status===400);
  await assert.rejects(party.request(req('2026-12-01','afternoon',1),'tamper'),e=>e.status===409);
  await assert.rejects(party.request(req('2026-12-01','daytime',300000),'retired'),e=>e.status===400);
  const daytime=req('2026-12-01','afternoon',230000);
  const eveningCandidate={...req('2026-12-01','evening',280000),buyerPhone:'01000000002'};
  const raced=await Promise.allSettled([party.request(daytime,'one'),party.request(eveningCandidate,'two')]);
  assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(raced[1].reason.status,409);
  const received=raced[0].value;
  assert.equal((await party.request(daytime,'one')).id,received.id);
  await assert.rejects(party.status(received.id,'two'),e=>e.status===404);
  assert.equal((await party.status(daytime.requestId,'one',true)).id,received.id);
  assert.equal((await party.availability('2026-12-01')).slots.find(x=>x.id==='evening').available,false);
  const direct=randomUUID();
  await assert.rejects(query(`INSERT INTO dangung_party_reservations(id,request_id,owner_hash,status,day,offer_id,start_minute,end_minute,guests,buyer_name,buyer_phone,memo,quote,request_until)
   SELECT $1,$1,'fixture','requested',day,'evening',start_minute+510,start_minute+750,8,buyer_name,buyer_phone,'','{}',request_until FROM dangung_party_reservations WHERE id=$2`,[direct,received.id]),
   e=>e.code==='23505' && (e.constraint==='dangung_party_one_team_per_day' || e.message.includes('dangung_party_one_team_per_day')));

  assert.equal((await party.availability('2026-12-01')).slots.find(x=>x.id==='overnight').available,false);
  const h={checkIn:'2026-12-01',checkOut:'2026-12-02',guests:6,bbq:false,buyerName:'다른 테스트',buyerPhone:'01000000003',memo:'',requestId:randomUUID(),agreed:true};
  const q=await house.getQuote(h);
  assert.equal(q.version,houseVersion);
  assert.equal((await house.reserve({...h,amount:q.total,version:q.version},'lodging-owner')).status,'pending');
  const pay=(r,key,amount=r.quote.total)=>({paymentKey:key,orderId:r.id,amount});
  const receipt=pay(received,'test-payment-a-123');
  await assert.rejects(party.confirm(receipt,'two'),e=>e.status===404);
  await assert.rejects(party.confirm({...receipt,amount:1},'one'),e=>e.status===409);
  assert.equal(calls,0);
  behavior='timeout';
  assert.equal((await party.confirm(receipt,'one')).status,'confirmed','lost success resolves by authoritative payment lookup');
  behavior='normally';
  assert.equal((await party.confirm(receipt,'one')).status,'confirmed');
  assert.equal(calls,1);
  assert.equal((await party.status(received.id,'one')).quote.refundTerms,config.refundTerms);
  await assert.rejects(party.confirm(pay(received,'different-payment-key'),'one'),e=>e.status===409);
  await assert.rejects(party.releaseBlock(received.id),e=>e.status===409);
  await assert.rejects(party.request({...req('2026-12-01','evening',280000),buyerPhone:'01000000004'},'different-evening'), e=>e.status===409);
  assert.deepEqual((await party.availability()).dates[0],{day:'2026-12-01',available:false,price:null});
  const eve=await party.request({...req('2026-12-02','evening',280000),buyerPhone:'01000000004'},'evening');
  assert.equal((await party.status(eve.id,'evening')).status,'requested');
  const overnight=await party.request({...req('2026-12-04','overnight',460000,9),buyerPhone:'01000000005'},'night');
  assert.equal(overnight.quote.base,390000);assert.equal(overnight.quote.extra,20000);
  assert.equal(overnight.quote.cleaning,50000);assert.equal(overnight.quote.total,460000);
  const nightPay=pay(overnight,'test-payment-night');
  behavior='mismatch';
  await assert.rejects(party.confirm(nightPay,'night'),e=>e.status===503);
  assert.equal((await party.status(overnight.id,'night')).status,'confirming');
  assert.equal((await party.availability('2026-12-04')).slots.find(x=>x.id==='overnight').available,false);
  behavior='normally';
  assert.equal((await party.confirm(nightPay,'night')).status,'confirmed');
  const date5=await party.availability('2026-12-05');
  assert.equal(date5.slots.find(r=>r.id==='afternoon').available,true,'14:30 follows 10:30 exit');
  const morning=await party.block({day:'2026-12-05',start:660,end:1140,memo:'기존 문의 예약'});
  await assert.rejects(party.block({day:'2026-12-05',start:900,end:1000,memo:'overlap'}),e=>e.status===409);
  assert.equal((await party.availability('2026-12-05')).slots.find(r=>r.id==='afternoon').available,false);
  await party.releaseBlock(morning.id);
  assert.equal((await party.availability('2026-12-05')).slots.find(r=>r.id==='afternoon').available,true);
  const extension=await party.block({day:'2026-12-01',start:1140,end:1200,memo:'기존 데이타임 연장'});
  await party.releaseBlock(extension.id);
  await assert.rejects(party.block({day:'2026-12-01',start:1170,end:1410,memo:'다른 전화 이용팀',legacyTeam:true}),e=>e.status===409);
  const legacy=await party.block({day:'2026-12-08',start:660,end:1140,memo:'기존 전화 이용팀',legacyTeam:true});
  assert.equal((await party.availability()).dates.find(x=>x.day==='2026-12-08').available,false);
  assert.equal((await party.availability('2026-12-08')).slots.every(x=>!x.available),true);
  await assert.rejects(party.request({...req('2026-12-08','evening',280000),buyerPhone:'01000000010'},'online'),e=>e.status===409);
  await party.releaseBlock(legacy.id);
  assert.equal((await party.availability()).dates.find(x=>x.day==='2026-12-08').available,true);
  const before=await party.block({day:'2026-12-06',start:1140,end:1200,memo:'기존 데이타임 연장'});
  await assert.rejects(party.request({...req('2026-12-06','evening',280000),buyerPhone:'01000000008'},'other'),e=>e.status===409);
  await party.releaseBlock(before.id);
  const uncertain=await party.request({...req('2026-12-07','evening',280000),buyerPhone:'01000000009'},'uncertain');
  behavior='notFound';
  await assert.rejects(party.confirm(pay(uncertain,'test-uncertain-key'),'uncertain'),e=>e.status===503);
  now=new Date(start.getTime()+16*60000);
  assert.equal((await party.availability('2026-12-07')).slots.find(x=>x.id==='evening').available,false);
  await assert.rejects(party.reconcile(uncertain.id,'uncertain'),e=>e.status===503);
  payments.set(uncertain.id,{orderId:uncertain.id,paymentKey:'test-uncertain-key',totalAmount:280000,balanceAmount:280000,currency:'KRW',status:'EXPIRED'});
  assert.equal((await party.reconcile(uncertain.id,'uncertain')).status,'expired');
  assert.equal((await party.availability('2026-12-07')).slots.find(x=>x.id==='evening').available,true);
  assert.equal((await party.status(eve.id,'evening')).status,'expired');
  await assert.rejects(party.confirm(pay(eve,'test-payment-eve'),'evening'),e=>e.status===409);
  const replacement=await party.request({...req('2026-12-02','evening',280000),buyerPhone:'01000000006'},'replacement');
  assert.notEqual(replacement.id,eve.id);
  assert.equal((await party.availability()).dates.find(x=>x.day==='2026-12-02').available,false);
  assert.equal((await house.calendar()).version,houseVersion);
  assert.equal((await party.status(received.id,'one')).status,'confirmed');
  await assert.rejects(party.cancel(received.id,1.5,'소수점 차단'),e=>e.status===400);
  behavior='timeout';
  const refund=await party.cancel(received.id,40000,'테스트 부분 환불');
  assert.equal(refund.status,'cancelled');
  assert.equal(refund.refundAmount,40000);
  assert.equal((await party.cancel(received.id,40000,'테스트 부분 환불')).status,'cancelled');
  assert.equal(cancelCalls,1);
  assert.equal((await party.availability()).dates.find(x=>x.day==='2026-12-01').available,true);
 }finally{await db.close();}
});

test('party API requires phone proof, an existing private browser token, and separate admin access',async()=>{
 let phone=false,requestCalls=0,ownerCalls=[],adminCalls=0;
 const srv={guard:async(_r,admin)=>{if(admin){adminCalls++;throw Error('not an authorized admin');}},body:r=>r.json(),owner:async create=>{ownerCalls.push(create);return 'browser';},failure:e=>Response.json({error:e.message},{status:e.status||503})};
 const party={availability:async()=>({enabled:true}),request:async(_body,owner)=>{requestCalls++;assert.equal(owner,'browser');return {status:'requested'};},status:async()=>({status:'confirmed'})};
 const mocks={'@/lib/db-shop':{},'@/lib/dangung-server':srv,'@/lib/dangung-party-server':{party,partyPaymentReady:()=>true},'@/lib/phone-verify':{isPhoneVerified:async()=>phone},'next/headers':{cookies:async()=>({get:()=>({value:'test'})})}};
 const pub=load('app/api/dangung/party/route.ts',mocks),adm=load('app/api/admin/dangung/party/route.ts',mocks);
 const url='https://shop.blendpunch.com/api/dangung/party';
 await pub.GET(new Request(url));assert.deepEqual(ownerCalls,[true]);
 const send=()=>pub.POST(new Request(url,{method:'POST',body:JSON.stringify({action:'request',buyerPhone:'01000000001'})}));
 assert.equal((await send()).status,400);assert.equal(requestCalls,0);
 phone=true;assert.equal((await send()).status,200);assert.equal(requestCalls,1);assert.deepEqual(ownerCalls,[true,undefined]);
 assert.equal((await adm.GET()).status,503);assert.equal(adminCalls,1);
});

test('Toss result page passes approval data once and never approves a failed return',async()=>{
 const React=require('react');
 const old={fetch:global.fetch,location:global.location,history:global.history};
 const id='1a2b7d16-2ffc-4f91-95ce-ac66d1af3131';
 const quote={day:'2026-12-01',title:'파티룸 데이타임',start:'11:00',end:'19:00',guests:8,total:300000,refundTerms:'테스트용 취소·환불 조건입니다.'};
 let cursor=0,values=[],effects=[],calls=[];
 const react={...React,useState(i){const n=cursor++;if(!(n in values))values[n]=i;return [values[n],v=>{values[n]=v;}];},
  useRef(i){const n=cursor++;if(!(n in values))values[n]={current:i};return values[n];},useEffect(f){effects.push(f);}};
 const View=load('components/dangung/PartyResult.tsx',{react}).default;
 const render=()=>{cursor=0;effects=[];return View();};
 const flat=x=>!x||typeof x!=='object'?[]:[x,...React.Children.toArray(x.props?.children).flatMap(flat)];
 const body=x=>typeof x==='string'?x:React.Children.toArray(x?.props?.children).map(body).join('');
 try{
  global.history={replaceState(_a,_b,url){global.location.search=new URL(url,'https://example.com').search;}};
  global.location={search:`?orderId=${id}&amount=300000&paymentKey=test-payment-key`};
  global.fetch=async(path,init)=>{calls.push({path,data:init.body?JSON.parse(init.body):null});return Response.json({id,quote,status:init.method==='POST'?'confirmed':'requested'});};
  render();effects[0]();await new Promise(r=>setImmediate(r));
  assert.equal(body(flat(render()).find(x=>x.type==='h1')),'파티룸 예약 확정');
  assert.deepEqual(calls,[{path:'/api/dangung/party',data:{action:'confirm',orderId:id,paymentKey:'test-payment-key',amount:300000}}]);
  assert.equal(global.location.search,`?orderId=${id}`);
  global.location.search=`?failed=1&reservationId=${id}`;values=[];calls=[];
  render();effects[0]();await new Promise(r=>setImmediate(r));
  const tree=render();
  assert.equal(body(flat(tree).find(x=>x.type==='h1')),'결제 전 · 예약 미확정');
  assert.match(body(tree),/승인되지 않았습니다/);
  assert.deepEqual(calls,[{path:`/api/dangung/party?id=${id}`,data:null}]);
 }finally{Object.assign(global,old);}
});
