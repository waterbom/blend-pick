const {test, before, beforeEach, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');
const {NextRequest} = require('next/server');
const {load} = require('./support/load.cjs');
const contact = require('./support/checkout-contact.cjs');
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const db = new PGlite();
const query = async (sql, params = []) => {
  const r = await db.query(sql, params);
  return {...r,rowCount:r.affectedRows ?? r.rows.length};
};
const pool = {query,connect:async()=>({query,release(){}})};
const mocks = {
  '@/lib/db-shop':pool, '@/lib/db':pool,
  'next/headers':{cookies:async()=>({get:()=>undefined})},
  '@/lib/auth':{verifyToken:async()=>null},
  '@/lib/phone-verify':{isPhoneVerified:async()=>true},
  '@/lib/inf-ref':{infRefFromCookie:async()=>null},
};
const {processOrderConfirmations: processQueue, confirmationText} = load('lib/order-confirmation.ts',mocks);
const {renderToStaticMarkup} = require('react-dom/server');
async function follow(link, {phone, memberId, host} = {}) {
  const url=new URL(link);
  const {SITES,siteFromHost}=load('lib/sites.ts');
  const {default:page}=load('app/orders/delivery/page.tsx',{
    ...mocks, '@/components/Header':()=>null,
    '@/lib/site-server':{currentSite:async()=>SITES[siteFromHost(host || url.host)]},
    '@/lib/phone-verify':{verifiedPhoneOf:async()=>phone || null},
    'next/headers':{cookies:async()=>({get:k=>k==='shop_token' && memberId?{value:'fixture'}:undefined})},
    '@/lib/auth':{verifyToken:async()=>memberId?{id:memberId}:null},
  });
  return renderToStaticMarkup(await page({searchParams:Promise.resolve({order:url.searchParams.get('order')})}));
}
const originalFetch = global.fetch;
const fakeEnv = {TOSS_SECRET_KEY:'live_isolated_fixture',SOLAPI_API_KEY:'fixture',SOLAPI_API_SECRET:'fixture',SOLAPI_SENDER:'00000000000'};
const saved = Object.fromEntries(Object.keys(fakeEnv).map(key=>[key,process.env[key]]));
let messages, approvals, respond;
before(async()=>{
  await require('./support/integrity-schema.cjs')(db,id);
  await db.exec(fs.readFileSync('scripts/admin-workflow.sql','utf8'));
  await db.exec(fs.readFileSync('scripts/shipping-fees.sql','utf8'));
  await db.exec(`ALTER TABLE products ADD COLUMN category text, ADD COLUMN consumer_price int,
    ADD COLUMN groupbuy_price int, ADD COLUMN set_options jsonb, ADD COLUMN shipping_type text,
    ADD COLUMN shipping_cost int, ADD COLUMN status text, ADD COLUMN visibility_status text;
    ALTER TABLE order_items ADD COLUMN IF NOT EXISTS ship_date date;
    CREATE TABLE cart(id uuid, user_id uuid, site text);`);
  for(const [n,category] of [[1,'생활'],[2,'산지픽']]){
    await query(`INSERT INTO products_shop(id,name,category,status,stock,price,supply_price,shipping_type,shipping_cost,tax_type,is_visible)
      VALUES ($1,'검증 상품',$2,'active',100,20000,10000,'free',0,'taxable',true)`,[id(n),category]);
    await query(`INSERT INTO products(id,name,category,status,visibility_status,consumer_price,shipping_type,shipping_cost)
      VALUES ($1,'검증 상품',$2,'active','active',20000,'free',0)`,[id(n),category]);
  }
});
beforeEach(async()=>{
  Object.assign(process.env,fakeEnv);
  await db.exec('TRUNCATE orders,order_items,payment_attempts,cart CASCADE');
  approvals=0;
  messages=[];
  respond=()=>Response.json({statusCode:'2000',messageId:'fixture'});
  global.fetch=async(url,opts)=>{
    const body=JSON.parse(opts.body);
    if(url==='https://api.tosspayments.com/v1/payments/confirm'){
      approvals++;
      return Response.json({status:'DONE',paymentKey:body.paymentKey,orderId:body.orderId,totalAmount:body.amount,method:'카드'});
    }
    if(url==='https://api.solapi.com/messages/v4/send'){
      messages.push(body.message);
      return respond();
    }
    throw Error('Network blocked in isolated test');
  };
});
after(async()=>{
  global.fetch=originalFetch;
  for(const [k,v] of Object.entries(saved)) if(v===undefined) delete process.env[k]; else process.env[k]=v;
  await db.close();
});
async function checkout(site='sanjipick', route='shop-confirm', key='fixture', overrides={}){
  const n=site==='sanjipick'?2:1;
  const host=n===2?'sanjipick.blendpunch.com':'shop.blendpunch.com';
  const data={...contact,shippingPhone:'01000000001',productId:id(n),unitPrice:20000,quantity:1,
    items:[{product_id:id(n),quantity:1,id:id(100+n)}],shippingCost:0,totalAmount:20000,fromCart:true};
  let local=mocks;
  if(route==='cart-confirm'){
    await query('INSERT INTO cart(id,user_id,site) VALUES($1,$2,$3)',[id(100+n),id(200+n),site]);
    local={...mocks,'next/headers':{cookies:async()=>({get:()=>({value:'fixture'})})},
      '@/lib/auth':{verifyToken:async()=>({id:id(200+n)})}};
  }
  const {POST}=load('app/api/payment/'+route+'/route.ts',{...local,...overrides});
  const body=JSON.stringify({paymentKey:key,orderId:'order-'+key,amount:20000,checkoutData:data});
  const send=()=>POST(new NextRequest('https://'+host+'/api/payment/'+route,
    {method:'POST',headers:{host,'content-type':'application/json'},body}));
  const first=await send();
  assert.equal(first.status,200,await first.clone().text());
  const result=await first.json();
  assert.ok(result.ok);
  assert.equal((await send()).status,200);
  return result.orderNumber;
}
const state=async()=> (await query('SELECT status,attempts FROM order_confirmation_sms')).rows;
for(const [site,brand] of [['blendpick','블랜드픽'],['sanjipick','산지픽']]){
  for(const route of ['shop-confirm','cart-confirm','confirm']){
    test(site+' '+route+' sends one branded confirmation to the buyer after commit, even with concurrent workers and replay',async()=>{
      const number=await checkout(site,route);
      assert.equal(approvals,1);
      assert.deepEqual(await state(),[{status:'pending',attempts:0}]);
      assert.equal(messages.length,0);
      await Promise.all([processQueue(),processQueue()]);
      await processQueue();
      assert.equal(messages.length,1);
      const [sms]=messages;
      assert.equal(sms.to,contact.customerPhone);
      assert.equal(sms.type,'LMS');
      assert.ok(sms.text.startsWith('['+brand+'] 주문 완료'));
      assert.ok(sms.text.includes(number));
      assert.match(sms.text,/검증 상품 1개/);
      assert.match(sms.text,/20,000원/);
      assert.doesNotMatch(sms.text,/010000|격리|주소|fixture/);
      const link=sms.text.split('\n').at(-1);
      const host=site==='sanjipick'?'sanjipick.blendpunch.com':'shop.blendpunch.com';
      assert.equal(link,'https://'+host+'/orders/delivery?order='+number);
      assert.equal(sms.text.match(/https:\/\//g).length,1);
      const access=route==='cart-confirm'?{memberId:id(site==='sanjipick'?202:201)}:{phone:contact.customerPhone};
      const html=await follow(link,access);
      assert.ok(html.includes(number));
      assert.match(html,/결제 완료/);
      assert.match(html,/운송장이 등록되면/);
      assert.doesNotMatch(html,/010000|격리|주소|fixture|운송장번호/);
      assert.deepEqual(await state(),[{status:'accepted',attempts:1}]);
    });
  }
}
test('rate limit retries only when due and does not change a completed payment',async()=>{
  await checkout();
  respond=()=>Response.json({}, {status:429});
  await processQueue();
  assert.equal(await processQueue(),0);
  assert.deepEqual(await state(),[{status:'retry',attempts:1}]);
  await query('UPDATE order_confirmation_sms SET next_attempt_at=NOW()');
  respond=()=>Response.json({statusCode:'3000'});
  await processQueue();
  assert.deepEqual(await state(),[{status:'accepted',attempts:2}]);
  assert.equal((await query('SELECT status FROM orders')).rows[0].status,'paid');
  assert.equal(approvals,1);
});
test('lost responses, malformed receipts and explicit delivery errors require review without automatic duplicates',async()=>{
  for(const [n,fn] of [()=>{throw Error('timeout')},()=>Response.json({}),()=>Response.json({statusCode:'2010'})].entries()){
    await checkout('blendpick','shop-confirm','uncertain'+n);
    respond=fn;
    await processQueue();
    await processQueue();
    assert.equal(messages.length,n+1);
  }
  assert.ok((await state()).every(x=>x.status==='review'&&x.attempts===1));
});
test('cancelled, wrong-site and in-flight refund orders cannot send',async()=>{
  await checkout('blendpick','shop-confirm','cancel');
  await checkout('blendpick','shop-confirm','scope');
  await checkout('blendpick','shop-confirm','refund');
  await db.exec(`UPDATE orders SET status='cancelled' WHERE payment_key='cancel';
    UPDATE order_confirmation_sms SET site='sanjipick' WHERE order_id IN (SELECT id FROM orders WHERE payment_key='scope');
    INSERT INTO refund_operations(source_key,order_id,amount,baseline,reason,idempotency_key,total)
      SELECT 'refund',id,20000,0,'fixture','fixture',20000 FROM orders WHERE payment_key='refund';`);
  await processQueue();
  assert.equal(messages.length,0);
  assert.ok((await state()).every(x=>x.status==='skipped'));
});
test('migration replays never enqueue history, test keys and simulation orders do not send',async()=>{
  await checkout('sanjipick','shop-confirm','SIM_payment');
  process.env.TOSS_SECRET_KEY='test_fixture';
  await checkout('blendpick','shop-confirm','sandbox');
  await db.exec(fs.readFileSync('scripts/admin-integrity.sql','utf8'));
  assert.deepEqual(await state(),[]);
});
test('abandoned claims go to manual review and stale workers cannot resend',async()=>{
  await checkout();
  await db.exec("UPDATE order_confirmation_sms SET status='sending',updated_at=NOW()-INTERVAL '6 minutes',attempts=1");
  assert.equal(await processQueue(),0);
  assert.deepEqual(await state(),[{status:'review',attempts:1}]);
  assert.equal(messages.length,0);
});
test('a rolled back checkout cannot publish a notification and recovery publishes only once',async t=>{
  t.mock.method(console,'error',()=>{});
  const failing={...pool,connect:async()=>({release(){},query:async(sql,p)=>{
    if(sql.includes("UPDATE payment_attempts SET status='completed'"))throw Error('simulated write failure');
    return query(sql,p);
  }})};
  await assert.rejects(checkout('blendpick','shop-confirm','recover',{'@/lib/db-shop':failing}),e=>e.actual===503);
  assert.equal((await query('SELECT * FROM orders')).rows.length,0);
  assert.deepEqual(await state(),[]);
  const original=global.fetch;
  global.fetch=async(url,opts)=>url.endsWith('/recover')?Response.json({status:'DONE',paymentKey:'recover',orderId:'order-recover',totalAmount:20000,method:'카드'}):original(url,opts);
  const {processPaymentAttempt}=load('lib/payment-attempt.ts',mocks);
  await processPaymentAttempt('recover','blendpick',true);
  await processPaymentAttempt('recover','blendpick',true);
  await processQueue();
  assert.equal(approvals,1);
  assert.equal(messages.length,1);
});
test('an itemized basket has one compact, single-line summary without synthetic fees',()=>{
  const text=confirmationText({site:'blendpick',order_number:'ABC',total_amount:41000,items:[
    {name:'[설치비] 설치',quantity:1},{name:'제철🍏\n사과',quantity:2,optionLabel:'5kg'},
    {name:'[추가] 포장',quantity:1},{name:'배',quantity:1}]});
  assert.match(text,/제철 사과 \/ 5kg 2개 외 1건/);
  assert.doesNotMatch(text,/🍏|설치비|추가/);
});
test('one delivery link shows its selected ship date, then the current tracking link and delivery date',async()=>{
  const number=await checkout();
  const other=await checkout('sanjipick','shop-confirm','second');
  await processQueue();
  const link=messages.find(m=>m.text.includes(number)).text.split('\n').at(-1);
  const view=()=>follow(link,{phone:contact.customerPhone});
  await query("UPDATE order_items SET ship_date='2026-12-31' WHERE order_id IN (SELECT id FROM orders WHERE order_number=$1)",[number]);
  await query("UPDATE orders SET status='preparing',buyer_phone='010-0000-0000' WHERE order_number=$1",[number]);
  const before=await view();
  assert.ok(!before.includes(other));
  assert.match(before,/배송 준비 중/);
  assert.match(before,/12월 31일.*출고 예정/);
  await query("UPDATE orders SET status='shipped',tracking_company='04',tracking_number='0001-2345-6789',shipped_at=now() WHERE order_number=$1",[number]);
  const shipped=await view();
  assert.match(shipped,/배송 중/);
  assert.match(shipped,/CJ대한통운 배송 조회/);
  assert.match(shipped,/운송장번호 0001-2345-6789/);
  assert.ok(shipped.includes('https://www.cjlogistics.com/ko/tool/parcel/tracking?gnbInvcNo=000123456789'));
  assert.doesNotMatch(shipped,/출고 예정|운송장이 등록되면/);
  await query("UPDATE orders SET status='delivered',delivered_at=now() WHERE order_number=$1",[number]);
  assert.match(await view(),/배송 완료일/);
  await query("UPDATE orders SET status='cancelled' WHERE order_number=$1",[number]);
  const cancelled=await view();
  assert.match(cancelled,/취소 완료/);
  assert.doesNotMatch(cancelled,/000123456789|0001-2345-6789|출고 예정/);
  assert.equal(messages.length,2);
});
test('delivery reference alone, another user, recipient or storefront never authorizes order details',async()=>{
  const number=await checkout('blendpick','cart-confirm');
  await processQueue();
  const link=messages[0].text.split('\n').at(-1);
  for(const access of [{},{phone:'01000000001'},{memberId:id(202)},{phone:contact.customerPhone,host:'sanjipick.blendpunch.com'}]){
    const html=await follow(link,access);
    assert.ok(!html.includes(number));
    assert.doesNotMatch(html,/검증 상품|결제 완료/);
    assert.match(html,/주문자 휴대폰 인증|문자에 있는 링크/);
  }
  assert.doesNotMatch(await follow(link+'-bad',{phone:contact.customerPhone}),/검증 상품|결제 완료/);
  await query("UPDATE orders SET site='sanjipick'");
  assert.doesNotMatch(await follow(link,{phone:contact.customerPhone}),/검증 상품|결제 완료/);
});
