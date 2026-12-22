'use client';
// 관리자 어느 화면에서나 오른쪽 아래 버튼으로 여는 업무 보조 패널. 페이지를 옮겨도 열린 채로 남는다.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import AgentWorkspace from './AgentWorkspace';
import s from './agent.module.css';

export function openAgentWindow() {
  window.open('/admin/agent', 'blendpick-agent', 'popup,width=440,height=860');
}

export default function AgentPanel() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.agentOpen = '1'; else delete root.dataset.agentOpen;
    return () => { delete root.dataset.agentOpen; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (pathname === '/admin/agent') return null;
  if (!open) return <button type="button" className={s.launcher} onClick={() => setOpen(true)} aria-label="업무 보조 패널 열기">
    <span className={s.launcherDot} aria-hidden /> 업무 보조
  </button>;

  return <aside className={s.drawer} aria-label="업무 보조 패널">
    <div className={s.head}>
      <strong>업무 보조</strong>
      <span className={s.spacer} />
      <button type="button" className={s.iconBtn} onClick={() => { openAgentWindow(); setOpen(false); }}>새 창으로</button>
      <button type="button" className={s.iconBtn} onClick={() => setOpen(false)} aria-label="패널 닫기">닫기</button>
    </div>
    <AgentWorkspace />
  </aside>;
}
