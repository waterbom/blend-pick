// 공구 상품에 맞는 인스타 인플루언서 목록 만들기.
// 인스타 API 에는 키워드로 계정을 찾는 기능이 없고 해시태그 검색은 작성자를 알려 주지 않아서,
// 후보 이름을 네 곳(등록된 인플루언서·직접 입력·우리 계정 태그·웹 검색)에서 모은 뒤 공식 API 로 지표를 확인한다.
import {
  averageEngagement, countGroupbuyPosts, extractBioEmail, extractMentions, heuristicScore, inFollowerRange,
  normalizeUsername, type CreatorProfile, type CreatorSource,
} from '@/lib/agent/creators';
import { InstagramApiError, type InstagramProvider } from '@/lib/agent/instagram';
import type { AgentLlm, ProductBrief } from '@/lib/agent/claude';
import type { Queryable, Row } from '@/lib/agent/db';


export type FinderDeps = {
  pool: Queryable;
  instagram: InstagramProvider | null;
  llm: AgentLlm | null;
  seeds: () => Promise<string[]>;
  now?: () => Date;
};

export type FindRequest = {
  site: string;
  productId: string;
  product: ProductBrief;
  keywords: string[];
  manual: string[];
  minFollowers: number;
  maxFollowers: number;
  useWeb: boolean;
  limit?: number;
};

export type FoundCreator = {
  username: string;
  source: CreatorSource;
  followers: number | null;
  avgEngagement: number | null;
  groupbuyPosts: number;
  score: number;
  reason: string;
  bioEmail: string | null;
  contactEmail: string | null;
  contacted: boolean;
  profilePictureUrl: string | null;
};

export type FindResult = { creators: FoundCreator[]; notes: string[]; looked: number };

const CACHE_DAYS = 7;
const MAX_LOOKUPS = 40;
const MAX_MENTIONS = 15;
const RETENTION_DAYS = 180;

async function saveProfile(pool: Queryable, site: string, source: CreatorSource, p: CreatorProfile) {
  const engagement = averageEngagement(p.followers, p.posts);
  await pool.query(
    `INSERT INTO agent_creators(site,username,full_name,biography,website,profile_picture_url,followers,media_count,
       avg_engagement,groupbuy_posts,recent_captions,source,status,bio_email,checked_at,updated_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,'candidate',$13,NOW(),NOW())
     ON CONFLICT (site,username) DO UPDATE SET full_name=EXCLUDED.full_name,biography=EXCLUDED.biography,website=EXCLUDED.website,
       profile_picture_url=EXCLUDED.profile_picture_url,followers=EXCLUDED.followers,media_count=EXCLUDED.media_count,
       avg_engagement=EXCLUDED.avg_engagement,groupbuy_posts=EXCLUDED.groupbuy_posts,recent_captions=EXCLUDED.recent_captions,
       bio_email=EXCLUDED.bio_email,checked_at=NOW(),updated_at=NOW(),
       status=CASE WHEN agent_creators.status='excluded' THEN 'excluded' ELSE 'candidate' END`,
    [site, p.username, p.fullName, p.biography, p.website, p.profilePictureUrl, p.followers, p.mediaCount,
      engagement, countGroupbuyPosts(p.posts), JSON.stringify(p.posts.map(x => x.caption).filter(Boolean)), source, extractBioEmail(p.biography)],
  );
}

async function markUnavailable(pool: Queryable, site: string, username: string, source: CreatorSource) {
  await pool.query(
    `INSERT INTO agent_creators(site,username,source,status,checked_at) VALUES($1,$2,$3,'unavailable',NOW())
     ON CONFLICT (site,username) DO UPDATE SET checked_at=NOW(),updated_at=NOW(),
       status=CASE WHEN agent_creators.status='excluded' THEN 'excluded' ELSE 'unavailable' END`,
    [site, username, source],
  );
}

export async function findCreators(deps: FinderDeps, req: FindRequest): Promise<FindResult> {
  const { pool, instagram, llm } = deps;
  const notes: string[] = [];
  const limit = req.limit ?? 20;

  await pool.query(
    `DELETE FROM agent_creators WHERE site=$1 AND status<>'excluded' AND updated_at < NOW() - ($2 || ' days')::interval`,
    [req.site, String(RETENTION_DAYS)],
  );

  // 1. 후보 이름 모으기 (먼저 넣은 출처를 유지)
  const order = new Map<string, CreatorSource>();
  const add = (names: string[], source: CreatorSource) => {
    for (const raw of names) {
      const name = normalizeUsername(raw);
      if (name && !order.has(name)) order.set(name, source);
    }
  };
  add(req.manual, 'manual');
  add(await deps.seeds().catch(() => []), 'seed');
  if (instagram) add(await instagram.taggedAuthors().catch(() => []), 'tagged');
  if (req.useWeb) {
    if (!llm) notes.push('Claude 연결이 없어 웹 검색은 건너뛰었어요.');
    else {
      try { add(await llm.suggestUsernames(req.product, req.keywords), 'web'); }
      catch { notes.push('웹 검색이 실패해서 다른 출처만 썼어요.'); }
    }
  }

  const blocked = new Set<string>((await pool.query(
    `SELECT value FROM agent_suppressions WHERE site=$1 AND value LIKE '@%'`, [req.site])).rows.map(r => String(r.value).slice(1)));
  for (const name of blocked) order.delete(name);

  // 2. 공식 API 로 지표 확인 (7일 안에 본 계정은 저장된 값 사용)
  const cached = new Map<string, Row>((await pool.query(
    `SELECT username,status,checked_at FROM agent_creators WHERE site=$1 AND username = ANY($2::text[])`,
    [req.site, [...order.keys()]])).rows.map(r => [r.username, r]));
  const fresh = (name: string) => {
    const row = cached.get(name);
    return row?.checked_at && (deps.now?.() ?? new Date()).getTime() - new Date(row.checked_at).getTime() < CACHE_DAYS * 864e5;
  };

  let looked = 0;
  let stopped = false;
  const lookup = async (name: string, source: CreatorSource): Promise<CreatorProfile | null> => {
    if (!instagram || stopped || fresh(name) || looked >= MAX_LOOKUPS) return null;
    looked++;
    try {
      const profile = await instagram.discover(name);
      if (profile) await saveProfile(pool, req.site, source, profile);
      else await markUnavailable(pool, req.site, name, source);
      return profile;
    } catch (error) {
      stopped = true;
      const code = error instanceof InstagramApiError ? error.code : 'UNAVAILABLE';
      notes.push(code === 'RATE_LIMITED' ? '인스타 조회 한도에 걸려 일부만 확인했어요. 한 시간쯤 뒤 다시 찾아 주세요.'
        : code === 'TOKEN_INVALID' ? '인스타 연결이 만료됐어요. 설정에서 다시 연결해 주세요.'
        : '인스타 조회가 실패해서 일부만 확인했어요.');
      return null;
    }
  };

  if (!instagram) notes.push('인스타가 연결되지 않아 전에 확인해 둔 계정만 보여 드려요.');
  const profiles: CreatorProfile[] = [];
  for (const [name, source] of order) {
    const profile = await lookup(name, source);
    if (profile) profiles.push(profile);
  }

  // 3. 범위에 맞는 계정의 캡션 속 @계정을 한 단계 더 확인
  const inRange = profiles.filter(p => inFollowerRange(p.followers, req.minFollowers, req.maxFollowers));
  const mentions = extractMentions(inRange.flatMap(p => p.posts.map(x => x.caption)), [...order.keys(), ...blocked])
    .slice(0, MAX_MENTIONS);
  for (const name of mentions) {
    order.set(name, 'mention');
    await lookup(name, 'mention');
  }

  // 4. 저장된 값으로 목록 만들기
  const { rows } = await pool.query(
    `SELECT c.*, EXISTS(SELECT 1 FROM agent_proposals p WHERE p.site=c.site AND p.username=c.username AND p.product_id=$3::uuid
              AND p.status IN ('sending','sent','review','dm_copied')) AS contacted
       FROM agent_creators c
      WHERE c.site=$1 AND c.username = ANY($2::text[]) AND c.status='candidate'
        AND c.followers BETWEEN $4 AND $5`,
    [req.site, [...order.keys()], req.productId, req.minFollowers, req.maxFollowers],
  );
  if (!rows.length) {
    if (!order.size) notes.push('찾을 후보가 없어요. 아는 계정 몇 개를 붙여 넣거나 웹 검색을 켜 보세요.');
    return { creators: [], notes, looked };
  }

  const inputs = rows.map(r => ({
    username: r.username as string, followers: r.followers as number | null,
    avgEngagement: r.avg_engagement === null ? null : Number(r.avg_engagement),
    biography: r.biography as string | null, recentCaptions: (r.recent_captions ?? []) as string[],
    groupbuyPosts: Number(r.groupbuy_posts ?? 0),
  }));
  let scores = new Map<string, { score: number; reason: string }>();
  if (llm) {
    try { scores = new Map((await llm.score(req.product, inputs)).map(s => [s.username, s])); }
    catch { notes.push('Claude 점수 매기기가 실패해서 글 내용·반응률로만 매겼어요.'); }
  }
  for (const c of inputs) if (!scores.has(c.username)) scores.set(c.username, heuristicScore(req.keywords, c));

  for (const [username, s] of scores) {
    await pool.query(
      `INSERT INTO agent_matches(site,product_id,username,score,reason) VALUES($1,$2::uuid,$3,$4,$5)
       ON CONFLICT (site,product_id,username) DO UPDATE SET score=EXCLUDED.score,reason=EXCLUDED.reason,created_at=NOW()`,
      [req.site, req.productId, username, s.score, s.reason],
    );
  }

  const creators: FoundCreator[] = rows.map(r => ({
    username: r.username,
    source: (order.get(r.username) ?? r.source) as CreatorSource,
    followers: r.followers,
    avgEngagement: r.avg_engagement === null ? null : Number(r.avg_engagement),
    groupbuyPosts: Number(r.groupbuy_posts ?? 0),
    score: scores.get(r.username)!.score,
    reason: scores.get(r.username)!.reason,
    bioEmail: r.bio_email,
    contactEmail: r.contact_email,
    contacted: Boolean(r.contacted),
    profilePictureUrl: r.profile_picture_url,
  })).sort((a, b) => b.score - a.score || (b.followers ?? 0) - (a.followers ?? 0)).slice(0, limit);

  return { creators, notes, looked };
}
