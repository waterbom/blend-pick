import { cookies } from 'next/headers';
import { verifyAdminToken } from '@/lib/auth';
import { createStayServer } from '@/lib/limen-server';
import { StayError } from '@/lib/limen-core.cjs';
import { VIEUM, vieumCore, vieumMessages } from '@/lib/vieum.cjs';

// 븨움(VIEUM)의 예약 서버 — 확인·결제·알림 과정은 LIMEN 과 같고, 예약 원장과 쿠키·문자 문구만 다르다.
export const vieumServer = createStayServer({
  key: VIEUM.key, name: VIEUM.name, cookie: VIEUM.cookie, service: vieumCore.service, messages: vieumMessages,
});

// 공개 전에는 개발 환경이나 로그인한 관리자에게만 보인다
export async function vieumVisible() {
  if (VIEUM.published || process.env.NODE_ENV !== 'production') return true;
  const token = (await cookies()).get('admin_token')?.value;
  return !!token && !!(await verifyAdminToken(token));
}
export async function vieumGate() {
  if (!(await vieumVisible())) throw new StayError('페이지를 찾을 수 없습니다.', 404);
}
