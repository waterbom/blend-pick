import { NextResponse } from 'next/server';
import { withApiErrors, readJsonObject } from '@/lib/api-errors';
import shopPool from '@/lib/db-shop';
import { agentActor } from '@/lib/agent/server';
import { normalizeUsername } from '@/lib/agent/creators';
import { EMAIL } from '@/lib/agent/proposal';

// 후보 한 명에 대한 직원의 결정: 목록에서 빼기, 또는 소개글 메일을 보내는 주소로 쓰기(직원이 확인한 주소만 쓴다).
async function handlePOST(req: Request) {
  const ctx = await agentActor();
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await readJsonObject(req);
  const username = normalizeUsername(b.username);
  if (!username) return NextResponse.json({ error: '계정을 확인해 주세요.' }, { status: 400 });

  if (b.action === 'exclude') {
    // 다시 후보로 뜨지 않게 기록만 남기고, 모아 둔 소개글·캡션은 지운다.
    await shopPool.query(
      `INSERT INTO agent_creators(site,username,source,status) VALUES($1,$2,'manual','excluded')
       ON CONFLICT (site,username) DO UPDATE SET status='excluded',biography=NULL,recent_captions='[]'::jsonb,
         bio_email=NULL,contact_email=NULL,updated_at=NOW()`, [ctx.site, username]);
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'use-email') {
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!EMAIL.test(email)) return NextResponse.json({ error: '메일 주소를 확인해 주세요.' }, { status: 400 });
    const r = await shopPool.query(
      `UPDATE agent_creators SET contact_email=$3,contact_confirmed_by=$4,contact_confirmed_by_name=$5,contact_confirmed_at=NOW(),updated_at=NOW()
        WHERE site=$1 AND username=$2 AND status='candidate' RETURNING username`, [ctx.site, username, email, ctx.actor.id, ctx.actor.name]);
    return NextResponse.json({ ok: Boolean(r.rowCount) }, { status: r.rowCount ? 200 : 404 });
  }
  return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
}

export const POST = withApiErrors('POST /api/admin/agent/creators', handlePOST);
