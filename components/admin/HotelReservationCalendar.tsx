"use client";

import { useMemo, useState } from "react";
import { bookingLanes, bookingMonth, bookingWeekday, BOOKING_WEEKDAYS, type BookingBar } from "@/lib/admin-booking-calendar";

export default function HotelReservationCalendar({ today, bookings, onBooking }: {
  today: string; bookings: BookingBar[]; onBooking: (booking: BookingBar) => void;
}) {
  const [offset, setOffset] = useState(0);
  const { year, month, days, end } = bookingMonth(today, offset);
  const rooms = useMemo(() => {
    const groups = new Map<string, BookingBar[]>();
    for (const booking of bookings) {
      const group = groups.get(booking.room);
      if (group) group.push(booking);
      else groups.set(booking.room, [booking]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b, "ko"));
  }, [bookings]);
  const calendar = rooms.map(([label, items]) => ({ label, lanes: bookingLanes(items, days, end) }));
  const datesWithBookings = calendar.some(({ lanes }) => lanes.some(lane => lane.length > 0));

  return <section className="hotel-month" aria-labelledby="hotel-month-title">
    <div className="hotel-month-heading">
      <div><p className="hotel-month-eyebrow">숙박 운영</p><h2 id="hotel-month-title">예약 달력</h2><p>객실 유형 × 투숙일 · 예약 막대를 누르면 아래 목록에서 해당 예약을 확인할 수 있어요.</p></div>
      <div className="hotel-month-nav">
        <button type="button" onClick={() => setOffset(v => v - 1)} disabled={offset <= -36} aria-label="이전 달">←</button>
        <strong aria-live="polite">{year}년 {month}월</strong>
        <button type="button" onClick={() => setOffset(v => v + 1)} disabled={offset >= 36} aria-label="다음 달">→</button>
        <button type="button" onClick={() => setOffset(0)} disabled={!offset}>이번 달</button>
      </div>
    </div>
    <div className="hotel-month-scroll" tabIndex={0} role="region" aria-label="예약 달력, 좌우로 이동">
      <table className="hotel-month-grid" aria-label={`${year}년 ${month}월 숙박 예약`}>
        <colgroup><col className="hotel-month-room-col" />{days.map(day => <col key={day} className="hotel-month-day-col" />)}</colgroup>
        <thead><tr><th scope="col" className="hotel-month-room">객실 / 날짜</th>{days.map(day => <th scope="col" key={day} data-today={day === today} data-weekend={bookingWeekday(day) % 6 === 0} aria-current={day === today ? "date" : undefined}>{Number(day.slice(8))}<small>{BOOKING_WEEKDAYS[bookingWeekday(day)]}</small></th>)}</tr></thead>
        {calendar.map(({ label, lanes }) => <tbody key={label}>
          {lanes.map((lane, laneIndex) => {
            const cells = []; let cursor = 0;
            for (const { item, from, to } of lane) {
              for (; cursor < from; cursor++) cells.push(<td key={days[cursor]} data-today={days[cursor] === today} />);
              const summary = `${item.guest || item.code} · ${item.label} · ${item.start} → ${item.end}`;
              cells.push(<td key={item.id} colSpan={to - from} className="hotel-month-span"><button className="hotel-month-bar" type="button" data-tone={item.tone} aria-label={summary} title={summary} onClick={() => onBooking(item)}>{item.guest || item.code}<small>{item.label}</small></button></td>);
              cursor = to;
            }
            for (; cursor < days.length; cursor++) cells.push(<td key={days[cursor]} data-today={days[cursor] === today} />);
            return <tr key={laneIndex}>{laneIndex === 0 && <th scope="rowgroup" rowSpan={lanes.length} className="hotel-month-room">{label}</th>}{cells}</tr>;
          })}
        </tbody>)}
        {!calendar.length && <tbody><tr><th scope="row" className="hotel-month-room">객실 현황</th><td colSpan={days.length} /></tr></tbody>}
      </table>
    </div>
    {!datesWithBookings && <p className="hotel-month-empty">이 달에 표시할 예약이 없습니다.</p>}
    <p className="hotel-month-key"><span data-tone="confirmed">예약 확정</span><span data-tone="checked">체크인 완료</span><span data-tone="pending">예약 대기</span></p>
    <p className="hotel-month-note">관리 화면에 불러온 예약 기준입니다. 빈 칸은 판매 가능한 객실을 뜻하지 않아요. 실제 재고는 ‘객실 재고’에서 확인하세요. 취소·노쇼는 목록에 남아 있습니다.</p>
  </section>;
}
