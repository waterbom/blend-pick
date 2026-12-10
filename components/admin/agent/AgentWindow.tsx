'use client';
import AgentWorkspace from './AgentWorkspace';
import s from './agent.module.css';

// 화면 전체를 덮는 업무 보조 창. 관리자의 '새 창으로'와 직원 전용 주소(/agent)가 같이 쓴다.
export default function AgentWindow({ link }: { link?: { href: string; label: string; newTab?: boolean } }) {
  return <section className={s.window} aria-label="업무 보조">
    <div className={s.head}>
      <strong>업무 보조</strong>
      <span className={s.spacer} />
      {link && <a className={s.iconBtn} href={link.href} {...(link.newTab ? { target: '_blank', rel: 'noopener' } : {})}>{link.label}</a>}
    </div>
    <AgentWorkspace />
  </section>;
}
