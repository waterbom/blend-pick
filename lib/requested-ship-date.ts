import { kstDayKey } from "@/lib/groupbuy-calendar";

import type { SiteKey } from "@/lib/sites";

type ShipItem = { product_id: string | null; is_addon?: boolean; expected_ship_date?: string | null };

// Address drafts are shared across checkouts. A requested date belongs to this set of products.
export function shipDateProducts(items: ShipItem[]) {
  return JSON.stringify([...new Set(items.filter(i => !i.is_addon).map(i => i.product_id))].sort());
}

function calendarDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

// Sanjipick sells the same red crab through the regular listing and the Pado group buy.
export function crabWeekdaysOnly(id: string | null | undefined) {
  return id === "279c7e60-8615-427d-8b3d-a0c93308697e" || id === "df50ccc0-25d9-4d9b-89a0-cf722f7f4db3";
}

export function weekendDelay(value: string) {
  const weekday = new Date(value).getUTCDay();
  return weekday === 6 ? 2 : weekday === 0 ? 1 : 0;
}

export function earliestShipDate(items: ShipItem[] = [], now = Date.now(), site?: SiteKey) {
  let first = kstDayKey(now);
  if (site === "sanjipick" && first < "2026-12-11") first = "2026-12-11";
  for (const item of items) {
    const date = item.expected_ship_date?.slice(0, 10);
    if (!item.is_addon && date && date > first && calendarDay(date)) first = date;
  }
  const delay = site === "sanjipick" && items.some(i => !i.is_addon && crabWeekdaysOnly(i.product_id)) ? weekendDelay(first) : 0;
  return delay ? new Date(Date.parse(first) + delay * 86400000).toISOString().slice(0, 10) : first;
}

export function shipDateError(value: string, min: string, weekdaysOnly = false) {
  if (!value) return "";
  if (!calendarDay(value)) return "희망 출고일을 다시 선택해 주세요.";
  if (weekdaysOnly && weekendDelay(value)) return "출고일은 평일만 선택할 수 있어요.";
  return value < min ? `${min}부터 출고를 요청할 수 있어요.` : "";
}

export function shippingMemoWithDate(memo: string, date: string, mixed = false) {
  return date ? [`[희망 출고일 ${date}${mixed ? " · 출고일 미지정 상품만" : ""}]`, memo].filter(Boolean).join(" ") : memo;
}

// A supplier receiving a scheduled line should only see its own date and the general delivery note.
export function deliveryMemoForLine(memo: string, scheduled: boolean) {
  return scheduled ? memo.replace(/^\[희망 출고일 \d{4}-\d{2}-\d{2} · 출고일 미지정 상품만\] ?/, "") : memo;
}
