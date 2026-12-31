// 븨움(VIEUM) — LIMEN 과 예약 데이터가 섞이지 않는지, 공개 전에 새어 나가지 않는지, 자리표시가 남은 채 공개되지 않는지 확인한다.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
const { load, root } = require('./support/load.cjs');
const limen = require('../lib/limen-core.cjs');
const policy = require('../lib/limen-policy.cjs');
const { VIEUM, vieumCore, vieumMessages } = require('../lib/vieum.cjs');

const RATES = { weekday: 100000, friday: 120000, saturday: 140000, shoulder: 150000, peak: 160000 }; // 시험용 값
const roomKeys = Object.keys(VIEUM.roomNames), room = roomKeys[0];

test('VIEUM keeps its own ledger next to LIMEN in one database', async () => {
  const db = new PGlite(); let clock = '2026-11-16T03:00:00Z'; const now = () => new Date(clock);
  let queue = Promise.resolve();
  const query = (sql, args) => db.query(sql, args);
  const pool = { query, connect: async () => { const previous = queue; let release; queue = new Promise(r => { release = r; }); await previous; return { query, release }; } };
  const paid = new Map();
  const provider = {
    confirm: async ({ orderId, paymentKey, amount }) => { const p = { orderId, paymentKey, totalAmount: amount, currency: 'KRW', status: 'DONE' }; paid.set(orderId, p); return p; },
    lookup: async id => paid.get(id),
    cancel: async (_key, amount, _reason, id) => ({ ...paid.get(id), status: 'CANCELED', cancels: [{ cancelAmount: amount }] }),
  };
  const a = limen.service(pool, { now, provider }), b = vieumCore.service(pool, { now, provider });
  const stay = (roomKey, extra = {}) => ({ requestId: randomUUID(), room: roomKey, checkIn: '2026-11-18', checkOut: '2026-11-20', guests: 2, guestName: '테스트손님', guestPhone: '010-1234-5678', memo: '', agreed: true, ...extra });
  try {
    const raw = { query: sql => db.exec(sql) };
    await require('../scripts/prepare-limen.cjs').prepare(raw);
    const { prepare } = require('../scripts/prepare-vieum.cjs');
    await prepare(raw); await prepare(raw);
    // 기본 상태: 예약 닫힘, 요금 없음
    const start = await b.calendar();
    assert.equal(start.config.open, false); assert.equal(start.pay, true, '토스페이먼츠를 쓰되 예약은 닫혀 있다'); assert.equal('notifyPhone' in start.config, false);
    assert.deepEqual(Object.keys(start.rooms), roomKeys); assert.ok(Object.values(start.rooms[room].prices).every(price => price === null));
    assert.deepEqual(start.rooms[room].seasons, {}, 'LIMEN season calendar is not applied by default');
    await assert.rejects(b.request(stay(room), 'guest'), /받지 않고/);

    // 운영자가 요금을 넣고 신청 방식으로 연다
    const config = { ...vieumCore.DEFAULT_CONFIG, open: true, payOnline: false, rooms: Object.fromEntries(roomKeys.map(key => [key, { open: true, guests: 2, ...RATES }])) };
    await b.saveConfig(config);
    const requested = await b.request(stay(room), 'guest');
    assert.match(requested.booking.code, new RegExp(`^${VIEUM.codePrefixes[0]}-[A-Z2-9]{6}$`)); assert.equal(requested.booking.roomName, VIEUM.roomNames[room]);
    assert.equal(requested.booking.estimate.total, 200000);
    await assert.rejects(b.request(stay(room), 'other'), e => e.status === 409);
    // 같은 밤이라도 LIMEN 에는 아무 영향이 없고, 반대도 같다
    assert.deepEqual((await a.calendar()).rooms.two.taken, []);
    const other = await a.adminCreate(stay('two'));
    assert.match(other.booking.code, /^LM-/);
    assert.deepEqual((await b.calendar()).rooms[room].taken, ['2026-11-18', '2026-11-19']);
    assert.equal((await a.admin()).bookings.length, 1); assert.equal((await b.admin()).bookings.length, 1);
    // 다른 숙소의 예약번호로는 조회되지 않는다
    await assert.rejects(b.lookup({ code: other.booking.code, phone: '01012345678' }, 'x'), e => e.status === 404);
    await assert.rejects(a.lookup({ code: requested.booking.code, phone: '01012345678' }, 'x'), e => e.status === 404);
    assert.equal((await b.lookup({ code: requested.booking.code, phone: '01012345678' }, 'x')).booking.status, 'requested');
    assert.equal((await b.decide({ id: requested.row.id, action: 'decline' })).booking.status, 'declined');
    assert.deepEqual((await b.calendar()).rooms[room].taken, []);

    // 카드 결제를 켜면 결제 → 확정 → 환불까지 자기 원장에서 끝난다
    await b.saveConfig({ ...config, payOnline: true });
    const cal = await b.calendar(); assert.equal(cal.pay, true);
    const order = await b.reserve(stay(room, { agreedTerms: true, amount: 200000, termsKey: cal.termsKey }), 'guest');
    assert.equal((await b.confirm({ orderId: order.orderId, paymentKey: 'test-payment-key', amount: 200000 })).booking.status, 'confirmed');
    await assert.rejects(a.status(order.orderId, 'guest'), e => e.status === 404);
    assert.equal((await b.refund({ id: order.orderId, amount: 200000, reason: '시험 취소' })).booking.status, 'cancelled');
    assert.equal((await a.admin()).bookings.length, 1);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM jshouse_bookings')).rows[0].n, 1);
    await assert.rejects(db.query(`UPDATE ${VIEUM.table}_bookings SET room='two'`), /check/i);

    // 공구 판매 기간: 시작 전·종료 뒤에는 서버가 신청도 결제도 받지 않는다. LIMEN 달력에는 이 값이 없다
    const sale = { ...config, payOnline: true, saleStart: '2026-11-17T10:00', saleEnd: '2026-11-18T10:00' };
    await b.saveConfig(sale);
    const pay = () => b.reserve(stay(room, { agreedTerms: true, amount: 200000, termsKey: cal.termsKey, checkIn: '2026-11-24', checkOut: '2026-11-26' }), 'buyer');
    assert.equal((await b.calendar()).sale, 'before'); await assert.rejects(pay(), e => e.status === 409);
    await assert.rejects(b.request(stay(room), 'buyer'), e => e.status === 409);
    clock = '2026-11-17T01:00:00Z'; assert.equal((await b.calendar()).sale, 'open'); // 한국 시간 10:00
    const held = await pay(); assert.equal(held.payable, true);
    // 결제창을 닫으면 날짜가 바로 풀리고, 같은 일정으로 다시 결제할 수 있다
    assert.equal((await b.abandon(held.orderId, 'buyer')).booking.status, 'expired');
    assert.equal((await b.abandon((await pay()).orderId, 'buyer')).booking.status, 'expired');
    clock = '2026-11-18T01:00:00Z'; assert.equal((await b.calendar()).sale, 'ended'); await assert.rejects(pay(), e => e.status === 409);
    await assert.rejects(b.saveConfig({ ...sale, saleEnd: '2026-11-17T09:00' }), /종료/); await assert.rejects(b.saveConfig({ ...sale, saleEnd: '내일' }), /판매 기간/);
    assert.equal('sale' in (await a.calendar()), false);
    // 인원을 정하지 않은 처음 상태로는 저장도 되지 않는다 (빈 정보로 예약이 열리지 않게)
    await assert.rejects(b.saveConfig({ ...vieumCore.DEFAULT_CONFIG, open: true }));
  } finally {
    await db.close();
  }
});

test('refund dates shown at checkout match what the refund calculation gives on each day', () => {
  for (const high of [true, false]) for (const weekend of [true, false]) for (const lead of [0, 1, 2, 5, 12, 40]) {
    const checkIn = '2027-05-20', from = policy.addDays(checkIn, -lead), rows = policy.refundSchedule({ checkIn, high, weekend }, from);
    assert.equal(rows[0].from, from); assert.equal(rows.at(-1).until, checkIn);
    for (let i = 0; i <= lead; i++) {
      const day = policy.addDays(from, i), row = rows.filter(r => r.from <= day && day <= r.until);
      assert.equal(row.length, 1, day);
      assert.equal(row[0].percent, 100 - policy.refundQuote({ amount: 100000, checkIn, high, weekend }, new Date(`${day}T03:00:00Z`)).percent, `${day} ${high} ${weekend}`);
    }
  }
});

test('definitions cannot reuse the LIMEN tables, and names flow into terms and messages', () => {
  assert.notEqual(VIEUM.table, limen.LIMEN.table); assert.ok(VIEUM.codePrefixes.every(p => !limen.LIMEN.codePrefixes.includes(p)));
  assert.throws(() => limen.createStay({ ...VIEUM, table: 'x; DROP' }), /invalid/);
  const { schema } = require('../scripts/prepare-vieum.cjs');
  assert.throws(() => schema({ ...VIEUM, table: 'jshouse' }), /invalid/); assert.doesNotMatch(schema(VIEUM), /jshouse|'one'|'two'/);
  assert.ok(vieumCore.STANDARD_REFUND_TERMS.startsWith(`${VIEUM.name}의 취소·환불은`)); assert.doesNotMatch(vieumCore.STANDARD_REFUND_TERMS, /LIMEN/);
  const row = { code: 'VU-AB2CD3', room, guest_name: '김시험', guest_phone: '01012345678', check_in: '2026-11-18', check_out: '2026-11-20', guests: 2, estimate: {} };
  for (const message of [vieumMessages.guestMessage(row, 'confirmed'), vieumMessages.operatorMessage(row, 'requested')]) { assert.ok(message.includes(VIEUM.name)); assert.doesNotMatch(message, /LIMEN|limen/); }
});

const link = ({ children, href, prefetch, ...props }) => React.createElement('a', { ...props, href }, children);
const css = Object.fromEntries(['limen/fonts/pretendard.css', 'vieum/vieum.css'].map(name => [`@/components/${name}`, {}]));
const mocks = {
  'next/link': link, 'next/navigation': { useRouter: () => ({}), notFound() { throw Error('NOT_FOUND'); } }, '@tosspayments/tosspayments-sdk': {},
  '@/lib/analytics': { fbqTrack() {}, commerceParams() {}, trackPurchase() {} }, '@/lib/use-meta-event': { useMetaEvent() {} },
  '@/lib/site-server': { currentSite: async () => ({ key: 'blendpick' }) }, ...css,
};
const query = (value = {}) => ({ searchParams: Promise.resolve(value) });
const serverMock = { '@/lib/vieum-server': { vieumServer: { stayService: { readConfig: async () => { throw Error('no table yet'); } } }, vieumVisible: async () => true } };
const BLANK = /\[[^\]]*[가-힣][^\]]*\]/, FOREIGN = /LIMEN|리멘|연남|홍대|\/hotel\/limen|GS25|LM-|undefined|NaN|\d원/;

test('the page has its own structure, with none of the LIMEN layout, copy, photos or location', async () => {
  const page = file => load(file, { ...mocks, ...serverMock }).default;
  const html = renderToStaticMarkup(await page('app/hotel/vieum/page.tsx')(query()));
  const checkout = renderToStaticMarkup(await page('app/hotel/vieum/checkout/page.tsx')(query({ in: '2027-05-01', out: '2027-05-02', guests: '2' })));
  const result = renderToStaticMarkup(await page('app/hotel/vieum/result/page.tsx')());
  for (const id of ['top', 'house', 'yard', 'night', 'items', 'reserve', 'lookup', 'guide', 'location']) assert.ok(html.includes(`id="${id}"`), id);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${id}"`), `#${id} 로 가는 링크`);
  assert.ok(html.includes(`${VIEUM.codePrefixes[0]}-XXXXXX`)); assert.match(html, /<dd>문의<\/dd>/); assert.match(html, /비치된 편의물품/);
  // 리멘의 화면 구성과 움직임을 가져오지 않는다 (문 모양 틀, 문을 지나는 장면, 인트로, 붙어 있는 둘러보기)
  assert.doesNotMatch(html, /lm-(?:door|passage|intro|tour|hero|header|closing|rooms|mobilebar)|class="lm[ "]/);
  for (const text of [html, checkout, result]) assert.doesNotMatch(text, FOREIGN);
  // 화면에 쓰는 사진·영상은 모두 실제로 있고, 이 숙소의 것이다
  const files = new Set([...`${html}${checkout}`.matchAll(/\/hotel\/[a-z]+\/[\w-]+\.(?:webp|mp4)/g)].map(m => m[0]));
  assert.ok(files.size > 35); for (const file of files) { assert.match(file, /^\/hotel\/vieum\//); assert.ok(fs.existsSync(path.join(root, 'public', file)), file); }
  if (VIEUM.published) assert.doesNotMatch(html, BLANK, '공개하려면 빈칸을 모두 채워야 한다');
  else { assert.match(html, /준비 중인 화면입니다/); assert.match(html, /\[판매 시작일\]/); }
});

test('photo sizes match the files, every file is used, and none carries camera or location data', () => {
  const dir = path.join(root, 'public/hotel/vieum'), { PHOTO_SIZES, HOUSE, YARD, NIGHT, ITEMS } = load('components/vieum/content.ts'), CLIPS = [...HOUSE.items.map(item => item.clip), YARD.clip, NIGHT.clip].filter(Boolean);
  // WebP 의 크기와 들어 있는 묶음(chunk) 이름을 읽는다
  const webp = file => {
    const b = fs.readFileSync(path.join(dir, file)), chunks = [];
    assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP', file);
    for (let at = 12; at + 8 <= b.length; at += 8 + b.readUInt32LE(at + 4) + (b.readUInt32LE(at + 4) & 1)) chunks.push(b.toString('latin1', at, at + 4));
    const [width, height] = chunks[0] === 'VP8 ' ? [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff] : chunks[0] === 'VP8X' ? [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1] : [0, 0];
    return { width, height, chunks };
  };
  const expected = new Set();
  for (const [name, [width, height, small]] of Object.entries(PHOTO_SIZES)) {
    assert.deepEqual([webp(`${name}.webp`).width, webp(`${name}.webp`).height, webp(`${name}-sm.webp`).width], [width, height, small], name);
    expected.add(`${name}.webp`).add(`${name}-sm.webp`);
  }
  for (const item of ITEMS.flatMap(group => group.items)) { const file = path.basename(item.src), { width, height } = webp(file); assert.ok(width === height && width >= 260, file); assert.ok(item.label); expected.add(file); }
  for (const clip of CLIPS) expected.add(path.basename(clip.src)).add(path.basename(clip.poster));
  assert.deepEqual(fs.readdirSync(dir).sort(), [...expected].sort(), '쓰지 않는 파일이 남아 있지 않다');
  for (const file of expected) {
    if (file.endsWith('.webp')) assert.ok(!webp(file).chunks.some(chunk => ['EXIF', 'XMP '].includes(chunk)), `${file} 에 촬영 정보가 남아 있다`);
    else assert.doesNotMatch(fs.readFileSync(path.join(dir, file)).toString('latin1'), /com\.apple|\xa9xyz|location|creation|iPhone|Galaxy/i, file);
    assert.ok(fs.statSync(path.join(dir, file)).size < 700000, `${file} 이 너무 크다`);
  }
});

test('styles stay inside the page, and the heading font has every letter it needs', () => {
  const css = fs.readFileSync(path.join(root, 'components/vieum/vieum.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), { SERIF_TEXT } = load('components/vieum/content.ts');
  const flat = css.replace(/@(?:font-face|keyframes [\w-]+)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, '').replace(/@media[^{]*\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1');
  for (const [, selectors] of flat.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const selector of selectors.trim().split(/,(?![^(]*\))/)) assert.match(selector.trim(), /^(?:\.vu|\[data-in)/, selector);
  assert.doesNotMatch(flat.replace(/@media \(hover:hover\)/g, ''), /limen/);
  for (const page of ['page.tsx', 'checkout/page.tsx', 'result/page.tsx']) assert.doesNotMatch(fs.readFileSync(path.join(root, 'app/hotel/vieum', page), 'utf8'), /limen\.css/);
  const glyphs = new Set(fs.readFileSync(path.join(root, 'components/vieum/fonts/glyphs.txt'), 'utf8'));
  assert.deepEqual([...new Set(SERIF_TEXT)].filter(letter => !glyphs.has(letter)), [], 'components/vieum/fonts/README.md 를 보고 글꼴을 다시 만든다');
});

test('dates carried in the address are accepted only when they are a real stay', () => {
  const { staySelection } = load('lib/vieum-page.ts', serverMock);
  assert.deepEqual(staySelection({ in: '2027-05-01', out: '2027-05-03', guests: '4' }), { checkIn: '2027-05-01', checkOut: '2027-05-03', guests: 4 });
  assert.equal(staySelection({ in: '2027-05-01', out: '2027-05-03', guests: '-1' }).guests, 2);
  for (const bad of [{}, { in: '2027-05-01' }, { in: '2027-05-03', out: '2027-05-01' }, { in: '2027-02-30', out: '2027-03-02' }, { in: ['2027-05-01'], out: '2027-05-02' }, { in: '2027-05-01', out: '2029-05-01' }, { in: '"><script>', out: '2027-05-02' }]) assert.equal(staySelection(bad), undefined);
});

test('until it is published, production shows it to a signed-in admin only', async t => {
  if (VIEUM.published) return t.skip('published');
  let token = '';
  const server = load('lib/vieum-server.ts', {
    '@/lib/limen-server': { createStayServer: options => { assert.equal(options.cookie, VIEUM.cookie); return {}; } },
    'next/headers': { cookies: async () => ({ get: () => (token ? { value: token } : undefined) }) }, '@/lib/auth': { verifyAdminToken: async value => (value === 'valid' ? { id: '1' } : null) },
  });
  const before = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.equal(await server.vieumVisible(), false); await assert.rejects(server.vieumGate(), e => e.status === 404);
    token = 'forged'; assert.equal(await server.vieumVisible(), false);
    token = 'valid'; assert.equal(await server.vieumVisible(), true); await server.vieumGate();
  } finally {
    if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before;
  }
  const page = load('app/hotel/vieum/page.tsx', { ...mocks, '@/lib/vieum-server': { vieumServer: {}, vieumVisible: async () => false } });
  await assert.rejects(page.default(query()), /NOT_FOUND/);
  const checkoutPage = load('app/hotel/vieum/checkout/page.tsx', { ...mocks, '@/lib/vieum-server': { vieumServer: {}, vieumVisible: async () => false } });
  await assert.rejects(checkoutPage.default(query()), /NOT_FOUND/); assert.deepEqual(page.metadata.robots, { index: false, follow: false });
  // 손님용 API: 확인을 통과하지 못하면 예약 원장에 닿지 않는다
  const route = load('app/api/vieum/route.ts', {
    '@/lib/api-errors': { withApiErrors: (_name, handler) => handler }, '@/lib/sms': {}, '@/lib/phone-verify': {}, 'next/headers': {},
    '@/lib/limen-server': { guard: async () => {}, body: () => assert.fail('must stop at the gate'), failure: e => Response.json({ error: e.message }, { status: e.status || 500 }) },
    '@/lib/vieum-server': { vieumServer: { stayService: {}, owner: () => assert.fail('must stop at the gate') }, vieumGate: async () => { throw new limen.StayError('페이지를 찾을 수 없습니다.', 404); } },
  });
  const url = 'https://shop.blendpunch.com/api/vieum';
  assert.equal((await route.GET(new Request(url))).status, 404); assert.equal((await route.POST(new Request(url, { method: 'POST', body: '{}' }))).status, 404);
  // 메뉴·배너·사이트맵·홈·배포 과정 어디에도 아직 없다
  for (const file of ['app/sitemap.ts', 'lib/stay-banners.ts', 'components/blend/BlendHome.tsx', 'lib/admin-navigation.ts', '.github/workflows/deploy.yml']) assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /vieum/, file);
});
