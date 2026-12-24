const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { load } = require('./support/load.cjs');

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const page = 'app/admin/(protected)/supply-prices/page.tsx';
let db, serial = 200;
const queries = [];
const pool = { query(sql, args) { queries.push({sql, args}); return db.query(sql, args); } };
function mocks(site = 'sanjipick', auth = true) {
  return {
    '@/lib/db-shop': pool,
    'next/headers': {
      cookies: async () => ({get: () => ({value: 'fixture'})}),
      headers: async () => new Headers({host: (site === 'sanjipick' ? 'sanjipick' : 'shop') + '.blendpunch.com'}),
    },
    'next/navigation': { redirect: () => { throw Error('LOGIN'); }, notFound: () => { throw Error('NOT_FOUND'); } },
    'next/link': ({children, prefetch, ...props}) => React.createElement('a', props, children),
    '@/lib/auth': { verifyAdminToken: async () => auth },
  };
}
const { getSupplyPrices } = load('lib/supply-prices.ts', mocks());
const get = () => getSupplyPrices('2026-08-01', '2026-09-30');
async function render(params = {}, overrides = {}) {
  const Page = load(page, {...mocks(), ...overrides}).default;
  return renderToStaticMarkup(await Page({searchParams: Promise.resolve(params)}));
}

test.before(async () => {
  db = new PGlite();
  await require('./support/integrity-schema.cjs')(db, id);
  await db.exec(`ALTER TABLE order_returns ADD COLUMN items jsonb;
    INSERT INTO products_shop(id, name, category, product_code, supply_price, archived_at, is_visible) VALUES
    ('${id(1)}','제철 사과','산지픽 농산물','SJ-01',9900,null,true),
    ('${id(2)}','꽃게','산지픽 해산물','SJ-02',null,now(),false),
    ('${id(3)}','다른 사이트 상품','생활','BP-01',90000,null,true);
    INSERT INTO product_options(id, product_id, value, supply_price, sort_order, removed_at) VALUES
    ('${id(10)}','${id(1)}','가정용',null,0,null),
    ('${id(11)}','${id(1)}','선물용',15000,1,null),
    ('${id(12)}','${id(1)}','삭제한 옵션',700,2,now());`);
});
test.beforeEach(async () => {
  queries.length = 0;
  await db.exec('TRUNCATE order_items, order_returns, orders CASCADE');
});
test.after(() => db.close());
async function order({day='2026-08-01', at, site='sanjipick', status='paid', payment='real', type='shop',
  name='제철 사과', product=1, option=10, label='가정용', price=8000, qty=1, removed=false} = {}) {
  const oid = id(++serial), iid = id(++serial);
  await db.query('INSERT INTO orders(id,site,order_type,status,paid_at,payment_key,total_amount) VALUES ($1,$2,$3,$4,$5,$6,50000)',
    [oid,site,type,status,at || day + 'T15:00:00+09:00',payment]);
  await db.query(`INSERT INTO order_items(id,order_id,product_ref,product_id,product_name,option_id,option_label,supply_price,quantity)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [iid,oid,product ? id(product) : null,removed || !product ? null : id(product),name,option ? id(option) : null,label,price,qty]);
  return {oid, iid};
}

test('KST boundaries, host isolation, archived items, historical campaign items and current option fallback', async () => {
  await order({at:'2026-07-31T14:59:59Z',price:1});
  await order({at:'2026-07-31T15:00:00Z',price:2000});
  await order({at:'2026-09-30T14:59:59.999Z',price:2000});
  await order({at:'2026-09-30T15:00:00Z',price:2});
  for (const args of [{site:'blendpick'},{payment:'SIM_test'},{payment:null},{status:'pending'},{type:'hotel'}]) await order(args);
  await order({type:'campaign', product:4, removed:true, name:'예전 공구', option:null, label:'구성 A',price:0});
  await order({removed:true,name:'[추가] 상자'});
  await order({removed:true,name:'[설치비] 배송'});
  const rows = await get();
  assert.equal(rows.length,3);
  const apple = rows.find(r => r.key === id(1));
  assert.deepEqual(apple.current.map(o => o.price),[9900,15000]);
  assert.deepEqual(apple.history.map(h => h.first),['2026-09-30','2026-08-01']);
  assert.equal(apple.cost,4000);
  const old = rows.find(r => r.key === id(4));
  assert.equal(old.cost,0);
  assert.equal(old.missing,false);
  assert.equal(old.current.length,0);
  assert.equal(rows.find(r => r.key === id(2)).catalog.archived,true);
  assert.equal(queries.length,2);
  for (const {sql} of queries) assert.doesNotMatch(sql,/buyer|recipient|address|phone|email/i);
});

test('one option can revert to its former price in a month, distinct options alone do not imply a change', async () => {
  await order();
  await order({day:'2026-08-02',option:11,label:'선물용',price:14000});
  await order({day:'2026-08-03'});
  assert.equal((await get())[0].changed,false);
  await order({day:'2026-08-04',price:9000});
  await order({day:'2026-08-05'});
  const [apple] = await get();
  assert.equal(apple.changed,true);
  assert.deepEqual(apple.history.map(h => [h.first,h.last,h.price]),[
    ['2026-08-05','2026-08-05',8000],['2026-08-04','2026-08-04',9000],
    ['2026-08-01','2026-08-03',8000],['2026-08-02','2026-08-02',14000],
  ]);
  assert.equal(apple.cost,47000);
});

test('use actual return quantities at original cost, exclude cancellations and do not finalize unclear amounts', async () => {
  const {oid,iid} = await order({qty:3,status:'return_completed'});
  await db.query("INSERT INTO order_returns(id,order_id,kind,status,items) VALUES($1,$2,'return','done',$3)",
    [id(++serial),oid,JSON.stringify([{item_id:iid,quantity:1}])]);
  await order({status:'cancelled',qty:4,price:5000});
  const [apple] = await get();
  assert.equal(apple.sold,2);
  assert.equal(apple.cost,16000);
  await order({status:'return_requested'});
  assert.equal((await get())[0].cost,null);
  await order({product:2,price:null});
  const crab = (await get()).find(r => r.key === id(2));
  assert.equal(crab.missing,true);
  assert.equal(crab.cost,null);
  assert.equal(crab.history[0].price,null);
});

test('Sanjipick navigation, date defaults, option search and missing-price filter', async () => {
  const {adminPrimaryLinks,adminGroups} = load('lib/admin-navigation.ts');
  assert.ok(adminPrimaryLinks('sanjipick').some(i=>i.href==='/admin/supply-prices' && i.label==='상품별 공급가'));
  assert.ok(!adminGroups('blendpick').flatMap(g=>g.items).some(i=>i.href==='/admin/supply-prices'));
  await order({price:null,label:'초기 옵션'});
  await order({product:2,price:0,label:'꽃게 선물'});
  const html = await render({q:'초기 옵션',view:'missing'});
  assert.match(html,/제철 사과/);
  assert.match(html,/미기록/);
  assert.match(html,/실판매 공급가 합계 확인 필요/);
  assert.doesNotMatch(html,/다른 사이트 상품|꽃게 선물/);
  assert.deepEqual(queries.find(x => x.sql.includes('FROM orders')).args,
    ['sanjipick','2026-08-01',new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'})]);
  assert.match(await render({q:'SJ-02'}),/실판매 공급가 합계 0원/);
});

test('wrong host, unauthenticated, invalid and repeated dates never read financial data', async () => {
  await assert.rejects(render({site:'sanjipick'},mocks('blendpick')),/NOT_FOUND/);
  await assert.rejects(render({},mocks('sanjipick',false)),/LOGIN/);
  for (const params of [{from:'2026-07-31'},{from:''},{to:'2026-09-31'},{from:['2026-08-01']},{from:'2026-09-01',to:'2026-08-31'}]) {
    assert.match(await render(params),/시작일과 종료일을 확인/);
  }
  assert.equal(queries.length,0);
});
test('errors are not presented as zero totals', async t => {
  t.mock.method(console,'error',()=>{});
  const html = await render({},{'@/lib/db-shop':{query:async()=>{throw Error('isolated failure');}}});
  assert.match(html,/공급가를 불러오지 못했습니다/);
  assert.doesNotMatch(html,/실판매 공급가 합계/);
});
