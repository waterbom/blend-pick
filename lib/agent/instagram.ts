// 인스타그램 공식 API(페이스북 로그인 방식)만 쓴다. 비밀번호 저장, 로그인된 화면 읽기, 페이지 긁어오기는 하지 않는다.
// 필요한 설정: 블랜드펀치 인스타를 비즈니스 계정으로 두고 페이스북 페이지에 연결한 뒤
//   META_IG_USER_ID  = 그 인스타 비즈니스 계정 id
//   META_ACCESS_TOKEN = instagram_basic, instagram_manage_insights, pages_read_engagement 권한이 있는 토큰
import type { CreatorProfile, RecentPost } from '@/lib/agent/creators';

export type InstagramProvider = {
  /** 비즈니스·크리에이터 계정의 공개 지표. 개인 계정이거나 없는 계정이면 null. */
  discover(username: string): Promise<CreatorProfile | null>;
  /** 블랜드펀치 계정을 태그한 게시물의 작성자. */
  taggedAuthors(): Promise<string[]>;
};

export class InstagramApiError extends Error {
  constructor(public code: 'NOT_CONFIGURED' | 'RATE_LIMITED' | 'TOKEN_INVALID' | 'UNAVAILABLE') { super(code); }
}

export function instagramConfigured(): boolean {
  return Boolean(process.env.META_IG_USER_ID && process.env.META_ACCESS_TOKEN);
}

const MEDIA_FIELDS = 'caption,like_count,comments_count,timestamp';
const PROFILE_FIELDS = `username,name,biography,website,followers_count,media_count,profile_picture_url,media.limit(12){${MEDIA_FIELDS}}`;

type GraphMedia = { caption?: string; like_count?: number; comments_count?: number; timestamp?: string };
type GraphProfile = {
  username: string; name?: string; biography?: string; website?: string; profile_picture_url?: string;
  followers_count?: number; media_count?: number; media?: { data?: GraphMedia[] };
};

export function toProfile(raw: GraphProfile): CreatorProfile {
  const posts: RecentPost[] = (raw.media?.data ?? []).map(m => ({
    caption: (m.caption ?? '').slice(0, 600),
    likes: typeof m.like_count === 'number' ? m.like_count : null,
    comments: typeof m.comments_count === 'number' ? m.comments_count : null,
    timestamp: m.timestamp ?? null,
  }));
  return {
    username: raw.username.toLowerCase(),
    fullName: raw.name ?? null,
    biography: raw.biography ?? null,
    website: raw.website ?? null,
    profilePictureUrl: raw.profile_picture_url ?? null,
    followers: typeof raw.followers_count === 'number' ? raw.followers_count : null,
    mediaCount: typeof raw.media_count === 'number' ? raw.media_count : null,
    posts,
  };
}

export function graphInstagramProvider(fetchImpl: typeof fetch = fetch): InstagramProvider {
  const userId = process.env.META_IG_USER_ID;
  const token = process.env.META_ACCESS_TOKEN;
  const version = process.env.META_GRAPH_VERSION || 'v26.0';
  if (!userId || !token) throw new InstagramApiError('NOT_CONFIGURED');
  const base = `https://graph.facebook.com/${version}/${encodeURIComponent(userId)}`;

  async function call(query: URLSearchParams): Promise<Record<string, unknown> | null> {
    query.set('access_token', token!);
    let res: Response;
    try {
      res = await fetchImpl(`${base}?${query}`, { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    } catch {
      throw new InstagramApiError('UNAVAILABLE');
    }
    const body = await res.json().catch(() => null) as { error?: { code?: number; error_subcode?: number } } | null;
    if (res.ok) return body as Record<string, unknown> | null;
    const code = body?.error?.code;
    // 4·17·32·613: 호출 한도. 190: 토큰 만료·폐기. 110/100 계열: 없는 계정·개인 계정.
    if (code === 4 || code === 17 || code === 32 || code === 613) throw new InstagramApiError('RATE_LIMITED');
    if (code === 190) throw new InstagramApiError('TOKEN_INVALID');
    if (res.status === 400) return null;
    throw new InstagramApiError('UNAVAILABLE');
  }

  return {
    async discover(username) {
      const body = await call(new URLSearchParams({ fields: `business_discovery.username(${username}){${PROFILE_FIELDS}}` }));
      const raw = body?.business_discovery as GraphProfile | undefined;
      return raw?.username ? toProfile(raw) : null;
    },
    async taggedAuthors() {
      const res = await fetchImpl(`${base}/tags?${new URLSearchParams({ fields: 'username', limit: '50', access_token: token })}`,
        { signal: AbortSignal.timeout(10_000), cache: 'no-store' }).catch(() => null);
      if (!res?.ok) return [];
      const body = await res.json().catch(() => null) as { data?: { username?: string }[] } | null;
      return (body?.data ?? []).map(m => m.username?.toLowerCase()).filter((v): v is string => Boolean(v));
    },
  };
}
