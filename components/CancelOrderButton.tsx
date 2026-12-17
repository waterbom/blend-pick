"use client";
import { apiErrorMessage } from '@/lib/api-error-message';

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * 주문 취소 버튼 — 상태에 따라 다르게 동작.
 * · paid/confirmed/preparing: 즉시 취소 + 전액 환불
 * · shipped: 공급사 출고 중지 확인 후 환불
 */
export default function CancelOrderButton({ orderId, status = "paid", dispatched = false }: { orderId: string; status?: string; dispatched?: boolean }) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const instant = !dispatched && ["paid", "confirmed", "preparing"].includes(status);

  async function handleCancel() {
    const msg = instant
      ? "주문을 취소할까요?\n토스에서 결제 취소가 확인되면 바로 주문이 취소됩니다."
      : "취소 요청을 보낼까요?\n\n배송이 시작되어 관리자가 출고 중지 또는 회수 여부를 확인한 뒤 환불됩니다.";
    if (!confirm(msg)) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        alert(data.message);
        router.refresh();
      } else {
        alert(apiErrorMessage(data, "취소 처리에 실패했어요. 잠시 후 다시 시도해주세요."));
      }
    } catch {
      // 네트워크 끊김 등 — 요청이 서버에 닿았는지 알 수 없으니 새로고침 후 재시도 안내
      alert("네트워크 문제로 요청이 전달되지 않았어요. 연결 상태를 확인하고 다시 시도해주세요.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      onClick={handleCancel}
      disabled={loading}
      className="text-xs font-medium px-3 py-1.5 rounded-lg transition-all disabled:opacity-50"
      style={{ background: "var(--sale-soft)", color: "var(--sale)" }}
    >
      {loading ? "처리 중..." : instant ? "주문 취소" : "취소 요청"}
    </button>
  );
}
