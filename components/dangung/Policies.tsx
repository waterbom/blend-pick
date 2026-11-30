import GuestNotice from '@/components/dangung/GuestNotice';
import { REFUND_TERMS, DEPOSIT_TERMS, DEPOSIT_PAYMENT_NOTE } from '@/lib/dangung-policy.cjs';

export default function DangungPolicies({
  refundTerms = REFUND_TERMS,
  depositTerms = DEPOSIT_TERMS,
  depositPaymentNote = DEPOSIT_PAYMENT_NOTE,
  baseGuests = 6,
  extraGuestFee = 20000,
  extraGuestUnit = 'perStay',
}: { refundTerms?: string; depositTerms?: string; depositPaymentNote?: string; baseGuests?: number; extraGuestFee?: number; extraGuestUnit?: string }) {
  return <section className="dg-policies" aria-labelledby="dangung-policies-title">
    <h3 id="dangung-policies-title">예약 전 확인해 주세요</h3>
    <GuestNotice baseGuests={baseGuests} extraGuestFee={extraGuestFee} extraGuestUnit={extraGuestUnit}/>
    <details className="dg-terms"><summary>취소 및 환불 규정</summary><p className="dg-preline">{refundTerms}</p></details>
    <details className="dg-terms"><summary>시설 보증금</summary><p className="dg-preline">{depositTerms}</p><p className="dg-preline">{depositPaymentNote}</p></details>
  </section>;
}
