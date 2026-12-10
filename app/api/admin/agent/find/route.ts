import { NextResponse } from 'next/server';
import { withApiErrors, readJsonObject } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import { agentActor, agentInstagram, agentLlm, influencerSeeds, loadAgentProduct } from '@/lib/agent/server';
import { findCreators } from '@/lib/agent/finder';
import { parseUsernameList, productKeywords } from '@/lib/agent/creators';
import { consumeRateLimit, rateLimitResponse } from '@/lib/request-rate-limit';

function count(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n), 100_000_000) : fallback;
}

async function handlePOST(req: Request) {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const rate = consumeRateLimit(req, 'agent-find', 6, 60_000, ctx.actor.id);
  if (!rate.allowed) return rateLimitResponse(rate.retryAfter);
  const b = await readJsonObject(req);
  const product = await loadAgentProduct(ctx.site, String(b.productId ?? ''));
  if (!product) return NextResponse.json({ error: '상품을 골라 주세요.' }, { status: 400 });
  const minFollowers = count(b.minFollowers, 10_000);
  const maxFollowers = count(b.maxFollowers, 300_000);
  if (minFollowers > maxFollowers) return NextResponse.json({ error: '팔로워 범위를 확인해 주세요.' }, { status: 400 });

  const result = await findCreators(
    { pool: shopPool, instagram: agentInstagram(), llm: agentLlm(), seeds: influencerSeeds },
    {
      site: ctx.site, productId: product.id, product,
      keywords: productKeywords(product.name, product.category, product.brand),
      manual: parseUsernameList(b.usernames), minFollowers, maxFollowers, useWeb: b.useWeb === true,
    },
  );
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}

export const POST = withApiErrors('POST /api/admin/agent/find', handlePOST);
