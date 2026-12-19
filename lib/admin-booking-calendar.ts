const DAY = 86_400_000;
export const BOOKING_WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
export const bookingWeekday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();

export function bookingMonth(today: string, offset: number) {
  const first = new Date(today.slice(0, 7) + "-01T00:00:00Z");
  first.setUTCMonth(first.getUTCMonth() + offset);
  const year = first.getUTCFullYear(), month = first.getUTCMonth() + 1;
  const end = Date.UTC(year, month, 1);
  const days = Array.from({ length: (end - first.getTime()) / DAY }, (_, index) =>
    new Date(first.getTime() + index * DAY).toISOString().slice(0, 10));
  return { year, month, days, end: new Date(end).toISOString().slice(0, 10) };
}

export type BookingBar = { id: string; code: string; guest: string; room: string; start: string | null; end: string | null; label: string; tone: string };
export function bookingLanes(items: BookingBar[], days: string[], end: string) {
  const first = days[0];
  const index = (d: string) => Math.round((Date.parse(d) - Date.parse(first)) / DAY);
  const spans = items.flatMap(item => {
    const { start, end: checkout } = item;
    if (!start || !checkout || checkout <= start || checkout <= first || start >= end) return [];
    const from = Math.max(0, index(start)), to = Math.min(days.length, index(checkout));
    return Number.isFinite(from) && Number.isFinite(to) && to > from ? [{ item, from, to }] : [];
  }).sort((a, b) => a.from - b.from || a.to - b.to || a.item.id.localeCompare(b.item.id));
  const lanes: (typeof spans)[] = [];
  for (const span of spans) {
    const lane = lanes.find(list => list[list.length - 1].to <= span.from);
    if (lane) lane.push(span);
    else lanes.push([span]);
  }
  return lanes.length ? lanes : [[]];
}
