"use client";

import { useMemo } from "react";
import { useStay } from "@/components/limen/Booking";
import { WEEK, addDays, shortDate, weekdayOf, won } from "@/components/limen/stay";

const saleDate = (value: string) => `${Number(value.slice(5, 7))}.${Number(value.slice(8, 10))} (${WEEK[weekdayOf(value.slice(0, 10))]}) ${value.slice(11, 16)}`;

// 공구 판매 기간 — 관리자 설정에 기간이 있으면 보여 준다. 기간 밖의 예약은 서버도 받지 않는다 (lib/limen-core.cjs 의 checkSale).
// draft: 공개 전 화면에서는 기간이 비어 있다는 것을 빈칸으로 알려 준다
export function SaleStrip({ draft = false }: { draft?: boolean }) {
  const { config, calendar } = useStay();
  const start = config.saleStart || "", end = config.saleEnd || "", state = calendar?.sale ?? "open";
  if (!start && !end && !draft) return null;
  return <aside className="vm-sale" aria-label="공동구매 판매 기간">
    <b>{state === "before" ? "판매 예정" : state === "ended" ? "판매 종료" : "공동구매"}</b>
    {start || end
      ? <span>{start && saleDate(start)} ~ {end && saleDate(end)}</span>
      : <span>[판매 시작일] ~ [판매 종료일]</span>}
    <a href="#reserve">{state === "open" ? "날짜 고르기" : "달력 보기"}</a>
  </aside>;
}

// 빠른 날짜 고르기 — 지금 예약할 수 있는 가장 가까운 일정을 바로 고른다
export function QuickDates() {
  const { calendar, config, roomOpen, selectable, priceOf, pick, checkIn, checkOut } = useStay();
  const options = useMemo(() => {
    if (!calendar || !roomOpen) return [];
    const days: string[] = [];
    for (let day = calendar.today; day < calendar.lastDay; day = addDays(day, 1)) if (selectable(day)) days.push(day);
    const open = new Set(days);
    const find = (label: string, nights: number, weekdays?: number[]) => {
      if (nights > config.maxNights) return null;
      const start = days.find(day => (!weekdays || weekdays.includes(weekdayOf(day))) && Array.from({ length: nights }, (_, i) => addDays(day, i)).every(d => open.has(d)));
      if (!start) return null;
      const prices = Array.from({ length: nights }, (_, i) => priceOf(addDays(start, i)));
      return { label, start, end: addDays(start, nights), total: prices.every(price => price !== null) ? (prices as number[]).reduce((sum, price) => sum + price, 0) : null };
    };
    const found = [find("가장 빠른 1박", 1), find("평일 1박", 1, [0, 1, 2, 3, 4]), find("토요일 1박", 1, [6]), find("금·토 2박", 2, [5])].filter(option => option !== null);
    return found.filter((option, i) => found.findIndex(other => other.start === option.start && other.end === option.end) === i);
  }, [calendar, roomOpen, selectable, priceOf, config.maxNights]);
  if (!options.length) return null;
  return <div className="vm-quick" role="group" aria-label="빠른 날짜 고르기">
    <small>빠른 날짜</small>
    {options.map(option => <button key={option.label} type="button" aria-pressed={checkIn === option.start && checkOut === option.end} onClick={() => pick(option.start, option.end)}>
      <b>{option.label}</b><span>{shortDate(option.start)}{option.total !== null && ` · ${won(option.total)}`}</span>
    </button>)}
  </div>;
}
