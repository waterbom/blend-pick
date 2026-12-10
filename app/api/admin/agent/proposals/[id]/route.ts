import { NextResponse } from 'next/server';
import { withApiErrors, readJsonObject } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import { agentActor, agentSender } from '@/lib/agent/server';
import { EMAIL, mailHash, renderMail } from '@/lib/agent/proposal';

type Ctx = { params: Promise<{ id: string }> };
const ID = /^\d{1,18}$/;

// 제안서 한 건과, 보낼 수 있으면 실제로 나갈 최종 메일(광고 표시·수신거부 포함)과 그 확인값.
async function handleGET(_: Request, { params }: Ctx) {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  if (!ID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { rows } = await shopPool.query(
    `SELECT p.id::text,p.product_id::text,p.username,p.to_email,p.subject,p.body,p.dm_text,p.terms,p.status,p.last_error,p.sent_at,p.created_by_name,p.approved_by_name,ps.name product_name
       FROM agent_proposals p LEFT JOIN products_shop ps ON ps.id=p.product_id WHERE p.id=$1 AND p.site=$2`, [id, ctx.site]);
  const p = rows[0];
  if (!p) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const sender = await agentSender();
  let preview = null;
  if (sender && p.to_email && EMAIL.test(p.to_email)) {
    const mail = renderMail(sender, ctx.site, p);
    preview = { to: mail.to, subject: mail.subject, text: mail.text, hash: mailHash(mail) };
  }
  return NextResponse.json({ ...p, preview, canSend: Boolean(sender) }, { headers: { 'Cache-Control': 'no-store' } });
}

async function handlePATCH(req: Request, { params }: Ctx) {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  if (!ID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const b = await readJsonObject(req);

  if (b.action === 'edit') {
    const subject = typeof b.subject === 'string' ? b.subject.trim().slice(0, 120) : '';
    const body = typeof b.body === 'string' ? b.body.trim().slice(0, 6000) : '';
    const dm = typeof b.dm === 'string' ? b.dm.trim().slice(0, 1000) : '';
    const to = typeof b.toEmail === 'string' && b.toEmail.trim() ? b.toEmail.trim().toLowerCase() : null;
    if (!subject || !body) return NextResponse.json({ error: '제목과 본문을 채워 주세요.' }, { status: 400 });
    if (to && !EMAIL.test(to)) return NextResponse.json({ error: '메일 주소를 확인해 주세요.' }, { status: 400 });
    const r = await shopPool.query(
      `UPDATE agent_proposals SET subject=$3,body=$4,dm_text=$5,to_email=$6,updated_at=NOW()
        WHERE id=$1 AND site=$2 AND status='draft' RETURNING id`, [id, ctx.site, subject, body, dm, to]);
    return NextResponse.json({ ok: Boolean(r.rowCount) }, { status: r.rowCount ? 200 : 409 });
  }

  // 상태 바꾸기: DM 으로 직접 보냄 / 결과 불명확 건을 보낸편지함과 대조한 뒤 정리
  const moves: Record<string, [string[], string]> = {
    'dm-sent': [['draft'], 'dm_copied'],
    'mark-sent': [['review'], 'sent'],
    'back-to-draft': [['review', 'failed'], 'draft'],
  };
  const move = typeof b.action === 'string' ? moves[b.action] : undefined;
  if (!move || b.confirmed !== true) return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
  const r = await shopPool.query(
    `UPDATE agent_proposals SET status=$4,
        sent_at=CASE WHEN $4 IN ('sent','dm_copied') THEN COALESCE(sent_at,NOW()) ELSE NULL END,
        approved_at=CASE WHEN $4='draft' THEN NULL ELSE approved_at END,
        approved_hash=CASE WHEN $4='draft' THEN NULL ELSE approved_hash END,
        approved_by=CASE WHEN $4='draft' THEN NULL WHEN $4='dm_copied' THEN $5 ELSE approved_by END,
        approved_by_name=CASE WHEN $4='draft' THEN NULL WHEN $4='dm_copied' THEN $6 ELSE approved_by_name END,
        last_error=CASE WHEN $4='draft' THEN NULL ELSE last_error END,updated_at=NOW()
      WHERE id=$1 AND site=$2 AND status = ANY($3::text[]) RETURNING id`, [id, ctx.site, move[0], move[1], ctx.actor.id, ctx.actor.name]);
  return NextResponse.json({ ok: Boolean(r.rowCount) }, { status: r.rowCount ? 200 : 409 });
}

export const GET = withApiErrors('GET /api/admin/agent/proposals/[id]', handleGET);
export const PATCH = withApiErrors('PATCH /api/admin/agent/proposals/[id]', handlePATCH);
