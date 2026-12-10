import { NextResponse } from 'next/server';
import { withApiErrors } from '@/lib/api-errors';
import { agentActor, listAgentProducts } from '@/lib/agent/server';

async function handleGET() {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const products = await listAgentProducts(ctx.site);
  return NextResponse.json(products.map(p => ({ id: p.id, name: p.name, brand: p.brand, category: p.category, defaultCommission: p.defaultCommission, mainImage: p.mainImage })),
    { headers: { 'Cache-Control': 'no-store' } });
}

export const GET = withApiErrors('GET /api/admin/agent/products', handleGET);
