import shopPool from '@/lib/db-shop';
import { siteSmsTag } from '@/lib/site-label';
import { sendSMS } from '@/lib/sms-provider.cjs';
import { SITES, type SiteKey } from '@/lib/sites';

type Confirmation = {
  order_id: string;
  site: SiteKey;
  attempts: number;
  eligible: boolean;
  buyer_phone: string | null;
  order_number: string;
  total_amount: number;
  items: { name: string; quantity: number; optionLabel?: string | null }[];
};

function productLabel(value: string) {
  // Keep merchant-entered line breaks, control characters and emoji out of the LMS.
  return value.replace(/[^가-힣A-Za-z0-9 .,()[\]+/%&_-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function confirmationText(order: Pick<Confirmation, 'site' | 'items' | 'order_number' | 'total_amount'>) {
  const items = order.items.filter(i => !/^\[(추가|설치비)\]/.test(i.name));
  const first = items[0];
  const label = first && productLabel([first.name, first.optionLabel].filter(Boolean).join(' / '));
  return [
    siteSmsTag(order.site) + ' 주문 완료',
    '',
    '주문하신 상품의 결제가 완료되었습니다.',
    '주문번호 ' + order.order_number,
    ...(label ? ['상품 ' + label + ' ' + first.quantity + '개' + (items.length > 1 ? ' 외 ' + (items.length - 1) + '건' : '')] : []),
    '결제금액 ' + Number(order.total_amount).toLocaleString('ko-KR') + '원',
    '',
    '주문·배송 조회',
    'https://' + SITES[order.site].host + '/orders/delivery?order=' + encodeURIComponent(order.order_number),
  ].join('\n');
}

async function deliver(order: Confirmation) {
  if (!order.eligible) return 'skipped';
  const phone = (order.buyer_phone || '').replace(/\D/g, '');
  if (!/^0\d{9,10}$/.test(phone)) return 'review';
  try {
    const result = await sendSMS(phone, confirmationText(order), '주문 완료', true);
    if (result.ok) return 'accepted';
    // A missing configuration or explicit rate limit means the request was not accepted.
    if (order.attempts < 5 && (result.outcome === 'rejected' || result.outcome === 'configuration')) return 'retry';
  } catch {
    // A lost response may mean the provider already accepted the message.
  }
  return 'review';
}

export async function processOrderConfirmations(db: Pick<typeof shopPool, 'query'> = shopPool) {
  // Claim before doing any I/O with the provider. An abandoned claim is never blindly resent.
  const { rows } = await db.query<Confirmation>(`WITH stale AS (
      UPDATE order_confirmation_sms SET status='review', updated_at=NOW()
      WHERE status='sending' AND updated_at < NOW() - INTERVAL '5 minutes'
    ), claimed AS (
      UPDATE order_confirmation_sms n SET status='sending', attempts=n.attempts+1, updated_at=NOW()
      WHERE n.order_id IN (
        SELECT order_id FROM order_confirmation_sms
        WHERE status IN ('pending','retry') AND next_attempt_at<=NOW()
        ORDER BY next_attempt_at,order_id LIMIT 10 FOR UPDATE SKIP LOCKED
      ) RETURNING n.order_id,n.site,n.attempts
    )
    SELECT n.*, o.buyer_phone, o.order_number, o.total_amount, a.snapshot->'items' AS items,
      (o.status IN ('paid','confirmed','preparing','shipped','delivered')
        AND o.order_type IN ('shop','campaign') AND o.paid_at IS NOT NULL
        AND left(o.payment_key,4)<>'SIM_' AND a.status='completed' AND a.amount=o.total_amount
        AND NOT EXISTS (SELECT 1 FROM refund_operations r WHERE r.order_id=o.id AND r.status<>'rejected')
        AND NOT EXISTS (SELECT 1 FROM order_refund_amounts r WHERE r.order_id=o.id AND r.amount>0)) AS eligible
    FROM claimed n LEFT JOIN orders o ON o.id=n.order_id AND o.site=n.site
    LEFT JOIN payment_attempts a ON a.payment_key=o.payment_key AND a.order_id=o.id AND a.site=n.site`);
  await Promise.all(rows.map(async order => {
    const status = await deliver(order);
    await db.query(`UPDATE order_confirmation_sms SET status=$3, updated_at=NOW(),
        next_attempt_at=NOW()+($4::int * INTERVAL '1 minute')
      WHERE order_id=$1 AND site=$2 AND status='sending'`,
    [order.order_id, order.site, status, 2 ** (order.attempts - 1)]);
  }));
  return rows.length;
}
