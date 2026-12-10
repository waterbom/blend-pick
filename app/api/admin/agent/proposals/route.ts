import { NextResponse } from 'next/server';
import { withApiErrors, readJsonObject } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import { agentActor, agentLlm, agentSender, loadAgentProduct } from '@/lib/agent/server';
import { normalizeUsername } from '@/lib/agent/creators';
import { templateDraft, type ProposalInput } from '@/lib/agent/claude';
import { EMAIL } from '@/lib/agent/proposal';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function handleGET() {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { rows } = await shopPool.query(
    `SELECT p.id::text,p.username,p.to_email,p.subject,p.status,p.created_at,p.sent_at,p.last_error,p.created_by_name,p.approved_by_name,ps.name product_name
       FROM agent_proposals p LEFT JOIN products_shop ps ON ps.id=p.product_id
      WHERE p.site=$1 ORDER BY p.created_at DESC LIMIT 50`, [ctx.site]);
  return NextResponse.json(rows, { headers: { 'Cache-Control': 'no-store' } });
}

// 제안서 초안 만들기. 보내지는 않는다.
async function handlePOST(req: Request) {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await readJsonObject(req);
  const product = await loadAgentProduct(ctx.site, String(b.productId ?? ''));
  const username = normalizeUsername(b.username);
  if (!product || !username) return NextResponse.json({ error: '상품과 인스타 계정을 확인해 주세요.' }, { status: 400 });
  const rate = Number(b.commissionRate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 50) return NextResponse.json({ error: '수수료율은 0~50% 사이로 넣어 주세요.' }, { status: 400 });
  const startDate = DATE.test(String(b.startDate ?? '')) ? String(b.startDate) : null;
  const endDate = DATE.test(String(b.endDate ?? '')) ? String(b.endDate) : null;
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 300) : null;
  const typedEmail = typeof b.toEmail === 'string' && b.toEmail.trim() ? b.toEmail.trim().toLowerCase() : null;
  if (typedEmail && !EMAIL.test(typedEmail)) return NextResponse.json({ error: '메일 주소를 확인해 주세요.' }, { status: 400 });

  const creator = (await shopPool.query(
    `SELECT username,full_name,biography,recent_captions,contact_email,status FROM agent_creators WHERE site=$1 AND username=$2`,
    [ctx.site, username])).rows[0];
  if (creator?.status === 'excluded') return NextResponse.json({ error: '목록에서 뺀 계정이에요.' }, { status: 409 });
  const blocked = await shopPool.query(`SELECT 1 FROM agent_suppressions WHERE site=$1 AND value=$2`, [ctx.site, `@${username}`]);
  if (blocked.rows.length) return NextResponse.json({ error: '연락 금지 목록에 있는 계정이에요.' }, { status: 409 });

  const sender = await agentSender();
  const input: ProposalInput = {
    product,
    creator: { username, fullName: creator?.full_name ?? null, biography: creator?.biography ?? null, recentCaptions: creator?.recent_captions ?? [] },
    terms: { commissionRate: rate, startDate, endDate, note },
    senderName: sender?.senderName ?? process.env.AGENT_SENDER_NAME ?? '블랜드픽 제휴팀',
  };
  const llm = agentLlm();
  let draft = templateDraft(input);
  let notice: string | null = llm ? null : 'Claude 연결이 없어 기본 양식으로 채웠어요.';
  if (llm) {
    try { draft = await llm.draft(input); }
    catch { notice = 'Claude 초안 쓰기가 실패해서 기본 양식으로 채웠어요.'; }
  }
  const toEmail = typedEmail ?? creator?.contact_email ?? null;
  const { rows } = await shopPool.query(
    `INSERT INTO agent_proposals(site,product_id,username,to_email,subject,body,dm_text,terms,created_by,created_by_name)
     VALUES($1,$2::uuid,$3,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING id::text`,
    [ctx.site, product.id, username, toEmail, draft.subject, draft.body, draft.dm,
      JSON.stringify({ commissionRate: rate, startDate, endDate, note }), ctx.actor.id, ctx.actor.name]);
  return NextResponse.json({ id: rows[0].id, notice }, { status: 201 });
}

export const GET = withApiErrors('GET /api/admin/agent/proposals', handleGET);
export const POST = withApiErrors('POST /api/admin/agent/proposals', handlePOST);
