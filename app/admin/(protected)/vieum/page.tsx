import { notFound } from "next/navigation";
import { currentAdminSite } from "@/lib/admin-site";
import { VIEUM } from "@/lib/vieum.cjs";
import StayAdmin from "@/components/limen/Admin";

// 븨움(VIEUM) 예약 관리 — 화면은 LIMEN 과 함께 쓴다. 메뉴에는 공개할 때 넣는다 (docs/vieum.md).
export const metadata = { title: `${VIEUM.name} 예약 관리` };
export default async function Page() {
  if ((await currentAdminSite()).key !== "blendpick") notFound();
  const rooms = Object.entries(VIEUM.roomNames).map(([key, name]) => ({ key, name }));
  return <StayAdmin stay={{ name: `${VIEUM.name} ${VIEUM.nameEn}`, intro: `${VIEUM.name}의 예약·결제, 요금, 판매 기간, 날짜, 안내 문구를 관리합니다. LIMEN·단궁·유탑 예약과 따로 집계됩니다.`, path: VIEUM.path, api: `/api${VIEUM.adminPath}`, rooms, defaultRoom: rooms[0].key }} />;
}
