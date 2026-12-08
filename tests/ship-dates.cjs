// Real route handlers + isolated PostgreSQL. PG/shipping calls are mocked; no production access.
const {test,before,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');const {NextRequest}=require('next/server');
const {load}=require('./support/load.cjs');const setup=require('./support/integrity-schema.cjs');
const db=new PGlite();let site='sanjipick',auth=true,hook=null,mutex=Promise.resolve();
const native=async(sql,p=[])=>{const r=await db.query(sql,p.map(v=>v instanceof Date?v.toISOString():v));return {...r,rowCount:r.affectedRows??r.rows.length};};
const query=(sql,p=[])=>hook?hook(sql,p,native):native(sql,p);
async function lock(){const prev=mutex;let release;mutex=new Promise(r=>release=r);await prev;return release;}
const pool={query:async(...args)=>{const release=await lock();try{return await query(...args);}finally{release();}},connect:async()=>{const release=await lock();return {query,release};}};
const mocks={'@/lib/db-shop':pool,'@/lib/db':{query:native},'next/headers':{cookies:async()=>({get:()=>auth?{value:'mock'}:undefined}),headers:async()=>new Headers({host:site==='sanjipick'?'sanjipick.blendpunch.com':'shop.blendpunch.com'})},'@/lib/auth':{verifyAdminToken:async()=>auth?{}:null,verifyToken:async()=>null},'@/lib/sms':{phoneVerifyOn:()=>false,smsConfigured:()=>false},'@/lib/phone-verify':{isPhoneVerified:async()=>false},'@/lib/inf-ref':{infRefFromCookie:()=>null}};
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const req=(path='/x',method='GET',body)=>new NextRequest('https://'+(site==='sanjipick'?'sanjipick':'shop')+'.blendpunch.com'+path,{method,headers:{host:(site==='sanjipick'?'sanjipick':'shop')+'.blendpunch.com','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
const api=path=>load('app/api/'+path+'/route.ts',mocks),ctx=n=>({params:Promise.resolve({id:id(n)})});
const originalFetch=global.fetch;
const day1="2099-12-09",day2="2099-12-10",pid=id(1),opt=id(2);
const slot=(date=day1,capacity=10)=>({date,capacity,optionId:opt,cutoff:date+'T13:00',state:'selling'});
const cfg=api('admin/products/[id]/ship-dates');
const configure=(rows,revision=0,enabled=true)=>cfg.PUT(req('/x','PUT',{rows,enabled,revision}),ctx(1));
const line=(ship_date,quantity=1)=>({product_id:pid,option_id:opt,quantity,ship_date});
const confirm=api('payment/cart-confirm');
const pay=(key,items)=>{
 const amount=items.reduce((n,l)=>n+l.quantity*10000,0);
 return confirm.POST(req('/x','POST',{paymentKey:key,orderId:'order-'+key,amount,checkoutData:{...require('./support/checkout-contact.cjs'),items,fromCart:false,shippingCost:0,totalAmount:amount}}));
};
const allocated=async()=> (await query("SELECT allocated FROM product_ship_slots WHERE ship_date=$1 AND option_id=$2",[day1,opt])).rows[0].allocated;
const {shipLabel,shipBlock}=load('lib/ship-dates.ts');
const {reconcileDatedPayments}=load('lib/payment-attempt.ts',mocks);
before(async()=>{
 await setup(db,id);
 await db.exec("CREATE TABLE cart(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,product_id uuid,option_id uuid,quantity integer,created_at timestamptz DEFAULT now());");
 for(const path of ['scripts/storefront-site.sql','scripts/admin-workflow.sql','ops/sql/buyer-convenience.sql'])await db.exec(fs.readFileSync(path,'utf8'));
});
async function seedProduct(category){
 await query("INSERT INTO products_shop(id,name,category,price,status,stock,is_visible,shipping_type,shipping_cost) VALUES($1,'일정 테스트',$2,10000,'active',100,true,'free',0)",[pid,category]);
 await query("INSERT INTO product_options(id,product_id,name,value,extra_price,stock,is_active) VALUES($1,$2,'포장','한 팩',10000,100,true)",[opt,pid]);
}
beforeEach(async()=>{
 site='sanjipick'; auth=true;
 await db.exec("TRUNCATE cart,guest_cart_imports,payment_attempts,product_ship_slots,products_shop,product_options,orders,order_items,refund_operations CASCADE");
 await seedProduct("산지픽");
 global.fetch=async(url,opts)=>{
  if(String(url).endsWith('/cancel'))return Response.json({paymentKey:String(url).split('/').at(-2),totalAmount:JSON.parse(opts.body).cancelAmount,balanceAmount:0,status:'CANCELED'});
  assert.ok(String(url).endsWith('/confirm'));
  const p=JSON.parse(opts.body);
  return Response.json({paymentKey:p.paymentKey,orderId:p.orderId,totalAmount:p.amount,status:'DONE',method:'카드'});
 };
});
after(async()=>{global.fetch=originalFetch;await db.close();});
test('KST formatting, capacity and exact cutoff',()=>{
 assert.equal(shipLabel('2026-12-09'),'12월 9일(수) 출고');
 const s={...slot('2026-12-09'),cutoff:'2026-12-09T13:00+09:00',remaining:2};
 const end=Date.parse('2026-12-09T04:00Z');
 assert.equal(shipBlock(s,2,end-1),'');assert.equal(shipBlock(s,1,end),'마감');
 assert.equal(shipBlock({...s,remaining:0},1,end-1),'품절');assert.equal(shipBlock(s,3,end-1),'잔여 2개');
});
test('settings isolate sites, reject stale edits and unknown options, convert Korean time',async()=>{
 auth=false;assert.equal((await configure([slot()])).status,401);auth=true;
 site='blendpick';assert.equal((await configure([slot()])).status,404);site='sanjipick';
 assert.equal((await configure([{...slot(),optionId:id(7)}])).status,400);
 assert.equal((await configure([slot(),slot()])).status,400);
 assert.equal((await configure([slot()])).status,200);
 assert.equal((await configure([slot()])).status,409);
 const got=await (await cfg.GET(req(),ctx(1))).json();
 assert.equal(got.rows[0].cutoff,day1+'T13:00');
 assert.equal(new Date((await query("SELECT cutoff FROM product_ship_slots")).rows[0].cutoff).getUTCHours(),4);
});
test('dates are mandatory and option-bound, closed/sold-out dates and duplicate-line oversell fail before PG',async()=>{
 assert.equal((await configure([slot(),{...slot(day2),state:'soldout'}])).status,200);
 global.fetch=async()=>{throw Error('Unexpected PG call');};
 for(const items of [[line(null)],[line(day2)],[line('2099-11-30')],[line(day1,6),line(day1,5)]])assert.equal((await pay('bad',items)).status,400);
 await query("UPDATE product_ship_slots SET cutoff=now()-interval '1 minute'");
 assert.equal((await pay('late',[line(day1)])).status,400);
 assert.equal(await allocated(),0);
});
test('simultaneous approvals respect capacity and a confirmed pre-shipment cancellation restores once',async()=>{
 await configure([slot(day1,2)]);
 const results=await Promise.all([pay('one',[line(day1,2)]),pay('two',[line(day1,2)])]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);assert.equal(await allocated(),2);
 const order=(await query('SELECT id FROM orders')).rows[0];
 const cancel=load('lib/order-cancel.ts',mocks).cancelShopOrder;
 for(let i=0;i<2;i++)assert.equal((await cancel(order.id,'테스트',{site})).ok,true);
 assert.equal(await allocated(),0);
});
test('separate quantities, immutable line dates, re-adding a retired date, and no post-shipment restoration',async()=>{
 await configure([slot(),slot(day2)]);
 const paid=await pay('mixed',[line(day1,2),line(day2,3)]);
 assert.equal(paid.status,200);assert.deepEqual((await paid.json()).shipItems.map(i=>i.date),[day1,day2]);
 assert.equal(await allocated(),2);
 assert.equal((await configure([slot(day1,1)],1)).status,400);
 assert.equal((await configure([slot(day2)],1)).status,200);
 assert.equal((await configure([slot(),slot(day2)],2)).status,200);
 await query("UPDATE products_shop SET expected_ship_date='2099-12-31'");
 const order=(await query("UPDATE orders SET status='shipped',shipped_at=NOW() RETURNING id")).rows[0];
 const exported=await load('lib/admin-dispatch.ts',mocks).currentOrderListExport(site,[order.id]);
 assert.deepEqual(exported[0].items.map(i=>i.expected_ship_date).sort(),[day1,day2]);
 assert.equal((await load('lib/order-cancel.ts',mocks).cancelShopOrder(order.id,'테스트',{site,dispatchStopConfirmed:true})).ok,true);
 assert.equal(await allocated(),2);
});
test('rejected and expired payment holds are released idempotently',async()=>{
 await configure([slot()]);
 global.fetch=async()=>Response.json({code:'NOT_FOUND_PAYMENT'},{status:404});
 await pay('denied',[line(day1,2)]);assert.equal(await allocated(),0);
 global.fetch=async()=>{throw Error('unavailable');};
 await pay('expired',[line(day1,2)]);assert.equal(await allocated(),2);
 await query("UPDATE payment_attempts SET created_at=NOW()-interval '16 minutes' WHERE payment_key='expired'");
 global.fetch=async()=>Response.json({paymentKey:'expired',orderId:'order-expired',totalAmount:20000,status:'EXPIRED'});
 await reconcileDatedPayments();await reconcileDatedPayments();assert.equal(await allocated(),0);
});
test('member cart and guest imports separate dates and merge only on matching dates',async()=>{
 const cartMocks={...mocks,'@/lib/auth':{verifyToken:async()=>({id:id(80)})}};
 const cart=load('app/api/cart/route.ts',cartMocks), merge=load('app/api/cart/merge/route.ts',cartMocks);
 await configure([slot(),slot(day2)]);
 for(const day of [day1,day2,day1])assert.equal((await cart.POST(req('/x','POST',line(day)))).status,200);
 const body={items:[{id:id(99),...line(day2,3)}]};
 for(let k=0;k<2;k++)assert.equal((await merge.POST(req('/x','POST',body))).status,200);
 const rows=(await (await cart.GET()).json()).items;
 assert.deepEqual(rows.map(i=>[i.ship_date,i.quantity]).sort(),[[day1,2],[day2,4]]);
 await db.exec(fs.readFileSync('scripts/storefront-site.sql','utf8'));
});
test('a previously selected day is rejected after deactivation, undated orders stay available',async()=>{
 await configure([slot()]);
 assert.equal((await configure([slot()],1,false)).status,200);
 assert.equal((await pay('old',[line(day1)])).status,400);
 assert.equal((await pay('normal',[line(null)])).status,200);
 assert.equal(await allocated(),0);
});
test('expired prepared attempts return stock without sending any payment request',async()=>{
 await configure([slot()]);
 const attempt={items:[{productId:pid,optionId:opt,shipSlotId:(await query("SELECT id FROM product_ship_slots")).rows[0].id,shipDate:day1,quantity:2}]};
 await query("UPDATE product_ship_slots SET allocated=2");
 await query("UPDATE products_shop SET stock=stock-2");
 await query("UPDATE product_options SET stock=stock-2");
 await query("INSERT INTO payment_attempts(payment_key,provider_order_id,site,amount,snapshot,request_hash,created_at) VALUES('stale','stale','sanjipick',20000,$1,'test',NOW()-interval '16 minutes')",[JSON.stringify(attempt)]);
 let calls=0;global.fetch=async()=>{calls++;throw Error('unexpected payment');};
 await reconcileDatedPayments();await reconcileDatedPayments();
 assert.equal(calls,0);assert.equal(await allocated(),0);
 assert.equal((await query('SELECT stock FROM product_options')).rows[0].stock,100);
});
test('date snapshot in customer history, guest lookup, admin list, dispatch batch, repeated file export',async()=>{
 await db.exec("ALTER TABLE order_returns ADD COLUMN IF NOT EXISTS created_at timestamptz; ALTER TABLE order_return_events ADD COLUMN IF NOT EXISTS created_at timestamptz; ALTER TABLE orders ADD COLUMN IF NOT EXISTS stay_check_in date, ADD COLUMN IF NOT EXISTS stay_check_out date;CREATE TABLE IF NOT EXISTS reviews(order_id uuid,product_id uuid);");
 assert.equal((await configure([slot(),slot(day2)])).status,200);
 const paid=await pay('full',[line(day1,2),line(day2,3)]);
 assert.equal(paid.status,200);
 const order=(await query("UPDATE orders SET user_id=$1 RETURNING id",[id(100)])).rows[0];
 const verify=(rows,field='ship_date')=>assert.deepEqual(rows.map(i=>i[field]).sort(),[day1,day2]);
 const history=await load('lib/customer-orders.ts',mocks).getOrders(id(100),site);
 verify(history[0].items);
 const lookup=load('app/api/orders/lookup/route.ts',{...mocks,'@/lib/phone-verify':{normPhone:x=>x,isPhoneVerified:async()=>true}});
 const guest=await lookup.POST(req('/x','POST',{phone:'01000000000'}));
 verify((await guest.json()).orders[0].items);
 const list=await api('admin/orders').GET(req());verify((await list.json())[0].items,'expected_ship_date');
 const dispatch=load('lib/admin-dispatch.ts',mocks);
 const batch=await dispatch.confirmDispatch(site,id(90),[order.id]);verify(batch.snapshot[0].items,'expected_ship_date');
 const latest=await dispatch.currentDispatchExport(site,[order.id]);
 verify(latest.snapshot[0].items,'expected_ship_date');
 const again=await dispatch.currentDispatchExport(site,[order.id],batch.snapshot);
 verify(again.snapshot[0].items,'expected_ship_date');
});

const editDay=(date,rows,revision=1)=>cfg.PATCH(req('/x','PATCH',{date,rows,revision}),ctx(1));
for (const brand of ['sanjipick','blendpick']) test(brand+' edits one cutoff and its options without moving existing bookings',async()=>{
 site=brand;
 if(brand==='blendpick'){
   await query("DELETE FROM product_options WHERE product_id=$1",[pid]);
   await query("DELETE FROM products_shop WHERE id=$1",[pid]);
   await seedProduct("생활");
 }
 const alt=id(3);
 await query("INSERT INTO product_options(id,product_id,name,value,extra_price,stock,is_active) VALUES($1,$2,'포장','두 팩',10000,100,true)",[alt,pid]);
 assert.equal((await configure([slot(),slot(day2)])).status,200);
 assert.equal((await pay('before-edit',[line(day1,2)])).status,200);
 const oldOrder=(await query("SELECT id,option_id,ship_date::text,ship_slot_id,quantity FROM order_items")).rows[0];
 const otherBefore=(await query("SELECT id, option_id,capacity,allocated,state,cutoff,listed FROM product_ship_slots WHERE ship_date=$1",[day2])).rows;
 const edited={...slot(),optionId:alt,capacity:4,cutoff:day1+'T09:15'};
 const r=await editDay(day1,[edited]);assert.equal(r.status,200);const data=await r.json();
 assert.equal(data.revision,2);assert.equal(data.enabled,true);
 assert.deepEqual(data.rows.filter(s=>s.date===day1).map(s=>[s.optionId,s.cutoff]),[[alt,edited.cutoff]]);
 assert.deepEqual(data.reserved.map(s=>[s.optionId,s.allocated]),[[opt,2]]);
 const storefront=await load('lib/ship-inventory.ts',mocks).loadShipDates({query},pid);
 assert.deepEqual(storefront.filter(s=>s.date===day1).map(s=>[s.optionId,s.cutoff]),[[alt,day1+'T00:15:00.000Z']]);
 assert.equal((await pay('removed-option',[line(day1)])).status,400);
 assert.equal((await pay('edited-option',[{...line(day1),option_id:alt}])).status,200);
 assert.deepEqual((await query("SELECT id,option_id,ship_date::text,ship_slot_id,quantity FROM order_items WHERE id=$1",[oldOrder.id])).rows[0],oldOrder);
 assert.equal((await editDay(day1,[{...slot(day1,1)}],2)).status,400);
 assert.equal((await editDay(day1,[slot()],2)).status,200);assert.equal(await allocated(),2);
 assert.deepEqual((await query("SELECT id, option_id,capacity,allocated,state,cutoff,listed FROM product_ship_slots WHERE ship_date=$1",[day2])).rows,otherBefore);
});
test('date edits are scoped, reject unsafe changes atomically and cannot turn sales on',async()=>{
 await configure([slot(),slot(day2)],0,false);
 auth=false;assert.equal((await editDay(day1,[slot()])).status,401);auth=true;
 site='blendpick';assert.equal((await editDay(day1,[slot()])).status,404);site='sanjipick';
 for(const [date,rows,revision,code] of [
  [undefined,[slot()],1,400],[day1,[],1,400],[day1,[slot(day2)],1,400],[day1,[{...slot(),optionId:id(7)}],1,400],
  [day1,[{...slot(),cutoff:day2+'T10:30'}],1,400],[day1,[slot()],0,409],['2099-12-11',[slot('2099-12-11')],1,409],
 ])assert.equal((await editDay(date,rows,revision)).status,code);
 const known=await (await cfg.GET(req(),ctx(1))).json();assert.equal(known.revision,1);assert.equal(known.rows.length,2);
 const r=await cfg.PATCH(req('/x','PATCH',{date:day1,enabled:true,rows:[{...slot(),cutoff:day1+'T01:05'}],revision:1}),ctx(1));
 assert.equal(r.status,200);assert.equal((await r.json()).enabled,false);
});
