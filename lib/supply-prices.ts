import { adminProductScopeSql } from '@/lib/admin-site';
import shopPool from '@/lib/db-shop';
import { validDateRange } from '@/lib/order-finance';
import { getProductSaleOrders, productSaleLines } from '@/lib/product-sales';

export const SUPPLY_START = '2026-08-01';

type CatalogItem = {
  id: string; name: string; brand: string | null; product_code: string | null;
  archived: boolean; visible: boolean; supply_price: number | null;
  options: { label: string; price: number | null; active: boolean }[];
};
type Period = {
  key: string; first: string; last: string; label: string; price: number | null;
  paid: number; cancelled: number; returned: number; sold: number; review: boolean;
};
export type SupplyProduct = {
  key: string; name: string; catalog?: CatalogItem;
  current: CatalogItem['options']; history: Period[];
  sold: number; cost: number | null; missing: boolean; changed: boolean; review: boolean;
};

function unitPrice(value: number | string | null | undefined) {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function supplyCost({ sold, price, review }: Pick<Period, 'sold' | 'price' | 'review'>) {
  if (review || (price === null && sold > 0)) return null;
  const cost = sold * (price ?? 0);
  return Number.isSafeInteger(cost) ? cost : null;
}

function product(key: string, name: string, catalog?: CatalogItem): SupplyProduct {
  // Match checkout's option -> base price fallback only for the current catalog.
  const current = catalog?.options.map(o => ({ ...o, price: unitPrice(o.price ?? catalog.supply_price) })) ?? [];
  if (catalog && !current.length) {
    current.push({ label: '기본 상품', price: unitPrice(catalog.supply_price), active: true });
  }
  return { key, name, catalog, current, history: [], sold: 0, cost: 0, missing: false, changed: false, review: false };
}

export async function getSupplyPrices(from: string, to: string, db: Pick<typeof shopPool, 'query'> = shopPool) {
  if (!from || !to || !validDateRange(from, to) || from < SUPPLY_START) throw Error('공급가 조회 기간을 확인해주세요.');
  const scope = adminProductScopeSql('sanjipick', 'p.category', 1);
  const [catalog, orders] = await Promise.all([
    db.query<CatalogItem>(`SELECT p.id, p.name, p.brand, p.product_code, p.supply_price,
        p.archived_at IS NOT NULL AS archived, p.is_visible IS DISTINCT FROM false AS visible,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('label', po.value, 'price', po.supply_price,
          'active', po.is_active IS DISTINCT FROM false) ORDER BY po.sort_order, po.id)
          FROM product_options po WHERE po.product_id=p.id AND po.removed_at IS NULL), '[]'::jsonb) AS options
      FROM products_shop p WHERE ${scope.sql}`, [scope.param]),
    getProductSaleOrders('sanjipick', from, to, db),
  ]);
  const rows = new Map(catalog.rows.map(p => [p.id, product(p.id, p.name, p)]));
  const latest = new Map<string, Period>();
  const lastKnown = new Map<string, number>();
  // Orders arrive in payment order. Keep runs separate even for A -> B -> A within one month.
  for (const line of productSaleLines(orders)) {
    const { item, order, productId, paid, cancelled, returns } = line;
    // Orders with no surviving product identifier must never be joined by name alone.
    const key = productId || 'unlinked:' + item.id;
    let row = rows.get(key);
    if (!row) {
      row = product(key, item.product_name || '상품명 미기록');
      rows.set(key, row);
    }
    const day = order.paid_day;
    const label = item.option_label || '기본 상품';
    const option = JSON.stringify([key, item.option_id || 'label:' + label]);
    const price = unitPrice(item.supply_price);
    if (price !== null) {
      if (lastKnown.has(option) && lastKnown.get(option) !== price) row.changed = true;
      lastKnown.set(option, price);
    }
    let period = latest.get(option);
    if (!period || period.price !== price || period.label !== label || period.first.slice(0, 7) !== day.slice(0, 7)) {
      period = { key: item.id, first: day, last: day, label, price, paid: 0, cancelled: 0, returned: 0, sold: 0, review: false };
      latest.set(option, period);
      row.history.push(period);
    }
    const sold = paid - cancelled - returns;
    const review = line.review || line.pending || !line.validQuantity || !productId;
    period.last = day;
    period.paid += paid;
    period.cancelled += cancelled;
    period.returned += returns;
    period.sold += sold;
    period.review ||= review;
    row.sold += sold;
    row.missing ||= price === null;
    row.review ||= review;
    // Unknown net quantities or costs must not result in a partial total shown as final.
    const cost = supplyCost({ sold, price, review });
    if (cost === null || row.cost === null || !Number.isSafeInteger(row.cost + cost)) row.cost = null;
    else row.cost += cost;
  }
  for (const row of rows.values()) {
    row.history.reverse().sort((a, b) => b.last.localeCompare(a.last));
  }
  return [...rows.values()].sort((a, b) =>
    (b.history[0]?.last ?? '').localeCompare(a.history[0]?.last ?? '') || a.name.localeCompare(b.name, 'ko'));
}
