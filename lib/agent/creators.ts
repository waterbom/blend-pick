// 인스타 후보 계정을 다루는 순수 함수. DB·네트워크를 쓰지 않아 시험하기 쉽다.

export type CreatorSource = 'seed' | 'manual' | 'tagged' | 'mention' | 'web';

export type RecentPost = { caption: string; likes: number | null; comments: number | null; timestamp: string | null };

export type CreatorProfile = {
  username: string;
  fullName: string | null;
  biography: string | null;
  website: string | null;
  profilePictureUrl: string | null;
  followers: number | null;
  mediaCount: number | null;
  posts: RecentPost[];
};

export type CreatorRow = {
  username: string;
  source: CreatorSource;
  followers: number | null;
  avgEngagement: number | null;
  groupbuyPosts: number;
  biography: string | null;
  bioEmail: string | null;
  contactEmail: string | null;
  recentCaptions: string[];
};

const USERNAME = /^[a-z0-9._]{1,30}$/;

/** '@Name', 'instagram.com/name/', ' name ' 모두 'name' 으로. 인스타 계정명 규칙에 맞지 않으면 null. */
export function normalizeUsername(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let value = input.trim().toLowerCase();
  const url = value.match(/instagram\.com\/([^/?#\s]+)/);
  if (url) value = url[1];
  value = value.replace(/^@+/, '').replace(/\/+$/, '');
  if (!USERNAME.test(value) || value.startsWith('.') || value.endsWith('.') || value.includes('..')) return null;
  return value;
}

/** 여러 줄·쉼표로 붙여 넣은 계정 목록. 중복과 잘못된 값은 버린다. */
export function parseUsernameList(text: unknown, limit = 50): string[] {
  if (typeof text !== 'string') return [];
  const out = new Set<string>();
  for (const part of text.split(/[\s,]+/)) {
    const name = normalizeUsername(part);
    if (name) out.add(name);
    if (out.size >= limit) break;
  }
  return [...out];
}

/** 캡션에 나온 @계정. 협업·추천 계정을 한 단계 넓혀 찾는 데 쓴다. */
export function extractMentions(captions: string[], exclude: Iterable<string> = []): string[] {
  const skip = new Set([...exclude].map(v => v.toLowerCase()));
  const out = new Set<string>();
  for (const caption of captions) {
    for (const match of caption.matchAll(/(?:^|[^a-z0-9._@])@([a-z0-9._]{1,30})/gi)) {
      const name = normalizeUsername(match[1]);
      if (name && !skip.has(name)) out.add(name);
    }
  }
  return [...out];
}

/** 소개글에 적힌 협찬·문의 메일. 직원이 확인하기 전에는 보내는 주소로 쓰지 않는다. */
export function extractBioEmail(bio: string | null | undefined): string | null {
  if (!bio) return null;
  const match = bio.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return match ? match[0].toLowerCase() : null;
}

const GROUPBUY = /공구|공동구매|공구오픈|오픈예정|마감임박|#광고|협찬/;

export function countGroupbuyPosts(posts: RecentPost[]): number {
  return posts.filter(p => GROUPBUY.test(p.caption)).length;
}

/** 최근 게시물 평균 (좋아요+댓글)/팔로워. 좋아요를 숨긴 게시물은 빼고 계산한다. */
export function averageEngagement(followers: number | null, posts: RecentPost[]): number | null {
  if (!followers || followers <= 0) return null;
  const counted = posts.filter(p => p.likes !== null || p.comments !== null);
  if (!counted.length) return null;
  const total = counted.reduce((sum, p) => sum + (p.likes ?? 0) + (p.comments ?? 0), 0);
  return Math.round((total / counted.length / followers) * 100000) / 100000;
}

export function inFollowerRange(followers: number | null, min: number, max: number): boolean {
  return followers !== null && followers >= min && followers <= max;
}

/** Claude 를 쓸 수 없을 때의 대체 점수: 상품 단어가 최근 캡션·소개글에 얼마나 나오는지와 반응률. */
export function heuristicScore(keywords: string[], creator: Pick<CreatorRow, 'biography' | 'recentCaptions' | 'avgEngagement' | 'groupbuyPosts'>): { score: number; reason: string } {
  const text = [creator.biography ?? '', ...creator.recentCaptions].join(' ').toLowerCase();
  const hits = keywords.filter(k => k && text.includes(k.toLowerCase()));
  const topic = Math.min(60, hits.length * 20);
  const engagement = creator.avgEngagement ? Math.min(25, Math.round(creator.avgEngagement * 1000)) : 0;
  const groupbuy = creator.groupbuyPosts > 0 ? 15 : 0;
  const score = Math.min(100, topic + engagement + groupbuy);
  const parts = [hits.length ? `최근 글에 ${hits.slice(0, 3).join('·')} 언급` : '상품 관련 글은 안 보임'];
  if (creator.groupbuyPosts) parts.push(`최근 공구·협찬 글 ${creator.groupbuyPosts}개`);
  if (creator.avgEngagement) parts.push(`반응률 ${(creator.avgEngagement * 100).toFixed(1)}%`);
  return { score, reason: parts.join(', ') };
}

/** 상품명·카테고리에서 찾을 낱말. 2글자 이상, 숫자·단위 제외. */
export function productKeywords(name: string, category: string | null, brand: string | null): string[] {
  const words = `${name} ${category ?? ''} ${brand ?? ''}`
    .replace(/[\[\]()【】{}|/·,+]/g, ' ')
    .split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length >= 2 && !/^\d+([a-z]+|개|매|팩|세트|ml|g|kg|cm)?$/i.test(w));
  return [...new Set(words)].slice(0, 8);
}
