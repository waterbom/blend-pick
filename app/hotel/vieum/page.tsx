import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentSite } from "@/lib/site-server";
import { VIEUM } from "@/lib/vieum.cjs";
import { loadVieum, staySelection, vieumRobots } from "@/lib/vieum-page";
import { vieumVisible } from "@/lib/vieum-server";
import { StayProvider } from "@/components/limen/Booking";
import { Dock, Reserve } from "@/components/vieum/Booking";
import { BRAND, VIEUM_SITE } from "@/components/vieum/content";
import Scenes from "@/components/vieum/Scenes";
import { DraftNotice, Ending, Guide, Hero, House, Items, Night, Opening, Yard } from "@/components/vieum/Sections";
import "@/components/limen/fonts/pretendard.css";
import "@/components/vieum/vieum.css";

// 븨움(VIEUM) — 단독 숙소 예약 페이지. 하루가 낮에서 밤으로 지나가는 순서로 이어진다 (공개 순서: docs/vieum.md).
// 공개 전(VIEUM.published = false)에는 로그인한 관리자에게만 보이고, 검색에 나오지 않는다.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${VIEUM.name} ${VIEUM.nameEn}`, description: `${BRAND.summary}. 달력에서 날짜를 고르고 바로 예약하세요.`,
  openGraph: { title: `${VIEUM.name} ${VIEUM.nameEn}`, description: BRAND.summary, images: [`${VIEUM.path}/pool-day.webp`] }, ...vieumRobots,
};

export default async function VieumPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await currentSite()).key !== "blendpick" || !(await vieumVisible())) notFound();
  const [{ config, pay }, query] = await Promise.all([loadVieum(), searchParams]);
  const draft = !VIEUM.published;
  return <div className="vu">
    {draft && <DraftNotice />}
    <StayProvider site={VIEUM_SITE} initialStay={staySelection(query)} initialConfig={config} initialPay={pay} clientKey={process.env.TOSS_CLIENT_KEY || ""}>
      <Hero />
      <main>
        <Opening />
        <House />
        <Yard />
        <Night />
        <Items />
        <Reserve draft={draft} />
        <Guide config={config} pay={pay} />
        <Ending />
      </main>
      <Dock />
    </StayProvider>
    <Scenes />
  </div>;
}
