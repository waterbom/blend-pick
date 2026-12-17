// 업무 보조 직원: 사이트 회원 계정 중 관리자가 등록한 사람만 패널을 쓴다.
// 직원 명단은 Shop DB(agent_staff), 회원 정보는 OS DB(shop_users)에 있다.
import type { Queryable } from '@/lib/agent/db';

export type AgentActor = { kind: 'admin' | 'staff'; id: string; name: string };
export type StaffRow = { userId: string; email: string; name: string | null; addedAt: string };

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

/** 회원 토큰의 id 가 이 사이트의 직원이고, 회원 계정이 아직 살아 있으면 직원으로 본다. */
export async function staffActor(shop: Queryable, os: Queryable, site: string, userId: string): Promise<AgentActor | null> {
  if (!userId) return null;
  const { rows } = await shop.query('SELECT email,name FROM agent_staff WHERE site=$1 AND user_id=$2', [site, userId]);
  if (!rows[0]) return null;
  const member = await os.query('SELECT name,email FROM shop_users WHERE id::text=$1 AND is_active IS NOT FALSE', [userId]);
  if (!member.rows[0]) return null;
  const name = String(member.rows[0].name || rows[0].name || rows[0].email);
  return { kind: 'staff', id: `staff:${userId}`, name };
}

export async function listStaff(shop: Queryable, site: string): Promise<StaffRow[]> {
  const { rows } = await shop.query(
    'SELECT user_id,email,name,added_at FROM agent_staff WHERE site=$1 ORDER BY added_at', [site]);
  return rows.map(r => ({ userId: String(r.user_id), email: String(r.email), name: r.name ?? null, addedAt: new Date(r.added_at).toISOString() }));
}

export type AddStaffResult = { ok: true; staff: StaffRow } | { ok: false; status: number; error: string };

/** 가입·이메일 인증을 마친 회원만 직원으로 등록한다. 같은 사람을 다시 넣으면 이름만 새로 고친다. */
export async function addStaff(shop: Queryable, os: Queryable, site: string, rawEmail: unknown, addedBy: AgentActor): Promise<AddStaffResult> {
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!EMAIL.test(email)) return { ok: false, status: 400, error: '이메일 주소를 확인해 주세요.' };
  const { rows } = await os.query(
    'SELECT id::text id,name,email,is_active,is_verified FROM shop_users WHERE lower(email)=$1 LIMIT 2', [email]);
  if (rows.length !== 1) return { ok: false, status: 404, error: '이 이메일로 가입한 회원이 없어요. 먼저 사이트에 회원가입해 달라고 해 주세요.' };
  const member = rows[0];
  if (member.is_active === false) return { ok: false, status: 409, error: '이용이 제한된 회원 계정이에요.' };
  if (member.is_verified === false) return { ok: false, status: 409, error: '아직 이메일 인증을 마치지 않은 계정이에요.' };
  const saved = await shop.query(
    `INSERT INTO agent_staff(site,user_id,email,name,added_by) VALUES($1,$2,$3,$4,$5)
     ON CONFLICT (site,user_id) DO UPDATE SET email=EXCLUDED.email, name=EXCLUDED.name
     RETURNING user_id,email,name,added_at`, [site, member.id, email, member.name ?? null, addedBy.id]);
  const r = saved.rows[0];
  return { ok: true, staff: { userId: String(r.user_id), email: String(r.email), name: r.name ?? null, addedAt: new Date(r.added_at).toISOString() } };
}

export async function removeStaff(shop: Queryable, site: string, userId: unknown): Promise<boolean> {
  if (typeof userId !== 'string' || !userId) return false;
  const { rowCount } = await shop.query('DELETE FROM agent_staff WHERE site=$1 AND user_id=$2', [site, userId]);
  return Boolean(rowCount);
}
