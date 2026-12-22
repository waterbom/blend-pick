const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const { load } = require('./support/load.cjs');
const { productFactRows } = load('lib/product-facts.ts');
const seed = readFileSync('ops/sql/verified-product-facts-20261208.sql', 'utf8');
const corn = '606c73b5-9251-4956-b1ce-a01e3eeab90c';
const chopper = '1898c510-887c-48de-9031-10e251ef9d91';

async function fixture(fn) {
 const db = new PGlite();
 try {
  await db.exec(`CREATE TABLE products_shop(id uuid primary key, name text, brand text, main_image text, product_facts jsonb);
    INSERT INTO products_shop VALUES
      ('${corn}','진공 초당·찰옥수수','클래식농원','/uploads/be10b0ff-1d7f-48c1-90ab-895e18883606.jpg',null),
      ('${chopper}','[밥주부 x 데코아르] 비비드 멜로우 초퍼','데코아르','/uploads/c1d5cbfb-f4b5-4df8-bfbc-3f8d87fbe126.jpg',null);`);
  const facts = async id => (await db.query('SELECT product_facts FROM products_shop WHERE id=$1',[id])).rows[0].product_facts;
  return await fn(db,facts);
 } finally { await db.close(); }
}

test('exact two reviewed products get the supported facts without unsupported corn claims', () => fixture(async (db,facts) => {
 await db.exec(seed);
 const food = productFactRows(await facts(corn)), goods = productFactRows(await facts(chopper));
 assert.match(food.find(r => r.key === 'storage').text, /냉장 보관/);
 for (const unconfirmed of ['useBy','allergens']) assert.ok(!food.some(row => row.key === unconfirmed));
 assert.match(goods.find(r => r.key === 'model').text, /TKC-10046/);
 assert.match(goods.find(r => r.key === 'warranty').text, /6개월/);
 assert.match(goods.find(r => r.key === 'components').text, /별도 추가 옵션/);
 await db.query('UPDATE products_shop SET product_facts=NULL WHERE id=$1',[corn]);
 await db.exec(seed);
 assert.equal(await facts(corn),null,'a later merchant clear must survive subsequent deployments');
}));

test('migration does not overwrite existing facts or apply to a visually revised SKU', () => fixture(async (db,facts) => {
 const merchant = {kind:'goods',values:{warranty:'기존 등록값'}};
 await db.query('UPDATE products_shop SET product_facts=$1 WHERE id=$2',[JSON.stringify(merchant),chopper]);
 await db.query("UPDATE products_shop SET main_image='/uploads/changed.jpg' WHERE id=$1",[corn]);
 await db.exec(seed);
 assert.deepEqual(await facts(chopper), merchant);
 assert.equal(await facts(corn), null);
}));

const mochi = '950c5f55-9d4b-46e3-b895-bda2bb791129';
const mochiSeed = readFileSync('ops/sql/verified-mochi-facts-20261222.sql', 'utf8');
const { productExpectedShipLabel } = load('lib/checkout-draft.ts');
const { productSeo } = load('lib/product-seo.ts');
const original = {kind:'food',values:{components:'메가 230g / 레귤러 120g',storage:'냉동보관',useBy:'냉장 2~3일 / 냉동 10개월',allergens:'기존 확인값'}};
async function mochiFixture(fn) {
 const db = new PGlite();
 try {
  await db.exec('CREATE TABLE products_shop(id uuid primary key,name text,brand text,main_image text,product_facts jsonb,updated_at timestamptz DEFAULT NOW(),price integer,stock integer,shipping_cost integer,expected_ship_date date)');
  for (const id of [mochi,corn]) await db.query('INSERT INTO products_shop(id,name,brand,main_image,product_facts,price,stock,shipping_cost) VALUES($1,$2,$3,$4,$5,14900,7000,4000)',[id,'[cute_booqoo x 모크] 겹겹이모찌 초코 & 말차','모크','/uploads/32ddb523-7f05-4ec2-b54a-0241f69f51c0.jpg',JSON.stringify(original)]);
  const record = async id => (await db.query('SELECT * FROM products_shop WHERE id=$1',[id])).rows[0];
  await fn(db,record);
 } finally { await db.close(); }
}
test('verified mochi facts: relative dispatch and storage only, no fabricated expiry or fixed date', () => mochiFixture(async(db,record) => {
 const control=await record(corn);
 await db.exec(mochiSeed);
 const corrected=await record(mochi);
 const fields=productFactRows(corrected.product_facts);
 assert.match(fields.find(f=>f.key==='storage').text,/냉장 2~3일 \/ 냉동 10개월/);
 assert.ok(!fields.some(f=>f.key==='useBy'));
 assert.equal(fields.find(f=>f.key==='allergens').text,'기존 확인값');
 const note=productExpectedShipLabel(corrected);
 assert.match(note,/평일 기준 약 5일/);
 assert.match(note,/지연/);
 assert.equal(productSeo(corrected,'blendpick').schedule,note);
 assert.equal(corrected.expected_ship_date,null);
 assert.equal(corrected.price,14900);
 assert.equal(corrected.shipping_cost,4000);
 assert.equal(corrected.stock,7000);
 assert.deepEqual(await record(corn),control);
 assert.equal(productExpectedShipLabel(control),'출고 일정 확인 중');
 assert.equal(productExpectedShipLabel({...corrected,expected_ship_date:'2026-12-29'},Date.parse('2026-12-22T09:00Z')),'2026.12.29 출고 예정');
 const revised={kind:'food',values:{storage:'새 포장 기준',dispatch:'업체 새 안내'}};
 await db.query('UPDATE products_shop SET product_facts=$1 WHERE id=$2',[JSON.stringify(revised),mochi]);
 await db.exec(mochiSeed);
 assert.deepEqual((await record(mochi)).product_facts,revised);
}));
test('mochi correction skips already-edited or changed artwork', () => mochiFixture(async(db,record) => {
 await db.query("UPDATE products_shop SET main_image='/uploads/new.jpg' WHERE id=$1",[mochi]);
 const before=await record(mochi);
 await db.exec(mochiSeed);
 assert.deepEqual(await record(mochi),before);
}));
