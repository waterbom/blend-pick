import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import AgentWindow from '@/components/admin/agent/AgentWindow';
import { agentActor } from '@/lib/agent/server';
import s from '@/components/admin/agent/agent.module.css';

// 직원 전용 업무 보조 화면. 사이트 회원으로 로그인한 뒤, 관리자가 직원으로 등록한 사람만 쓴다.
// 주문·정산·고객 정보가 있는 관리자 화면에는 들어가지 않는다.
export const metadata: Metadata = { title: '업무 보조', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function StaffAgentPage() {
  const ctx = await agentActor();
  if (ctx?.actor.kind === 'admin') redirect('/admin/agent');
  if (ctx) return <div className="admin-commerce"><AgentWindow link={{ href: '/api/auth/logout', label: '로그아웃' }} /></div>;
  const jar = await cookies();
  if (!jar.get('shop_token')?.value) redirect('/login?redirect=%2Fagent');
  return <div className="admin-commerce">
    <section className={s.window} aria-label="업무 보조">
      <div className={s.head}><strong>업무 보조</strong><span className={s.spacer} />
        <a className={s.iconBtn} href="/api/auth/logout">다른 계정으로 로그인</a></div>
      <div className={s.body}>
        <p className={s.empty}>업무 보조를 쓸 수 있는 계정이 아니에요. 관리자에게 이 계정의 이메일을 직원으로 등록해 달라고 해 주세요.</p>
      </div>
    </section>
  </div>;
}
