"use client";

import { shipLabel } from "@/lib/ship-dates";
import { useState } from "react";
import { useSiteKey } from "@/components/SiteContext";
import PhoneVerifyField from "@/components/PhoneVerifyField";
import { carrierName, trackingUrl } from "@/lib/carriers";

interface LookupOrder {
  id: string;
  order_number: string;
  order_type: "shop" | "campaign" | "hotel";
  status: string;
  has_returnable_items?: boolean;
  dispatch_review?: boolean;
  total_amount: number;
  tracking_company: string | null;
  tracking_number: string | null;
  recipient_name: string | null;
  addr_address: string | null;
  addr_detail: string | null;
  shipped_kst: string | null;
  delivered_kst: string | null;
  paid_date: string | null;
  check_in: string | null;
  check_out: string | null;
  items: { ship_date?:string|null; name: string; option: string | null; qty: number }[] | null;
}

const STATUS_LABEL: Record<string, string> = {
  paid: "결제완료", confirmed: "주문확인", preparing: "배송준비", shipped: "배송중",
  delivered: "배송완료", cancelled: "취소됨", cancel_requested: "취소요청중",
  checked_in: "체크인완료", no_show: "노쇼", awaiting: "예약대기",
  exchange_requested: "교환신청", exchange_completed: "교환완료",
  return_requested: "반품신청", return_completed: "반품완료",
};
const hotelStatus: Record<string, string> = { paid: "예약확정", checked_in: "체크인완료", cancelled: "취소됨", no_show: "노쇼", awaiting: "예약대기" };

export default function OrderLookupClient() {
  const isSanji = useSiteKey() === "sanjipick";
  const [phone, setPhone] = useState("");
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState<LookupOrder[] | null>(null);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState<string | null>(null); // 취소 처리 중인 주문 id

  async function load(p: string) {
    setLoading(true); setError("");
    try {
      const res = await fetch("/api/orders/lookup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: p }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) { setError(d.error || "조회에 실패했어요."); return; }
      setOrders(d.orders);
    } finally { setLoading(false); }
  }

  function needsCancelReview(o: LookupOrder) {
    return o.status === "shipped" || !!(o.dispatch_review || o.shipped_kst || o.delivered_kst || o.tracking_number?.trim());
  }

  // 외부 전달 전에는 즉시 취소, 전달·발송 후에는 확인 요청.
  async function handleCancel(o: LookupOrder) {
    const instant = !needsCancelReview(o);
    const msg = instant
      ? "주문을 취소할까요?\n토스에서 결제 취소가 확인되면 바로 주문이 취소됩니다."
      : "취소 요청을 보낼까요?\n\n출고 준비가 진행 중입니다. 출고 중지 또는 회수 여부를 확인한 뒤 환불됩니다.";
    if (!confirm(msg)) return;
    setCancelling(o.id);
    try {
      const res = await fetch(`/api/orders/${o.id}/cancel`, { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { alert(d.error || "취소 처리에 실패했어요. 잠시 후 다시 시도해주세요."); return; }
      alert(d.message || "처리되었습니다.");
      await load(phone); // 목록 새로고침 (인증 쿠키 30분 유효)
    } catch {
      alert("네트워크 문제로 요청이 전달되지 않았어요. 연결 상태를 확인하고 다시 시도해주세요.");
    } finally {
      setCancelling(null);
    }
  }

  return (
    <div className="commerce-lookup max-w-2xl mx-auto px-4 sm:px-6 py-10">
      <div className="ds-caption mb-2">ORDER LOOKUP</div>
      <h1 className="ds-serif text-2xl font-semibold m-0 mb-6" style={{ color: "#1C2418" }}>주문 조회</h1>

      {!orders && (
        <div className="ds-card p-6">
          <p className="text-[13px] mb-4" style={{ color: "#6B7263" }}>
            {isSanji ? "주문할 때 입력한 휴대폰 번호로 인증하면 산지픽 주문·배송 내역을 볼 수 있어요." : "주문할 때 입력한 휴대폰 번호로 인증하면, 그 번호로 결제한 주문·예약 내역을 한 번에 볼 수 있어요."}
          </p>
          <label className="ds-label" htmlFor="lookup-phone">휴대폰 번호</label>
          <input
            id="lookup-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => { setPhone(e.target.value); setVerified(false); }}
            placeholder="010-0000-0000"
            inputMode="tel"
            className="ds-input"
            style={{ maxWidth: "280px" }}
          />
          <PhoneVerifyField
            phone={phone}
            verified={verified}
            onVerified={() => { setVerified(true); load(phone); }}
          />
          {loading && <p className="text-xs mt-3" style={{ color: "#8B927F" }}>조회 중…</p>}
          {error && <p className="text-xs mt-3" style={{ color: "var(--sale)" }}>{error}</p>}
        </div>
      )}

      {orders && (
        <div className="space-y-4">
          <p className="text-xs" style={{ color: "#8B927F" }}>
            인증된 번호로 결제한 내역 {orders.length}건이에요. 주문번호는 문의 시 그대로 알려주시면 됩니다.
          </p>
          {orders.length === 0 && (
            <div className="ds-card p-6 text-sm" style={{ color: "#8B927F" }}>이 번호로 결제한 내역이 없어요.</div>
          )}
          {orders.map((o) => {
            const isHotel = o.order_type === "hotel";
            const st = o.has_returnable_items ? "부분 반품완료" : (isHotel ? hotelStatus[o.status] : STATUS_LABEL[o.status]) ?? o.status;
            return (
              <div key={o.id} className="ds-card">
                <div className="flex items-center justify-between px-5 py-3 flex-wrap gap-2" style={{ borderBottom: "1px solid #E4E1D6", background: "#FAFAF6" }}>
                  <div className="flex items-baseline gap-3 min-w-0 flex-wrap">
                    <span className="ds-mono text-xs font-semibold" style={{ color: "#5C6553" }}>{o.paid_date || ""}</span>
                    <span className="ds-mono text-xs font-bold" style={{ color: "var(--accent-hover)" }}>{o.order_number}</span>
                    {isHotel && (
                      <span className="text-[10px] font-bold px-2 py-0.5" style={{ letterSpacing: "0.08em", color: "var(--accent-hover)", background: "var(--accent-soft)" }}>호텔 예약</span>
                    )}
                  </div>
                  <span className="text-xs font-semibold shrink-0" style={{ color: o.status === "cancelled" ? "#8B927F" : "var(--accent)" }}>{st}</span>
                </div>
                <div className="px-5 py-4">
                  {(o.items ?? []).map((it, i) => (
                    <p key={i} className="text-sm font-medium" style={{ color: "#1C2418" }}>
                      {it.name}
                      {it.ship_date && <strong> · {shipLabel(it.ship_date)}</strong>}
                      {it.option && <span style={{ color: "#8B927F" }}> / {it.option}</span>}
                      {it.qty > 1 ? ` × ${it.qty}` : ""}
                    </p>
                  ))}
                  {isHotel && o.check_in && (
                    <p className="text-xs mt-1" style={{ color: "#8B927F" }}>{o.check_in} 입실 ~ {o.check_out} 퇴실</p>
                  )}
                  {!isHotel && o.addr_address && (
                    <p className="text-xs mt-1" style={{ color: "#8B927F" }}>
                      배송지 · {o.recipient_name} · {o.addr_address}{o.addr_detail ? ` ${o.addr_detail}` : ""}
                    </p>
                  )}
                  {(o.dispatch_review || o.shipped_kst || o.delivered_kst) && (
                    <p className="ds-mono text-[11px] mt-1" style={{ color: "#8B927F" }}>
                      {o.shipped_kst ? `발송 ${o.shipped_kst}` : ""}{o.shipped_kst && o.delivered_kst ? " · " : ""}{o.delivered_kst ? `배송완료 ${o.delivered_kst}` : ""}
                    </p>
                  )}
                  <div className="flex items-center justify-between pt-3 mt-3 flex-wrap gap-2" style={{ borderTop: "1px solid #E4E1D6" }}>
                    <span className="ds-mono text-sm font-semibold" style={{ color: "#1C2418" }}>
                      {Number(o.total_amount).toLocaleString()}원
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      {o.tracking_company && o.tracking_number && (
                        <a href={trackingUrl(o.tracking_company, o.tracking_number)} target="_blank" rel="noopener noreferrer"
                          className="text-xs px-3.5 py-2" style={{ border: "1px solid #E4E1D6", color: "#4A5442" }}>
                          {carrierName(o.tracking_company)} 배송 조회
                        </a>
                      )}
                      {/* 외부 전달이나 발송 이후에는 취소 요청 — 회원 마이페이지와 같은 정책 */}
                      {!isHotel && ["paid", "confirmed", "preparing", "shipped"].includes(o.status) && (
                        <button onClick={() => handleCancel(o)} disabled={cancelling === o.id}
                          className="text-xs px-3.5 py-2 disabled:opacity-50"
                          style={{ border: "1px solid #E8C9C9", color: "#B4423C", background: "#FDF7F7" }}>
                          {cancelling === o.id ? "처리 중..." : needsCancelReview(o) ? "취소 요청" : "주문 취소"}
                        </button>
                      )}
                      {!isHotel && (["shipped", "delivered", "exchange_completed"].includes(o.status) || o.has_returnable_items) && (
                        <a href={`/orders/returns/new?order=${o.id}`}
                          className="text-xs px-3.5 py-2" style={{ border: "1px solid #E4E1D6", color: "#4A5442" }}>
                          교환·반품 신청
                        </a>
                      )}
                      {["exchange_requested", "return_requested"].includes(o.status) && (
                        <span className="text-xs px-3.5 py-2" style={{ color: "#8B927F", background: "#F5F3EA" }}>
                          접수 확인 중이에요
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
