'use client';
import AgentWorkspace from './AgentWorkspace';
import s from './agent.module.css';

export default function AgentWindow() {
  return <section className={s.window} aria-label="업무 보조">
    <div className={s.head}>
      <strong>업무 보조</strong>
      <span className={s.spacer} />
      <a className={s.iconBtn} href="/admin" target="_blank" rel="noopener">관리자 열기</a>
    </div>
    <AgentWorkspace />
  </section>;
}
