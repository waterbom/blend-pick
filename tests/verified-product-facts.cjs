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
