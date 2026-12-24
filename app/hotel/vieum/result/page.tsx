import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentSite } from "@/lib/site-server";
import { vieumVisible } from "@/lib/vieum-server";
import StayResult from "@/components/limen/Result";
import { VIEUM_SITE } from "@/components/vieum/content";
import "@/components/limen/fonts/pretendard.css";
import "@/components/limen/limen.css";
import "@/components/vieum/vieum.css";

// 븨움(VIEUM)의 카드 결제 결과 화면 (검색 노출 안 함)
export const metadata: Metadata = { title: "예약 확인", robots: { index: false, follow: false } };

export default async function VieumResultPage() {
  if ((await currentSite()).key !== "blendpick" || !(await vieumVisible())) notFound();
  return <div className="lm vm">
    <StayResult site={VIEUM_SITE} />
  </div>;
}
