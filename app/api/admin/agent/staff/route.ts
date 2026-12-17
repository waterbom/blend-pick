import { NextResponse } from 'next/server';
import { withApiErrors, readJsonObject } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import osPool from '@/lib/db';
import { agentActor } from '@/lib/agent/server';
import { addStaff, listStaff, removeStaff } from '@/lib/agent/staff';

// 업무 보조 직원 명단. 관리자만 보고 고친다.
async function adminOnly() {
  const ctx = await agentActor();
  if (!ctx) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (ctx.actor.kind !== 'admin') return { error: NextResponse.json({ error: '관리자만 직원을 등록할 수 있어요.' }, { status: 403 }) };
  return { ctx };
}

async function handleGET() {
  const { ctx, error } = await adminOnly();
  if (!ctx) return error;
  return NextResponse.json(await listStaff(shopPool, ctx.site), { headers: { 'Cache-Control': 'no-store' } });
}

async function handlePOST(req: Request) {
  const { ctx, error } = await adminOnly();
  if (!ctx) return error;
  const b = await readJsonObject(req);
  const r = await addStaff(shopPool, osPool, ctx.site, b.email, ctx.actor);
  return r.ok ? NextResponse.json(r.staff, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status });
}

async function handleDELETE(req: Request) {
  const { ctx, error } = await adminOnly();
  if (!ctx) return error;
  const b = await readJsonObject(req);
  if (b.confirmed !== true) return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
  const removed = await removeStaff(shopPool, ctx.site, b.userId);
  return NextResponse.json({ ok: removed }, { status: removed ? 200 : 404 });
}

export const GET = withApiErrors('GET /api/admin/agent/staff', handleGET);
export const POST = withApiErrors('POST /api/admin/agent/staff', handlePOST);
export const DELETE = withApiErrors('DELETE /api/admin/agent/staff', handleDELETE);
