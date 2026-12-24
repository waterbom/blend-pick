import { loadTossPayments } from "@tosspayments/tosspayments-sdk";
import { payErrorMessage, tossMobilePhone } from "@/lib/pay-utils";
import type { StaySite } from "@/components/limen/content";

// 숙소 예약의 카드 결제 — 블랜드픽과 같은 토스 결제창을 연다. 예약 창(LIMEN)과 예약·결제 페이지(븨움)가 함께 쓴다.
// 날짜는 부르기 전에 서버가 이미 잡아 두었고, 결제가 끝나면 결과 화면으로 이동해 서버에서 승인한다.
export async function openStayPayment({ site, clientKey, orderId, amount, room, checkIn, checkOut, name, phone }: {
  site: StaySite; clientKey: string; orderId: string; amount: number; room: string; checkIn: string; checkOut: string; name: string; phone: string;
}) {
  const toss = await loadTossPayments(clientKey);
  await toss.payment({ customerKey: "ANONYMOUS" }).requestPayment({
    method: "CARD",
    amount: { currency: "KRW", value: amount },
    orderId,
    orderName: `${site.name} ${site.rooms[room].name} ${checkIn} ~ ${checkOut}`,
    customerName: name.trim(),
    customerMobilePhone: tossMobilePhone(phone),
    successUrl: `${window.location.origin}${site.path}/result`,
    failUrl: `${window.location.origin}${site.path}/result?failed=1&booking=${encodeURIComponent(orderId)}`,
  });
}

// 결제창에서 사용자가 직접 닫았을 때 토스가 알려주는 코드
const PAY_CANCEL_CODES = ["USER_CANCEL", "PAY_PROCESS_CANCELED", "PAY_PROCESS_ABORTED"];
const CANCELLED = "결제를 취소했어요. 잡아 둔 날짜는 다시 열렸습니다.";
// 결제창을 닫았거나 열지 못했을 때 보여 줄 말 (날짜를 돌려준 뒤에 쓴다)
export const stayPaymentError = (err: unknown) => (PAY_CANCEL_CODES.includes((err as { code?: string })?.code || "") ? CANCELLED : payErrorMessage(err) || CANCELLED);
