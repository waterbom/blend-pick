const {test, before, beforeEach, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');
const {load} = require('./support/load.cjs');

// 업무 보조 에이전트: 실제 인스타·Claude·메일 대신 가짜를 쓰고, DB 는 격리된 PGlite 만 쓴다.
const db = new PGlite();
const pool = {query: async (...a) => { const r = await db.query(...a); return {...r, rowCount: r.affectedRows ?? r.rows.length}; }};
const SQL = fs.readFileSync('ops/sql/agent-assistant.sql', 'utf8');
const PRODUCT = '00000000-0000-4000-8000-0000000000aa';
const creators = load('lib/agent/creators.ts');
const instagramModule = load('lib/agent/instagram.ts');
const {InstagramApiError} = instagramModule;
const {findCreators} = load('lib/agent/finder.ts', {'@/lib/agent/instagram': instagramModule});
const proposal = load('lib/agent/proposal.ts');
const claude = load('lib/agent/claude.ts');

const product = {name: '실리콘 주방 조리도구 세트', brand: '키친랩', category: '생활·리빙', price: 39000, groupbuyPrice: 29000, description: null};
const cfg = {senderName: '블랜드픽 제휴팀', businessInfo: '블랜드펀치 · 서울시 어딘가 · 02-000-0000', publicOrigin: 'https://shop.example.com', unsubscribeSecret: 'x'.repeat(40), dailyLimit: 2};

function profile(username, followers, captions, extra = {}) {
  return {username, fullName: username, biography: extra.bio ?? `${username} 살림 기록`, website: null, profilePictureUrl: null, followers, mediaCount: 100,
    posts: captions.map(caption => ({caption, likes: Math.round(followers * 0.03), comments: 10, timestamp: null}))};
}

function fakeInstagram(map, opts = {}) {
  const calls = [];
  return {calls, provider: {
    async discover(name) { calls.push(name); if (opts.failAfter !== undefined && calls.length > opts.failAfter) throw new InstagramApiError('RATE_LIMITED'); return map[name] ?? null; },
    async taggedAuthors() { return opts.tagged ?? []; },
  }};
}

const baseReq = {site: 'blendpick', productId: PRODUCT, product, keywords: ['실리콘', '주방', '조리도구'], manual: [], minFollowers: 10000, maxFollowers: 300000, useWeb: false};

before(async () => {
  await db.exec(SQL);
  // 회원 계정은 운영에선 OS DB 에 있다. 시험에서는 같은 PGlite 에 최소 열만 만든다.
  await db.exec(`CREATE TABLE shop_users (id uuid PRIMARY KEY, email text, name text, is_active boolean, is_verified boolean)`);
});
beforeEach(async () => { await db.exec('TRUNCATE agent_creators, agent_matches, agent_proposals, agent_suppressions, agent_staff, shop_users'); });
after(() => db.close());

test('migration runs twice without touching saved rows', async () => {
  await pool.query("INSERT INTO agent_suppressions(site,value,reason) VALUES('blendpick','a@b.co','unsubscribe')");
  await db.exec(SQL);
  assert.equal((await pool.query('SELECT * FROM agent_suppressions')).rows.length, 1);
});

test('usernames, mentions and bio email are parsed strictly', () => {
  assert.equal(creators.normalizeUsername('@Kitchen.Mom'), 'kitchen.mom');
  assert.equal(creators.normalizeUsername('https://www.instagram.com/home_cafe/?hl=ko'), 'home_cafe');
  assert.equal(creators.normalizeUsername('bad name'), null);
  assert.equal(creators.normalizeUsername('a..b'), null);
  assert.deepEqual(creators.parseUsernameList('@one, two\n@one  bad!name'), ['one', 'two']);
  assert.deepEqual(creators.extractMentions(['with @friend_a and @Friend_A, mail me@site.com', '@me'], ['me']), ['friend_a']);
  assert.equal(creators.extractBioEmail('협찬 문의 ▶ Hello.Shop@Mail.com'), 'hello.shop@mail.com');
  assert.equal(creators.averageEngagement(1000, [{caption: '', likes: 40, comments: 10}, {caption: '', likes: null, comments: null}]), 0.05);
  assert.deepEqual(creators.productKeywords('[키친랩] 실리콘 조리도구 5종 세트', '생활·리빙', null).slice(0, 3), ['키친랩', '실리콘', '조리도구']);
});

test('finder gathers seeds, manual and mentions, filters range, suppression and exclusions, and scores without Claude', async () => {
  const ig = fakeInstagram({
    kitchen_a: profile('kitchen_a', 50000, ['실리콘 주방 조리도구 공구 오픈 @kitchen_c', '오늘의 주방']),
    kitchen_b: profile('kitchen_b', 2000, ['주방 정리']),
    kitchen_c: profile('kitchen_c', 80000, ['홈카페 일상']),
    blocked_d: profile('blocked_d', 60000, ['주방']),
    gone_e: profile('gone_e', 60000, ['주방']),
  }, {tagged: ['kitchen_b']});
  await pool.query("INSERT INTO agent_suppressions(site,value,reason) VALUES('blendpick','@blocked_d','manual')");
  await pool.query("INSERT INTO agent_creators(site,username,source,status) VALUES('blendpick','gone_e','manual','excluded')");
  const r = await findCreators({pool, instagram: ig.provider, llm: null, seeds: async () => ['@Kitchen_A', 'not valid!']},
    {...baseReq, manual: ['blocked_d', 'gone_e', 'nobody_x']});
  assert.ok(!ig.calls.includes('blocked_d'), 'suppressed accounts are never looked up');
  assert.deepEqual(r.creators.map(c => c.username), ['kitchen_a', 'kitchen_c']);
  assert.equal(r.creators[0].source, 'seed');
  assert.equal(r.creators[1].source, 'mention');
  assert.ok(r.creators[0].score > r.creators[1].score);
  assert.match(r.creators[0].reason, /실리콘/);
  assert.equal((await pool.query("SELECT status FROM agent_creators WHERE username='nobody_x'")).rows[0].status, 'unavailable');
  assert.equal((await pool.query("SELECT status FROM agent_creators WHERE username='gone_e'")).rows[0].status, 'excluded');
  assert.equal((await pool.query('SELECT COUNT(*)::int n FROM agent_matches')).rows[0].n, 2);
});

test('fresh cache avoids repeat lookups; without Instagram only saved accounts are listed', async () => {
  const ig = fakeInstagram({kitchen_a: profile('kitchen_a', 50000, ['실리콘 주방'])});
  await findCreators({pool, instagram: ig.provider, llm: null, seeds: async () => []}, {...baseReq, manual: ['kitchen_a']});
  await findCreators({pool, instagram: ig.provider, llm: null, seeds: async () => []}, {...baseReq, manual: ['kitchen_a']});
  assert.equal(ig.calls.length, 1);
  const offline = await findCreators({pool, instagram: null, llm: null, seeds: async () => []}, {...baseReq, manual: ['kitchen_a']});
  assert.deepEqual(offline.creators.map(c => c.username), ['kitchen_a']);
  assert.ok(offline.notes.some(n => n.includes('인스타가 연결되지 않아')));
});

test('rate limit stops further lookups and says so', async () => {
  const ig = fakeInstagram({a1: profile('a1', 20000, ['주방']), a2: profile('a2', 20000, ['주방']), a3: profile('a3', 20000, ['주방'])}, {failAfter: 1});
  const r = await findCreators({pool, instagram: ig.provider, llm: null, seeds: async () => []}, {...baseReq, manual: ['a1', 'a2', 'a3']});
  assert.equal(ig.calls.length, 2);
  assert.deepEqual(r.creators.map(c => c.username), ['a1']);
  assert.ok(r.notes.some(n => n.includes('조회 한도')));
});

test('Claude scores are used, and a Claude failure falls back to the plain score', async () => {
  const ig = fakeInstagram({a1: profile('a1', 20000, ['실리콘 주방']), a2: profile('a2', 20000, ['여행'])});
  const llm = {score: async (_p, list) => list.map(c => ({username: c.username, score: c.username === 'a2' ? 90 : 10, reason: 'Claude 판단'})), suggestUsernames: async () => ['a2'], draft: async () => { throw Error('unused'); }};
  const r = await findCreators({pool, instagram: ig.provider, llm, seeds: async () => []}, {...baseReq, manual: ['a1'], useWeb: true});
  assert.deepEqual(r.creators.map(c => [c.username, c.score, c.source]), [['a2', 90, 'web'], ['a1', 10, 'manual']]);
  const broken = {...llm, score: async () => { throw Error('down'); }};
  const r2 = await findCreators({pool, instagram: ig.provider, llm: broken, seeds: async () => []}, {...baseReq, manual: ['a1', 'a2']});
  assert.ok(r2.notes.some(n => n.includes('글 내용·반응률로만')));
  assert.equal(r2.creators[0].username, 'a1');
});

test('final mail carries the ad label once, sender identity and a working unsubscribe link', () => {
  const mail = proposal.renderMail(cfg, 'blendpick', {to_email: 'Creator@Mail.com', subject: '(광고) 공구 제안', body: '안녕하세요'});
  assert.equal(mail.subject, '(광고) 공구 제안');
  assert.equal(mail.to, 'creator@mail.com');
  assert.match(mail.text, /보낸 곳: 블랜드펀치/);
  const url = new URL(mail.headers['List-Unsubscribe'].slice(1, -1));
  assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(mail.text.includes(url.toString()));
  assert.equal(proposal.verifyUnsubscribe(cfg.unsubscribeSecret, 'blendpick', url.searchParams.get('e'), url.searchParams.get('t')), 'creator@mail.com');
  assert.equal(proposal.verifyUnsubscribe(cfg.unsubscribeSecret, 'sanjipick', url.searchParams.get('e'), url.searchParams.get('t')), null);
  assert.equal(proposal.verifyUnsubscribe(cfg.unsubscribeSecret, 'blendpick', url.searchParams.get('e'), 'x'.repeat(32)), null);
});

test('sender config is off until every legal and mail setting is present', () => {
  const env = {AGENT_BUSINESS_INFO: '블랜드펀치', AGENT_UNSUBSCRIBE_SECRET: 'y'.repeat(40), GMAIL_USER: 'a@b.co', GMAIL_APP_PASSWORD: 'p'};
  assert.ok(proposal.senderConfig(env, 'shop.example.com'));
  assert.equal(proposal.senderConfig({...env, AGENT_BUSINESS_INFO: ''}, 'shop.example.com'), null);
  assert.equal(proposal.senderConfig({...env, AGENT_UNSUBSCRIBE_SECRET: 'short'}, 'shop.example.com'), null);
  assert.equal(proposal.senderConfig({...env, GMAIL_APP_PASSWORD: undefined}, 'shop.example.com'), null);
});

async function draftRow(to = 'creator@mail.com', username = 'kitchen_a') {
  const {rows} = await pool.query(`INSERT INTO agent_proposals(site,product_id,username,to_email,subject,body,created_by)
    VALUES('blendpick',$1,$2,$3,'공구 제안','본문','admin') RETURNING id::text`, [PRODUCT, username, to]);
  return rows[0].id;
}
const hashOf = async id => proposal.mailHash(proposal.renderMail(cfg, 'blendpick', (await pool.query('SELECT * FROM agent_proposals WHERE id=$1', [id])).rows[0]));

test('a mail goes out only for the exact text the staff confirmed, once', async () => {
  const id = await draftRow();
  let sends = 0;
  const transport = async () => { sends++; return {ok: true}; };
  const stale = await proposal.sendProposal({pool, transport}, {site: 'blendpick', id, approver: {id: 'admin:1', name: '관리자'}, confirmHash: 'f'.repeat(64), cfg});
  assert.equal(stale.status, 409);
  assert.equal(sends, 0);
  const hash = await hashOf(id);
  assert.deepEqual(await proposal.sendProposal({pool, transport}, {site: 'blendpick', id, approver: {id: 'admin:1', name: '관리자'}, confirmHash: hash, cfg}), {ok: true, status: 'sent'});
  assert.equal((await proposal.sendProposal({pool, transport}, {site: 'blendpick', id, approver: {id: 'admin:1', name: '관리자'}, confirmHash: hash, cfg})).status, 409);
  assert.equal(sends, 1);
  const row = (await pool.query('SELECT status,approved_by,approved_by_name,approved_hash FROM agent_proposals WHERE id=$1', [id])).rows[0];
  assert.deepEqual([row.status, row.approved_by, row.approved_by_name, row.approved_hash], ['sent', 'admin:1', '관리자', hash]);
  const other = await proposal.sendProposal({pool, transport}, {site: 'sanjipick', id, approver: {id: 'admin:1', name: '관리자'}, confirmHash: hash, cfg});
  assert.equal(other.status, 404);
});

test('suppressed addresses, the daily limit and unclear results stop or park the send', async () => {
  let sends = 0;
  const ok = async () => { sends++; return {ok: true}; };
  await pool.query("INSERT INTO agent_suppressions(site,value,reason) VALUES('blendpick','no@mail.com','unsubscribe'),('blendpick','@blocked','manual')");
  const a = await draftRow('no@mail.com');
  assert.equal((await proposal.sendProposal({pool, transport: ok}, {site: 'blendpick', id: a, approver: {id: 'admin:1', name: '관리자'}, confirmHash: await hashOf(a), cfg})).status, 409);
  const b = await draftRow('ok@mail.com', 'blocked');
  assert.equal((await proposal.sendProposal({pool, transport: ok}, {site: 'blendpick', id: b, approver: {id: 'admin:1', name: '관리자'}, confirmHash: await hashOf(b), cfg})).status, 409);
  assert.equal(sends, 0);

  const c = await draftRow('c@mail.com');
  const unclear = await proposal.sendProposal({pool, transport: async () => { throw Error('socket'); }}, {site: 'blendpick', id: c, approver: {id: 'admin:1', name: '관리자'}, confirmHash: await hashOf(c), cfg});
  assert.equal(unclear.outcome, 'review');
  assert.equal((await pool.query('SELECT status FROM agent_proposals WHERE id=$1', [c])).rows[0].status, 'review');
  const d = await draftRow('d@mail.com');
  const rejected = await proposal.sendProposal({pool, transport: async () => ({ok: false, definite: true, code: 'SMTP_550'})}, {site: 'blendpick', id: d, approver: {id: 'admin:1', name: '관리자'}, confirmHash: await hashOf(d), cfg});
  assert.equal(rejected.outcome, 'failed');
  const e = await draftRow('e@mail.com');
  const limited = await proposal.sendProposal({pool, transport: ok}, {site: 'blendpick', id: e, approver: {id: 'admin:1', name: '관리자'}, confirmHash: await hashOf(e), cfg});
  assert.equal(limited.status, 429, 'two approvals today already used the limit of 2');
  assert.equal(sends, 0);
});

test('Claude helpers parse structured output, flag refusals, and the template never invents numbers', async () => {
  const reply = text => ({beta: {messages: {create: async params => { reply.last = params; return {stop_reason: 'end_turn', content: [{type: 'text', text}]}; }}}});
  const llm = claude.claudeAgentLlm(reply('{"results":[{"username":"a1","score":140,"reason":"주방 글 많음"},{"username":"zz","score":50,"reason":"x"}]}'));
  assert.deepEqual(await llm.score(product, [{username: 'a1', followers: 1, avgEngagement: null, biography: null, recentCaptions: []}]), [{username: 'a1', score: 100, reason: '주방 글 많음'}]);
  assert.equal(reply.last.model, 'claude-opus-5-5');
  assert.equal(reply.last.fallbacks, 'default');
  assert.equal(reply.last.tools, undefined, 'scoring never browses the web');
  const client = reply('{"subject":"제안","body":"본문","dm":"DM"}');
  const drafted = await claude.claudeAgentLlm(client).draft({product, creator: {username: 'a1', fullName: null, biography: null, recentCaptions: []}, terms: {commissionRate: 12, startDate: null, endDate: null, note: null}, senderName: '팀'});
  assert.deepEqual(drafted, {subject: '제안', body: '본문', dm: 'DM'});
  const searched = claude.claudeAgentLlm({beta: {messages: {create: async () => ({stop_reason: 'end_turn', content: [
    {type: 'fallback', from: {model: 'a'}, to: {model: 'b'}}, {type: 'text', text: '찾아볼게요 {'}, {type: 'server_tool_use', id: 's', name: 'web_search', input: {}},
    {type: 'web_search_tool_result', tool_use_id: 's', content: []}, {type: 'text', text: '{"usernames":["@Kitchen_A","nope!"]}'}]})}}});
  assert.deepEqual(await searched.suggestUsernames(product, ['주방']), ['@Kitchen_A', 'nope!'], 'only the answer after the search is read; the finder cleans names');
  const refused = claude.claudeAgentLlm({beta: {messages: {create: async () => ({stop_reason: 'refusal', content: []})}}});
  await assert.rejects(refused.draft({product, creator: {username: 'a1', fullName: null, biography: null, recentCaptions: []}, terms: {commissionRate: 12, startDate: null, endDate: null, note: null}, senderName: '팀'}), /REFUSED/);
  const t = claude.templateDraft({product, creator: {username: 'a1', fullName: null, biography: null, recentCaptions: []}, terms: {commissionRate: 12, startDate: '2027-01-05', endDate: null, note: null}, senderName: '블랜드픽 제휴팀'});
  assert.match(t.body, /판매 금액의 12%/);
  assert.match(t.body, /2027-01-05 ~ 협의/);
  assert.match(t.body, /공구가 29,000원/);
  assert.doesNotMatch(t.subject, /광고/);
});

test('send route needs a signed-in admin and an explicit confirmation', async () => {
  let ctx = null;
  const mocks = {'@/lib/db-shop': pool, '@/lib/agent/server': {agentActor: async () => ctx, agentSender: async () => cfg, gmailTransport: () => async () => ({ok: true})}};
  const route = load('app/api/admin/agent/proposals/[id]/send/route.ts', mocks);
  const id = await draftRow();
  const call = body => route.POST(new Request('https://shop.example.com/x', {method: 'POST', body: JSON.stringify(body)}), {params: Promise.resolve({id})});
  assert.equal((await call({confirmed: true, confirmHash: await hashOf(id)})).status, 401);
  ctx = {actor: {kind: 'staff', id: 'staff:u1', name: '김직원'}, site: 'blendpick'};
  assert.equal((await call({confirmHash: await hashOf(id)})).status, 400);
  assert.equal((await call({confirmed: true, confirmHash: await hashOf(id)})).status, 200);
});

test('unsubscribe link adds the address to the do-not-contact list', async () => {
  process.env.AGENT_UNSUBSCRIBE_SECRET = cfg.unsubscribeSecret;
  const route = load('app/api/agent/unsubscribe/route.ts', {'@/lib/db-shop': pool});
  const url = proposal.unsubscribeUrl(cfg, 'blendpick', 'Creator@Mail.com');
  assert.equal((await route.GET(new Request(url))).status, 200);
  assert.equal((await pool.query('SELECT COUNT(*)::int n FROM agent_suppressions')).rows[0].n, 0, 'opening the link alone does not unsubscribe');
  assert.equal((await route.POST(new Request(url, {method: 'POST', headers: {'x-real-ip': '1.1.1.1'}}))).status, 200);
  assert.deepEqual((await pool.query('SELECT value,reason FROM agent_suppressions')).rows, [{value: 'creator@mail.com', reason: 'unsubscribe'}]);
  assert.equal((await route.POST(new Request(url.replace(/t=[^&]+/, 't=bad'), {method: 'POST', headers: {'x-real-ip': '1.1.1.2'}}))).status, 400);
});

const staff = load('lib/agent/staff.ts');
const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';
const U3 = '00000000-0000-4000-8000-000000000003';
async function members() {
  await pool.query(`INSERT INTO shop_users(id,email,name,is_active,is_verified) VALUES
    ($1,'kim@team.kr','김직원',true,true), ($2,'lee@team.kr','이대기',true,false), ($3,'park@team.kr','박정지',false,true)`, [U1, U2, U3]);
}
const admin = {kind: 'admin', id: 'admin:1', name: '대표'};

test('only verified, active members can be added as staff, per site', async () => {
  await members();
  assert.equal((await staff.addStaff(pool, pool, 'blendpick', 'nobody@team.kr', admin)).status, 404);
  assert.equal((await staff.addStaff(pool, pool, 'blendpick', 'lee@team.kr', admin)).status, 409);
  assert.equal((await staff.addStaff(pool, pool, 'blendpick', 'park@team.kr', admin)).status, 409);
  assert.equal((await staff.addStaff(pool, pool, 'blendpick', 'not an email', admin)).status, 400);
  const added = await staff.addStaff(pool, pool, 'blendpick', ' Kim@Team.kr ', admin);
  assert.equal(added.ok, true);
  assert.deepEqual([added.staff.userId, added.staff.email, added.staff.name], [U1, 'kim@team.kr', '김직원']);
  await staff.addStaff(pool, pool, 'blendpick', 'kim@team.kr', admin);
  assert.equal((await staff.listStaff(pool, 'blendpick')).length, 1);
  assert.deepEqual(await staff.listStaff(pool, 'sanjipick'), []);

  assert.deepEqual(await staff.staffActor(pool, pool, 'blendpick', U1), {kind: 'staff', id: `staff:${U1}`, name: '김직원'});
  assert.equal(await staff.staffActor(pool, pool, 'sanjipick', U1), null, 'staff of one site cannot use the other');
  assert.equal(await staff.staffActor(pool, pool, 'blendpick', U2), null);
  await pool.query('UPDATE shop_users SET is_active=false WHERE id=$1', [U1]);
  assert.equal(await staff.staffActor(pool, pool, 'blendpick', U1), null, 'a blocked member loses access at once');
  await pool.query('UPDATE shop_users SET is_active=true WHERE id=$1', [U1]);
  assert.equal(await staff.removeStaff(pool, 'blendpick', U1), true);
  assert.equal(await staff.staffActor(pool, pool, 'blendpick', U1), null, 'removed staff lose access at once');
});

test('the panel lets in the admin and registered staff only', async () => {
  await members();
  await staff.addStaff(pool, pool, 'blendpick', 'kim@team.kr', admin);
  let jar = {};
  const server = load('lib/agent/server.ts', {
    'next/headers': {cookies: async () => ({get: k => jar[k] ? {value: jar[k]} : undefined}), headers: async () => new Headers()},
    '@/lib/auth': {verifyAdminToken: async t => t === 'admin-ok' ? {id: '1', email: 'admin@blendpick.com', name: '대표'} : null,
      verifyToken: async t => t.startsWith('member:') ? {id: t.slice(7), role: 'customer'} : null},
    '@/lib/admin-site': {currentAdminSite: async () => ({key: 'blendpick'}), adminProductScopeSql: () => ({sql: 'true', param: []})},
    '@/lib/db-shop': pool, '@/lib/db': pool,
  });
  assert.equal(await server.agentActor(), null);
  jar = {admin_token: 'admin-ok'};
  assert.deepEqual(await server.agentActor(), {actor: {kind: 'admin', id: 'admin:1', name: '대표'}, site: 'blendpick'});
  jar = {admin_token: 'forged', shop_token: `member:${U1}`};
  assert.deepEqual(await server.agentActor(), {actor: {kind: 'staff', id: `staff:${U1}`, name: '김직원'}, site: 'blendpick'});
  jar = {shop_token: `member:${U3}`};
  assert.equal(await server.agentActor(), null, 'ordinary members are refused');
});

test('staff list is admin-only, and the staff page sends people to the right place', async () => {
  await members();
  let ctx = {actor: {kind: 'staff', id: `staff:${U1}`, name: '김직원'}, site: 'blendpick'};
  const route = load('app/api/admin/agent/staff/route.ts', {'@/lib/db-shop': pool, '@/lib/db': pool, '@/lib/agent/server': {agentActor: async () => ctx}});
  const post = body => route.POST(new Request('https://shop.example.com/x', {method: 'POST', body: JSON.stringify(body)}));
  assert.equal((await post({email: 'kim@team.kr'})).status, 403);
  ctx = {actor: admin, site: 'blendpick'};
  assert.equal((await post({email: 'kim@team.kr'})).status, 201);
  assert.equal((await route.DELETE(new Request('https://shop.example.com/x', {method: 'DELETE', body: JSON.stringify({userId: U1})}))).status, 400);
  assert.equal((await route.DELETE(new Request('https://shop.example.com/x', {method: 'DELETE', body: JSON.stringify({userId: U1, confirmed: true})}))).status, 200);

  let pageCtx = null; let jar = {};
  const Window = () => null;
  const page = load('app/agent/page.tsx', {
    '@/lib/agent/server': {agentActor: async () => pageCtx},
    'next/headers': {cookies: async () => ({get: k => jar[k] ? {value: jar[k]} : undefined})},
    'next/navigation': {redirect: url => { throw Error(`REDIRECT:${url}`); }},
    '@/components/admin/agent/AgentWindow': Window, '@/components/admin/agent/agent.module.css': {},
  }).default;
  await assert.rejects(page(), /REDIRECT:\/login\?redirect=%2Fagent/);
  pageCtx = {actor: admin, site: 'blendpick'};
  await assert.rejects(page(), /REDIRECT:\/admin\/agent/);
  pageCtx = {actor: ctx.actor, site: 'blendpick'};
  pageCtx.actor = {kind: 'staff', id: `staff:${U1}`, name: '김직원'};
  const shown = await page();
  assert.equal(shown.props.children.type, Window);
  pageCtx = null; jar = {shop_token: 'member'};
  const refused = JSON.stringify(await page());
  assert.match(refused, /직원으로 등록해 달라고/);
});
