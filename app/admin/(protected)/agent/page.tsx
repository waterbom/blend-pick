import type { Metadata } from 'next';
import AgentWindow from '@/components/admin/agent/AgentWindow';

// '새 창으로' 띄운 작은 창. 관리자 화면 위를 덮어 패널만 보인다. (로그인 확인은 관리자 레이아웃이 한다)
export const metadata: Metadata = { title: '업무 보조 · 블랜드픽 관리자', robots: { index: false, follow: false } };

export default function AgentWindowPage() {
  return <AgentWindow link={{ href: '/admin', label: '관리자 열기', newTab: true }} />;
}
