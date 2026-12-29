import type { Metadata } from "next";
import { cookies } from "next/headers";
import Header from "@/components/Header";
import DeliveryPhoneVerify from "@/components/DeliveryPhoneVerify";
import { verifyToken } from "@/lib/auth";
import { carrierName, trackingUrl } from "@/lib/carriers";
import shopPool from "@/lib/db-shop";
import { verifiedPhoneOf } from "@/lib/phone-verify";
import { shipLabel } from "@/lib/ship-dates";
import { currentSite } from "@/lib/site-server";

export async function generateMetadata(): Promise<Metadata> {
  const site = await currentSite();
  return { title: `주문·배송 조회 | ${site.name}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

type Delivery = {
  order_number: string;
  status: string;
  tracking_company: string | null;
  tracking_number: string | null;
  shipped: string | null;
  delivered: string | null;
  items: { name: string; option: string | null; qty: number; ship_date: string | null }[] | null;
};

const labels: Record<string, string> = {
  paid: "결제 완료", confirmed: "주문 확인", preparing: "배송 준비 중", shipped: "배송 중",
  delivered: "배송 완료", cancelled: "취소 완료", cancel_requested: "취소 요청 중",
  exchange_requested: "교환 신청", exchange_completed: "교환 완료",
  return_requested: "반품 신청", return_completed: "반품 완료",
};

function DeliveryDetails({ order }: { order: Delivery }) {
  const beforeShipping = ["paid", "confirmed", "preparing"].includes(order.status);
  const invoice = ["shipped", "delivered"].includes(order.status) && order.tracking_number?.trim();
  const company = order.tracking_company?.trim();
  return (
    <section className="ds-card">
      <p className="text-xs text-neutral-600 break-all">주문번호 {order.order_number}</p>
      <h2 className="text-2xl font-bold my-3" style={{ color: "var(--accent)" }}>{labels[order.status] ?? "주문 내역 확인"}</h2>
      {beforeShipping && <p className="text-sm leading-6">운송장이 등록되면 이 링크에서 배송 경로를 확인할 수 있어요.</p>}
      {order.shipped && <p className="text-sm">발송일 {order.shipped}</p>}
      {order.delivered && <p className="text-sm">배송 완료일 {order.delivered}</p>}
      {invoice && (
        <div className="mt-4">
          <p className="text-sm break-all">{carrierName(company)} · 운송장번호 {invoice}</p>
          <a className="ds-btn ds-btn-primary mt-3 rounded-xl" target="_blank" rel="noopener noreferrer"
            href={trackingUrl(company, invoice)}>{carrierName(company)} 배송 조회</a>
        </div>
      )}
      {(order.items ?? []).map((item, i) => (
        <div key={i} className="mt-5 pt-4 border-t border-black/10 text-sm break-words">
          <p className="font-semibold">{item.name}{item.option && ` / ${item.option}`} × {item.qty}</p>
          {beforeShipping && item.ship_date && <p className="mt-1">{shipLabel(item.ship_date)} 예정</p>}
        </div>
      ))}
    </section>
  );
}

export default async function DeliveryPage({ searchParams }: {
  searchParams: Promise<{ order?: string | string[] }>;
}) {
  const site = await currentSite();
  const { order: number } = await searchParams;
  const valid = typeof number === "string" && /^(BP|SJ)-\d{8}-[A-F0-9]{12}$/.test(number)
    && number.startsWith(site.key === "sanjipick" ? "SJ-" : "BP-");
  const jar = await cookies();
  const token = jar.get("shop_token")?.value;
  const member = token ? await verifyToken(token) : null;
  const phone = await verifiedPhoneOf(jar.get("phone_verified")?.value);

  // The reference in the SMS only selects an order. Access requires ownership on this site.
  let order: Delivery | undefined;
  if (valid && (member || phone)) {
    const result = await shopPool.query<Delivery>(
      `SELECT o.order_number, o.status, o.tracking_company, o.tracking_number,
              to_char(o.shipped_at AT TIME ZONE 'Asia/Seoul', 'YYYY.MM.DD') AS shipped,
              to_char(o.delivered_at AT TIME ZONE 'Asia/Seoul', 'YYYY.MM.DD') AS delivered,
              (SELECT json_agg(json_build_object('name', i.product_name, 'option', i.option_label,
                       'qty', i.quantity, 'ship_date', to_jsonb(i)->>'ship_date') ORDER BY (i.product_id IS NULL), i.id)
               FROM order_items i WHERE i.order_id=o.id) AS items
         FROM orders o
        WHERE o.site=$1 AND o.order_number=$2 AND o.order_type IN ('shop','campaign')
          AND (o.user_id=$3 OR regexp_replace(o.buyer_phone,'[^0-9]','','g')=$4)
        LIMIT 1`,
      [site.key, number, member?.id ?? null, phone || null]
    );
    order = result.rows[0];
  }

  return (
    <main className="min-h-screen" style={{ background: "var(--background)" }}>
      <Header />
      <div className="commerce-lookup mx-auto" style={{ maxWidth: 560 }}>
        <p className="ds-caption mb-2">{site.nameEn}</p>
        <h1 className="font-semibold mb-6">주문·배송 조회</h1>
        {!valid ? <p>문자에 있는 링크를 다시 열거나 전체 주문 내역에서 확인해 주세요.</p>
          : order ? <DeliveryDetails order={order} /> : <DeliveryPhoneVerify mismatch={!!phone} />}
        <a href="/orders/lookup" className="block text-center underline text-sm mt-6 py-2">전체 주문 내역 조회</a>
      </div>
    </main>
  );
}
