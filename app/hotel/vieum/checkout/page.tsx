import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentSite } from "@/lib/site-server";
import { VIEUM } from "@/lib/vieum.cjs";
import { standardRefundTerms } from "@/lib/limen-policy.cjs";
import { loadVieum, staySelection } from "@/lib/vieum-page";
import { vieumVisible } from "@/lib/vieum-server";
import { StayProvider } from "@/components/limen/Booking";
import Checkout from "@/components/vieum/Checkout";
import { OUTDOOR, VIEUM_SITE } from "@/components/vieum/content";
import "@/components/limen/fonts/pretendard.css";
import "@/components/limen/limen.css";
import "@/components/vieum/vieum.css";

// 븨움(VIEUM)의 예약·결제 페이지 — ?in=입실일&out=퇴실일&guests=인원 (검색 노출 안 함)
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `${VIEUM.name} 예약·결제`, robots: { index: false, follow: false } };

export default async function VieumCheckoutPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await currentSite()).key !== "blendpick" || !(await vieumVisible())) notFound();
  const [{ config, pay }, query] = await Promise.all([loadVieum(), searchParams]);
  const { photo, alt } = OUTDOOR.items[0];
  return <div className="lm vm">
    <StayProvider site={VIEUM_SITE} initialStay={staySelection(query)} initialConfig={config} initialPay={pay} clientKey={process.env.TOSS_CLIENT_KEY || ""}>
      <Checkout brand={VIEUM.nameEn} photo={photo} photoAlt={alt} standardTerms={standardRefundTerms(VIEUM.name)} />
    </StayProvider>
  </div>;
}
