import { NextResponse } from 'next/server';
import { withApiErrors } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import { agentActor, agentSender } from '@/lib/agent/server';
import { instagramConfigured } from '@/lib/agent/instagram';
import { claudeConfigured } from '@/lib/agent/claude';
import { seoulDayStart } from '@/lib/agent/proposal';

// 패널 위쪽 연결 상태 표시용. 키 값은 돌려주지 않는다.
async function handleGET() {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sender = await agentSender();
  const sent = await shopPool.query('SELECT COUNT(*)::int n FROM agent_proposals WHERE site=$1 AND approved_at >= $2', [ctx.site, seoulDayStart(new Date())]);
  return NextResponse.json({
    site: ctx.site,
    actor: { kind: ctx.actor.kind, name: ctx.actor.name },
    instagram: instagramConfigured(),
    claude: claudeConfigured(),
    mail: Boolean(sender),
    dailyLimit: sender?.dailyLimit ?? null,
    sentToday: Number(sent.rows[0]?.n ?? 0),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export const GET = withApiErrors('GET /api/admin/agent/status', handleGET);
