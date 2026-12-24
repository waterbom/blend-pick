import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentSite } from "@/lib/site-server";
import { VIEUM } from "@/lib/vieum.cjs";
import { loadVieum, staySelection, vieumRobots } from "@/lib/vieum-page";
import { vieumVisible } from "@/lib/vieum-server";
import { Guide, Rooms } from "@/components/limen/Sections";
import { BookingSection, MobileBar, StayProvider } from "@/components/limen/Booking";
import Tour from "@/components/limen/Tour";
import Motion from "@/components/limen/Motion";
import { BRAND, CLIPS, GUIDE, ROOMS, ROOM_KEYS, SPACES_BY_ROOM, VIEUM_SITE } from "@/components/vieum/content";
import { Closing, DraftNotice, Header, Hero, Intro, Items, Location, Outdoor, Passage, Snapshot } from "@/components/vieum/Sections";
import { QuickDates, SaleStrip } from "@/components/vieum/Dates";
import Clips from "@/components/vieum/Clips";
import "@/components/limen/fonts/pretendard.css";
import "@/components/limen/limen.css";
import "@/components/vieum/vieum.css";

// 븨움(VIEUM) — LIMEN 과 같은 컨셉의 단독 예약 페이지 (공개 순서: docs/vieum.md).
// 공개 전(VIEUM.published = false)에는 로그인한 관리자에게만 보이고, 검색에 나오지 않는다.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${VIEUM.name} ${VIEUM.nameEn}`, description: `${BRAND.subtitle}. 달력에서 날짜를 고르고 바로 예약하세요.`,
  openGraph: { title: `${VIEUM.name} ${VIEUM.nameEn}`, description: BRAND.subtitle, images: [`${VIEUM.path}/pool-day.webp`] }, ...vieumRobots,
};

export default async function VieumPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await currentSite()).key !== "blendpick" || !(await vieumVisible())) notFound();
  const [{ config, pay }, query] = await Promise.all([loadVieum(), searchParams]);
  return <div className="lm vm">
    <Intro />
    {!VIEUM.published && <DraftNotice />}
    <StayProvider site={VIEUM_SITE} initialStay={staySelection(query)} initialConfig={config} initialPay={pay} clientKey={process.env.TOSS_CLIENT_KEY || ""}>
      <Header />
      <main>
        <Hero />
        <SaleStrip draft={!VIEUM.published} />
        <Snapshot />
        <Outdoor />
        <Passage />
        <Rooms config={config} rooms={ROOMS} roomKeys={ROOM_KEYS} />
        <Tour title={<>집 안을 천천히<br />둘러보기</>} rooms={ROOMS} roomKeys={ROOM_KEYS} spacesByRoom={SPACES_BY_ROOM} />
        <Clips clips={CLIPS} />
        <Items />
        <Location config={config} />
        <BookingSection before={<QuickDates />} />
        <Guide config={config} pay={pay} stay={{ ...GUIDE, name: VIEUM.name, rooms: ROOMS, roomKeys: ROOM_KEYS }} />
        <Closing />
      </main>
      <MobileBar />
    </StayProvider>
    <Motion />
  </div>;
}
