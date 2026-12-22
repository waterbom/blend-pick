// 제안 메일: 광고 표시·보낸 곳·수신거부를 붙인 최종 본문을 만들고, 직원이 그 본문을 확인했을 때만 보낸다.
// 정보통신망법 제50조: 영리 목적 광고성 메일은 제목 앞 "(광고)", 보낸 사람 이름·연락처, 수신거부 방법을 넣어야 한다.
// 보낸 결과가 불확실하면(시간 초과 등) 'review' 로 두고 자동으로 다시 보내지 않는다.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import type { Queryable } from '@/lib/agent/db';

export type SenderConfig = {
  senderName: string;
  businessInfo: string;
  publicOrigin: string;
  unsubscribeSecret: string;
  dailyLimit: number;
};

export type OutgoingMail = {
  to: string;
  subject: string;
  text: string;
  headers: Record<string, string>;
};

export type MailOutcome = { ok: true } | { ok: false; definite: boolean; code: string };
export type MailTransport = (mail: OutgoingMail) => Promise<MailOutcome>;

export const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/** 보내기에 필요한 설정이 모두 있을 때만 값을 돌려준다. 하나라도 빠지면 발송 버튼을 막는다. */
export function senderConfig(env: Record<string, string | undefined> = process.env, host?: string): SenderConfig | null {
  const businessInfo = env.AGENT_BUSINESS_INFO?.trim();
  const unsubscribeSecret = env.AGENT_UNSUBSCRIBE_SECRET?.trim();
  const origin = env.AGENT_PUBLIC_ORIGIN?.trim() || (host ? `https://${host}` : '');
  if (!businessInfo || !unsubscribeSecret || unsubscribeSecret.length < 32 || !origin || !env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) return null;
  const limit = Number(env.AGENT_DAILY_SEND_LIMIT || 30);
  return {
    senderName: env.AGENT_SENDER_NAME?.trim() || '블랜드픽 제휴팀',
    businessInfo,
    publicOrigin: origin.replace(/\/+$/, ''),
    unsubscribeSecret,
    dailyLimit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 500) : 30,
  };
}

function b64url(value: string) { return Buffer.from(value, 'utf8').toString('base64url'); }

export function unsubscribeToken(secret: string, site: string, email: string): string {
  return createHmac('sha256', secret).update(`${site}\n${email.toLowerCase()}`).digest('base64url').slice(0, 32);
}

export function verifyUnsubscribe(secret: string, site: string, encodedEmail: string, token: string): string | null {
  let email: string;
  try { email = Buffer.from(encodedEmail, 'base64url').toString('utf8').toLowerCase(); } catch { return null; }
  if (!EMAIL.test(email) || typeof token !== 'string') return null;
  const expected = Buffer.from(unsubscribeToken(secret, site, email));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given) ? email : null;
}

export function unsubscribeUrl(cfg: SenderConfig, site: string, email: string): string {
  const q = new URLSearchParams({ s: site, e: b64url(email.toLowerCase()), t: unsubscribeToken(cfg.unsubscribeSecret, site, email) });
  return `${cfg.publicOrigin}/api/agent/unsubscribe?${q}`;
}

export function adSubject(subject: string): string {
  const clean = subject.replace(/^\s*\(광고\)\s*/, '').trim();
  return `(광고) ${clean}`;
}

/** 직원이 확인 화면에서 보는 것과 실제로 나가는 것이 같은 함수에서 나온다. */
export function renderMail(cfg: SenderConfig, site: string, p: { to_email: string; subject: string; body: string }): OutgoingMail {
  const url = unsubscribeUrl(cfg, site, p.to_email);
  const footer = [
    '',
    '---',
    '이 메일은 공동구매 제휴 제안을 위해 인스타그램 프로필에 공개된 연락처로 보내드렸습니다.',
    `더 받지 않으시려면 여기를 눌러 주세요: ${url}`,
    `보낸 곳: ${cfg.businessInfo}`,
  ].join('\n');
  return {
    to: p.to_email.toLowerCase(),
    subject: adSubject(p.subject),
    text: `${p.body.trim()}\n${footer}`,
    headers: { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

export function mailHash(mail: OutgoingMail): string {
  return createHash('sha256').update(JSON.stringify([mail.to, mail.subject, mail.text])).digest('hex');
}

export type SendResult =
  | { ok: true; status: 'sent' }
  | { ok: false; status: number; error: string; outcome?: 'failed' | 'review' };

/** 서울 기준 오늘 0시. 하루 발송 한도 계산용. */
export function seoulDayStart(now: Date): Date {
  const kst = new Date(now.getTime() + 9 * 3600e3);
  return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 3600e3);
}

export async function sendProposal(
  deps: { pool: Queryable; transport: MailTransport; now?: () => Date },
  req: { site: string; id: string; approver: { id: string; name: string }; confirmHash: string; cfg: SenderConfig },
): Promise<SendResult> {
  const { pool } = deps;
  const { rows } = await pool.query('SELECT * FROM agent_proposals WHERE id=$1 AND site=$2', [req.id, req.site]);
  const p = rows[0];
  if (!p) return { ok: false, status: 404, error: '제안서를 찾을 수 없어요.' };
  if (p.status !== 'draft') return { ok: false, status: 409, error: '이미 보냈거나 처리 중인 제안서예요.' };
  if (!p.to_email || !EMAIL.test(p.to_email)) return { ok: false, status: 400, error: '받는 메일 주소를 먼저 넣어 주세요.' };

  const blocked = await pool.query(
    `SELECT 1 FROM agent_suppressions WHERE site=$1 AND value = ANY($2::text[]) LIMIT 1`,
    [req.site, [String(p.to_email).toLowerCase(), `@${p.username}`]]);
  if (blocked.rows.length) return { ok: false, status: 409, error: '연락 금지 목록에 있는 상대예요.' };

  const mail = renderMail(req.cfg, req.site, p as { to_email: string; subject: string; body: string });
  if (mailHash(mail) !== req.confirmHash) return { ok: false, status: 409, error: '확인한 뒤에 내용이 바뀌었어요. 다시 확인해 주세요.' };

  const dayStart = seoulDayStart(deps.now?.() ?? new Date());
  const claimed = await pool.query(
    `UPDATE agent_proposals SET status='sending',approved_by=$3,approved_by_name=$10,approved_hash=$4,approved_at=NOW(),updated_at=NOW()
      WHERE id=$1 AND site=$2 AND status='draft' AND subject=$5 AND body=$6 AND to_email=$7
        AND (SELECT COUNT(*) FROM agent_proposals WHERE site=$2 AND approved_at >= $8) < $9
      RETURNING id`,
    [req.id, req.site, req.approver.id, req.confirmHash, p.subject, p.body, p.to_email, dayStart, req.cfg.dailyLimit, req.approver.name]);
  if (!claimed.rows.length) {
    const sent = await pool.query('SELECT COUNT(*)::int n FROM agent_proposals WHERE site=$1 AND approved_at >= $2', [req.site, dayStart]);
    if (Number(sent.rows[0]?.n) >= req.cfg.dailyLimit) return { ok: false, status: 429, error: `오늘 보낼 수 있는 ${req.cfg.dailyLimit}통을 모두 보냈어요. 내일 다시 보내 주세요.` };
    return { ok: false, status: 409, error: '다른 곳에서 먼저 고쳤거나 보냈어요. 새로고침해 주세요.' };
  }

  let outcome: MailOutcome;
  try { outcome = await deps.transport(mail); }
  catch { outcome = { ok: false, definite: false, code: 'TRANSPORT_ERROR' }; }

  if (outcome.ok) {
    await pool.query(`UPDATE agent_proposals SET status='sent',sent_at=NOW(),last_error=NULL,updated_at=NOW() WHERE id=$1`, [req.id]);
    return { ok: true, status: 'sent' };
  }
  const status = outcome.definite ? 'failed' : 'review';
  await pool.query(`UPDATE agent_proposals SET status=$2,last_error=$3,updated_at=NOW() WHERE id=$1`, [req.id, status, outcome.code]);
  return {
    ok: false, status: 502, outcome: status,
    error: status === 'failed' ? '메일 서버가 거절했어요. 주소를 확인해 주세요.' : '보냈는지 확실하지 않아요. 보낸편지함을 확인한 뒤 처리해 주세요.',
  };
}
