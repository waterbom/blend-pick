import { kstDayKey } from "@/lib/groupbuy-calendar";

export type ShipState = "selling" | "closed" | "soldout";
export type ShipChoice = {
  optionId: string | null;
  date: string;
  cutoff: string;
  remaining: number;
  state: ShipState;
};
export type ShipConfig = ShipChoice[] | null;

export function isShipDay(day: unknown): day is string {
  if (typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day)) return false;
  const value = new Date(day);
  return !day.startsWith("0000") && Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day;
}

export function shipLabel(day: string) {
  if (!isShipDay(day)) return "";
  const d = new Date(day);
  return `${d.getUTCMonth()+1}월 ${d.getUTCDate()}일(${"일월화수목금토"[d.getUTCDay()]}) 출고`;
}

export function shipBlock(slot: ShipChoice, quantity: number, now = Date.now()) {
  if (slot.state === "closed" || slot.date < kstDayKey(now) || Date.parse(slot.cutoff) <= now) return "마감";
  if (slot.state === "soldout" || slot.remaining <= 0) return "품절";
  return quantity > slot.remaining ? `잔여 ${slot.remaining}개` : "";
}
