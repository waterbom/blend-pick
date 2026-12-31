import { cookies } from 'next/headers';
import { guard, body, failure, paymentReady, type StayServer } from '@/lib/limen-server';
import { REFUND_TERMS } from '@/lib/dangung-policy.cjs';
import { StayError } from '@/lib/limen-core.cjs';
import { phoneVerifyOn, smsConfigured } from '@/lib/sms';
import { isPhoneVerified } from '@/lib/phone-verify';

// 숙소 예약의 손님용 API — LIMEN과 그 뒤의 숙소가 같은 처리 과정을 쓴다. 숙소마다 다른 것은 server(예약 원장·쿠키·문자)뿐이다.
const noStore = { headers: { 'Cache-Control': 'no-store' } };

// 결제 응답에서 화면에 필요한 값만 내보낸다
type PaymentResult = { booking: unknown; orderId: string; amount: number | null; payable: boolean };
const paymentView = (r: PaymentResult) => ({ booking: r.booking, orderId: r.orderId, amount: r.amount, payable: r.payable });
// 문자 인증이 켜져 있으면 인증한 번호로만 받는다 (허위 신청으로 날짜가 막히는 것 방지)
async function requireVerifiedPhone(raw: unknown) {
  const phone = typeof raw === 'string' ? raw.replace(/[^0-9]/g, '') : '';
  if (phoneVerifyOn() && !(await isPhoneVerified((await cookies()).get('phone_verified')?.value || '', phone))) throw new StayError('휴대폰 인증을 완료해 주세요.', 400);
}

/** gate: 아직 열지 않은 숙소의 요청을 막는 확인 (열려 있으면 아무것도 하지 않는다) */
export function guestRoutes({ stayService: service, owner, notifyGuest, notifyOperator, notifyPayment }: StayServer, gate: () => Promise<void> = async () => {}) {
// 달력(예약 가능일·요금·공개 설정·카드 결제 여부) + 이 브라우저에서 넣은 진행 중 예약.
// ?order=주문번호 → 결제 결과 화면용 예약 상태 (결제를 시작한 브라우저에서만)
async function GET(request: Request) {
  try {
    await guard(); await gate();
    const token = await owner();
    const order = new URL(request.url).searchParams.get('order');
    if (order) {
      if (!token) throw new StayError('이 브라우저에서 진행한 예약을 찾을 수 없어요. 예약번호와 휴대폰 번호로 조회해 주세요.', 404);
      return Response.json(paymentView(await service.status(order, token)), noStore);
    }
    const [calendar, mine] = await Promise.all([service.calendar(), token ? service.mine(token) : []]);
    return Response.json({ ...calendar, mine, phoneVerify: phoneVerifyOn() }, noStore);
  } catch (e) {
    return failure(e);
  }
}

async function POST(request: Request) {
  try {
    await guard(request); await gate();
    const input = await body(request), token = (await owner(true))!;
    switch (input.action) {
      case 'request': {
        await requireVerifiedPhone(input.guestPhone);
        const result = await service.request(input, token);
        if (result.created) await Promise.allSettled([notifyGuest(result.row, 'requested'), notifyOperator(result.row, 'requested', result.config)]);
        return Response.json(result.booking, noStore);
      }
      // ── 카드 결제: 날짜 잡기 → (결제창) → 승인 / 포기 / 상태 다시 확인
      case 'reserve': {
        await requireVerifiedPhone(input.guestPhone);
        return Response.json(paymentView(await service.reserve(input, token)), noStore);
      }
      case 'confirm': {
        const result = await service.confirm({ orderId: input.orderId, paymentKey: input.paymentKey, amount: input.amount });
        await notifyPayment(result);
        return Response.json(paymentView(result), noStore);
      }
      case 'reconcile': {
        const result = await service.reconcile(input.orderId, token);
        await notifyPayment(result);
        return Response.json(paymentView(result), noStore);
      }
      case 'abandon':
        return Response.json(paymentView(await service.abandon(input.orderId, token)), noStore);
      case 'lookup': {
        const result = await service.lookup(input, token);
        if (result.changed) await notifyPayment(result);
        return Response.json(result.booking, noStore);
      }
      case 'cancel': {
        const result = await service.guestCancel(input, token);
        if (result.changed) {
          const config = await service.readConfig();
          if (result.row.status === 'cancelled') await Promise.allSettled([notifyGuest(result.row, 'cancelled'), notifyOperator(result.row, 'guest_cancelled', config)]);
          else if (result.row.status === 'confirmed' && result.row.cancel_requested) await notifyOperator(result.row, 'cancel_requested', config);
        }
        return Response.json(result.booking, noStore);
      }
      default:
        throw new StayError('잘못된 요청입니다.', 400);
    }
  } catch (e) {
    return failure(e);
  }
}
return { GET, POST };
}

/** 숙소 예약의 관리자 API — 관리자 확인은 guard 가 한다 */
export function adminRoutes({ stayService: service, notifyGuest, notifyPayment }: StayServer) {
async function GET() {
  try {
    await guard(undefined, true);
    // refundTemplate: 단궁 예약에 쓰는 승인된 환불 규정 — 운영자가 불러와 고쳐 쓸 수 있게 참고용으로만 내려준다
    return Response.json({ ...(await service.admin()), smsConfigured: smsConfigured(), paymentReady: paymentReady(), refundTemplate: REFUND_TERMS }, noStore);
  } catch (e) {
    return failure(e);
  }
}

async function POST(request: Request) {
  try {
    await guard(request, true);
    const input = await body(request);
    switch (input.action) {
      case 'config':
        return Response.json(await service.saveConfig(input.config), noStore);
      case 'days':
        return Response.json(await service.setDays(input), noStore);
      case 'create':
        return Response.json((await service.adminCreate(input)).booking, noStore);
      case 'decide': {
        const result = await service.decide({ id: input.id, action: input.decision, note: input.note });
        // 손님에게 결과 문자 — 확정·거절·취소가 실제로 바뀐 경우에만
        if (result.changed && input.notify !== false) await notifyGuest(result.row, result.row.status, result.config);
        return Response.json(result.booking, noStore);
      }
      // 카드 결제 예약: 환불 금액을 정해 취소 / 승인·환불 확인 중인 예약을 결제 기록과 다시 맞추기
      case 'refund': {
        const result = await service.refund({ id: input.id, amount: input.amount, reason: input.reason });
        await notifyPayment(result, input.notify !== false);
        return Response.json(result.booking, noStore);
      }
      case 'reconcile': {
        const result = await service.reconcile(input.id);
        await notifyPayment(result);
        return Response.json(result.booking, noStore);
      }
      default:
        throw new StayError('잘못된 요청입니다.', 400);
    }
  } catch (e) {
    return failure(e);
  }
}
return { GET, POST };
}
