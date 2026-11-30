import pool from '@/lib/db-shop';
import { phoneVerifyOn } from '@/lib/sms';
import { tossPayments, tossReady } from '@/lib/toss-api';
import { serviceParty } from '@/lib/dangung-party.cjs';

export function partyPaymentReady() {
 return tossReady() && phoneVerifyOn();
}

export const party = serviceParty(pool, {
 ready: partyPaymentReady,
 provider: {
  confirm: (data: {orderId:string;paymentKey:string;amount:number}) =>
    tossPayments('/confirm',data,`dangung-party-confirm-${data.orderId}`),
  lookup: (id:string) => tossPayments(`/orders/${encodeURIComponent(id)}`),
  cancel: (paymentKey:string,amount:number,reason:string,id:string) =>
    tossPayments(`/${encodeURIComponent(paymentKey)}/cancel`,{cancelReason:reason,cancelAmount:amount},`dangung-party-refund-${id}`),
 },
});
