import { NextResponse } from 'next/server';
import { withApiErrors, readJsonObject } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import { agentAdmin, agentSender, gmailTransport } from '@/lib/agent/server';
import { sendProposal } from '@/lib/agent/proposal';

// 직원이 최종 메일을 확인하고 '이대로 보내기'를 눌렀을 때만. 확인값이 지금 본문과 다르면 보내지 않는다.
async function handlePOST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await agentAdmin();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  const b = await readJsonObject(req);
  if (!/^\d{1,18}$/.test(id) || b.confirmed !== true || typeof b.confirmHash !== 'string' || !/^[a-f0-9]{64}$/.test(b.confirmHash)) {
    return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
  }
  const cfg = await agentSender();
  if (!cfg) return NextResponse.json({ error: '메일 발송 설정이 아직 없어요. 관리자에게 설정을 요청해 주세요.' }, { status: 503 });
  const result = await sendProposal(
    { pool: shopPool, transport: gmailTransport(cfg.senderName) },
    { site: ctx.site, id, adminId: ctx.admin.id, confirmHash: b.confirmHash, cfg });
  if (result.ok) return NextResponse.json({ ok: true, status: result.status });
  return NextResponse.json({ ok: false, error: result.error, outcome: result.outcome ?? null }, { status: result.status });
}

export const POST = withApiErrors('POST /api/admin/agent/proposals/[id]/send', handlePOST);
