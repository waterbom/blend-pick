import { withApiErrors } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import { verifyUnsubscribe } from '@/lib/agent/proposal';
import { consumeRateLimit } from '@/lib/request-rate-limit';

// 제안 메일의 수신거부 링크. 메일 앱의 원클릭 수신거부(POST)와 링크 클릭(GET → 확인 버튼)을 모두 받는다.
const SITES = new Set(['blendpick', 'sanjipick']);

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:15vh auto;padding:0 20px;color:#222;line-height:1.6}button{font:inherit;padding:10px 18px;border-radius:8px;border:1px solid #222;background:#222;color:#fff;cursor:pointer}</style></head><body><h1 style="font-size:20px">${title}</h1>${body}</body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

function parse(req: Request) {
  const q = new URL(req.url).searchParams;
  const site = q.get('s') ?? '';
  const secret = process.env.AGENT_UNSUBSCRIBE_SECRET ?? '';
  if (!SITES.has(site) || secret.length < 32) return null;
  const email = verifyUnsubscribe(secret, site, q.get('e') ?? '', q.get('t') ?? '');
  return email ? { site, email } : null;
}

async function handleGET(req: Request) {
  const target = parse(req);
  if (!target) return page('링크가 올바르지 않아요', '<p>메일에 있는 링크를 그대로 눌러 주세요.</p>', 400);
  return page('제휴 제안 메일 수신거부', `<p>${target.email.replace(/[<>&"]/g, '')} 로 더 이상 제안 메일을 보내지 않도록 할까요?</p>
<form method="post"><button type="submit">수신거부하기</button></form>`);
}

async function handlePOST(req: Request) {
  const rate = consumeRateLimit(req, 'agent-unsubscribe', 20, 60_000);
  if (!rate.allowed) return page('잠시 후 다시 눌러 주세요', '<p>요청이 너무 많아요.</p>', 429);
  const target = parse(req);
  if (!target) return page('링크가 올바르지 않아요', '<p>메일에 있는 링크를 그대로 눌러 주세요.</p>', 400);
  await shopPool.query(
    `INSERT INTO agent_suppressions(site,value,reason) VALUES($1,$2,'unsubscribe') ON CONFLICT (site,value) DO NOTHING`,
    [target.site, target.email]);
  return page('수신거부되었어요', '<p>앞으로 이 주소로 제휴 제안 메일을 보내지 않습니다.</p>');
}

export const GET = withApiErrors('GET /api/agent/unsubscribe', handleGET);
export const POST = withApiErrors('POST /api/agent/unsubscribe', handlePOST);
