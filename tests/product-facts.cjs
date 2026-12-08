const assert = require('node:assert/strict');
const fs = require('node:fs');
const { before, after, test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { load } = require('./support/load.cjs');

const db = new PGlite();
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const sql = fs.readFileSync('ops/sql/buyer-convenience.sql', 'utf8');
const query = async (sql, params = []) => {
  const r = await db.query(sql, params.map(v => v instanceof Date ? v.toISOString() : v));
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
const pool = { query, connect: async () => ({ query, release() {} }) };
let site = 'sanjipick';
let authorized = true;
const mocks = {
  '@/lib/db-shop': pool,
  '@/lib/db': { query: () => { throw Error('Production database blocked'); } },
  'next/headers': { cookies: async () => ({ get: () => authorized ? { value: 'mock' } : undefined }) },
  '@/lib/admin-site': {
    currentAdminSite: async () => ({ key: site }),
    adminProductScopeSql: (key, column, i) => ({ sql: key === 'sanjipick' ? column + ' = ANY($' + i + ')' : 'NOT(' + column + ' = ANY($' + i + '))', param: ['산지픽', '산지픽 농산물', '산지픽 해산물'] }),
  },
  '@/lib/auth': { verifyAdminToken: async () => authorized ? {} : null },
};
const create = load('app/api/admin/products/route.ts', mocks).POST;
const detail = load('app/api/admin/products/[id]/route.ts', mocks);
const { getSanjiProduct } = load('lib/sanji-data.ts', mocks);
const { parseProductFacts, productFactRows, missingProductFacts, suggestedProductFactKind } = load('lib/product-facts.ts');
const card = load('components/ProductFactsCard.tsx').default;
const render = facts => renderToStaticMarkup(React.createElement(card, { facts }));
const payload = (category, extra = {}) => ({ name: '격리 테스트 상품', category, price: 10000, supply_price: 5000, status: 'active', stock: 10, shipping_type: 'free', shipping_cost: 0, options: [], revoke_link: true, ...extra });
const request = (method, value) => new Request('https://shop.blendpunch.com/api/admin/products', {
  method, headers: { 'Content-Type': 'application/json' }, ...(value === undefined ? {} : { body: JSON.stringify(value) }),
});
const ctx = id => ({params: Promise.resolve({ id })});
async function make(value) {
  const r = await create(request('POST', value));
  assert.equal(r.status, 201, 'create: ' + await r.clone().text());
  return (await r.json()).id;
}
async function read(id) {
  const r = await detail.GET(request('GET'), ctx(id));
  assert.equal(r.status, 200);
  return r.json();
}

before(async () => {
  await require('./support/integrity-schema.cjs')(db, id);
  await db.exec('CREATE TABLE cart(id uuid); INSERT INTO products_shop (id,name,category,price,stock) VALUES (gen_random_uuid(),\'기존 상품\',\'생활용품\',9000,7);');
  await db.exec(sql);
  await db.exec('ALTER TABLE products_shop ADD COLUMN IF NOT EXISTS remote_zipcodes text');
});
after(() => db.close());

test('optional schema migration is replay safe and does not change existing catalog data', async () => {
  await db.exec(sql);
  const r = await query("SELECT stock,price,product_facts FROM products_shop WHERE name='기존 상품'");
  assert.deepEqual(r.rows[0], { stock: 7, price: 9000, product_facts: null });
  assert.equal(render(r.rows[0].product_facts), '');
});

test('food and household category fields have distinct advisory lists; blank is not an absence claim', () => {
  assert.equal(suggestedProductFactKind('식품·간식', 'blendpick'), 'food');
  assert.equal(suggestedProductFactKind('생활용품', 'blendpick'), 'goods');
  const info = parseProductFacts({ kind: 'food', values: { storage: '  냉장 보관  ', allergens: ' ', warranty: 'hidden', privateNote: 'also hidden' } }).value;
  assert.deepEqual(info, { kind: 'food', values: { storage: '냉장 보관' } });
  assert.deepEqual(missingProductFacts(info), ['포함 구성·중량', '소비기한 안내', '알레르기 안내']);
  assert.doesNotMatch(render(info), /알레르기|hidden/);
  assert.equal(render({ kind: 'food', values: {} }), '');
  assert.ok(parseProductFacts({ kind: 'food', values: { storage: String.fromCharCode(0) } }).error);
});

test('Sanjipick admin save → product query → shared detail card has pack, storage, use-by and allergens', async () => {
  site = 'sanjipick';
  const product = await make(payload('산지픽 농산물', {
    product_facts: { kind: 'food', values: { components: '모의 500g', storage: '모의 냉장 조건', useBy: '모의 포장 표시일', allergens: '모의 우유 함유', warranty: 'DO_NOT_SHOW' } },
  }));
  const fetched = await getSanjiProduct(product);
  const html = render(fetched.product_facts);
  for (const label of ['모의 500g', '모의 냉장 조건', '모의 포장 표시일', '모의 우유 함유']) assert.match(html, new RegExp(label));
  assert.doesNotMatch(html, /DO_NOT_SHOW/);
  const stay = await read(product);
  assert.equal(stay.price, 10000);
  assert.equal(stay.stock, 10);
  site = 'blendpick';
  assert.equal((await detail.GET(request('GET'), ctx(product))).status, 404);
});

test('Blendpick admin save/edit preserves prior data for legacy clients; explicit clearing removes the card', async () => {
  site = 'blendpick';
  const body = payload('생활용품', { product_facts: { kind: 'goods', values: { model: '모의 1호', materials: '가상 재질', components: '본체 1개', warranty: '<b>모의 A/S</b>', allergens: 'irrelevant' } } });
  const product = await make(body);
  let saved = await read(product);
  const html = render(saved.product_facts);
  assert.match(html, /&lt;b&gt;모의 A\/S&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>|irrelevant/);
  const oldClient = payload('생활용품', { expected_updated_at: saved.updated_at });
  assert.equal((await detail.PATCH(request('PATCH', oldClient), ctx(product))).status, 200);
  saved = await read(product);
  assert.deepEqual(productFactRows(saved.product_facts).map(x => x.key), ['components', 'model', 'materials', 'warranty']);
  const invalid = await detail.PATCH(request('PATCH', { ...oldClient, expected_updated_at: saved.updated_at, product_facts: { kind: 'goods', values: { model: 'x'.repeat(501) } } }), ctx(product));
  assert.equal(invalid.status, 400);
  assert.equal((await read(product)).product_facts.values.model, '모의 1호');
  authorized = false;
  try { assert.equal((await detail.PATCH(request('PATCH', { ...oldClient, product_facts: null }), ctx(product))).status, 401); }
  finally { authorized = true; }
  assert.equal((await detail.PATCH(request('PATCH', { ...oldClient, expected_updated_at: saved.updated_at, product_facts: null }), ctx(product))).status, 200);
  assert.equal(render((await read(product)).product_facts), '');
});

test('both real buyer detail components embed the shared product info and omit empty cards', () => {
  const common = {
    'next/navigation': { useRouter: () => ({}) },
    '@/lib/use-meta-event': { useMetaEvent: () => {} },
    '@/components/SiteContext': { useSiteKey: () => 'blendpick' },
    '@/components/ReviewSection': { default: () => null, __esModule: true },
    '@/components/blend/GroupbuyCalendar.module.css': {},
    '@/components/blend/GroupbuyCalendar': { default: () => null, __esModule: true },
    '@/components/blend/ProductHeading': { default: () => null, __esModule: true },
  };
  const Sanji = load('components/sanji/SanjiSalesPage.tsx', common).default;
  const Blend = load('components/ProductDetail.tsx', common).default;
  const props = {
    product: { id: id(5), name: '모의 상세', price: 10000, stock: 2, status: 'active', shipping_type: 'free' },
    images: [], options: [], addons: [], others: [], reviews: [], addonMulti: true, kakaoUrl: '',
    stats: { sold: 0, repeat: 0, viewed: 0 },
  };
  for (const component of [Sanji, Blend]) {
    assert.doesNotMatch(renderToStaticMarkup(React.createElement(component, props)), /구매 전 상품정보/);
    const product = { ...props.product, product_facts: {kind: 'goods', values: { components: '가상 구성' }} };
    assert.match(renderToStaticMarkup(React.createElement(component, { ...props, product })), /가상 구성/);
  }
});
