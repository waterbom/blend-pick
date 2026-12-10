"use client";

import { shipDateError } from "@/lib/requested-ship-date";
import { useRef, useState } from "react";

type Props = {
  weekdaysOnly?: boolean;
  hideUnavailableDays?: boolean;
  value: string;
  min: string;
  onChange: (value: string) => void;
  error: string;
  appliesTo?: string[];
};

function AvailableDatePicker({ weekdaysOnly, value, min, onChange, error }: Props) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const firstMonth = min.slice(0, 7);
  const visibleMonth = month < firstMonth ? firstMonth : month;
  const [year, monthNumber] = visibleMonth.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const startDay = visibleMonth === firstMonth ? Number(min.slice(8)) : 1;
  function moveMonth(offset: number) {
    setMonth(new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7));
  }
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return <div onKeyDown={event => { if (open && event.key === "Escape") close(); }}>
    <button id="requested-ship-date" ref={trigger} type="button" aria-expanded={open}
      aria-controls={open ? "requested-date-calendar" : undefined} aria-invalid={!!error}
      aria-describedby={error ? "ship-date-hint ship-date-error" : "ship-date-hint"}
      className="ds-input flex w-full items-center justify-between text-left"
      onClick={() => { setMonth((value >= min ? value : min).slice(0, 7)); setOpen(!open); }}>
      {value >= min ? value.replaceAll("-", ". ") : "희망 출고일 선택"}<span aria-hidden="true">▾</span>
    </button>
    {open && <div id="requested-date-calendar" role="group" aria-label="희망 출고일 달력" className="mt-2 rounded-xl border border-stone-200 bg-white p-2">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="이전 달" className="h-11 w-11 disabled:invisible" disabled={visibleMonth === firstMonth} onClick={() => moveMonth(-1)}>〈</button>
        <strong aria-live="polite">{year}년 {monthNumber}월</strong>
        <button type="button" aria-label="다음 달" className="h-11 w-11" onClick={() => moveMonth(1)}>〉</button>
      </div>
      <div className="grid grid-cols-7 text-center text-sm">
        {Array.from("일월화수목금토", label => <span key={label} aria-hidden="true" className="py-2 text-stone-500">{label}</span>)}
        {Array.from({ length: lastDay - startDay + 1 }, (_, i) => {
          const day = startDay + i;
          const date = visibleMonth + "-" + String(day).padStart(2, "0");
          if (shipDateError(date, min, weekdaysOnly)) return null;
          const column = new Date(date).getUTCDay() + 1;
          return <button key={date} type="button" style={{ gridColumnStart: column }}
            className="h-11 rounded-lg aria-pressed:bg-stone-800 aria-pressed:text-white"
            aria-label={year + "년 " + monthNumber + "월 " + day + "일"} aria-pressed={value === date}
            onClick={() => { onChange(date); close(); }}>{day}</button>;
        })}
      </div>
    </div>}
  </div>;
}

export default function RequestedShipDate({ value, min, onChange, error, appliesTo, weekdaysOnly, hideUnavailableDays }: Props) {
  const [year, month, day] = value.split("-");
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="requested-ship-date" className="ds-label">비고 · 희망 출고일 (선택)</label>
        {value && (
          <button type="button" className="mb-1.5 text-xs underline" onClick={() => onChange("")}>
            날짜 지우기
          </button>
        )}
      </div>
      {hideUnavailableDays ? <AvailableDatePicker weekdaysOnly={weekdaysOnly} value={value} min={min} onChange={onChange} error={error} /> : <input id="requested-ship-date" name="requestedShipDate" type="date"
        className="ds-input min-w-0 max-w-full" value={value} min={min}
        onChange={e => onChange(e.target.value)} aria-invalid={!!error}
        aria-describedby={error ? "ship-date-hint ship-date-error" : "ship-date-hint"} />}
      {error && <p id="ship-date-error" role="alert" data-field-error className="mt-1.5 text-xs text-red-700">{error}</p>}
      <p id="ship-date-hint" className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
        {weekdaysOnly && <span className="block">토·일요일은 출고하지 않습니다.</span>}
        {appliesTo && <strong className="block mb-1">희망일 적용 상품 · {appliesTo.join(", ")}<br />이미 선택한 다른 상품의 출고일은 바뀌지 않아요.</strong>}
        {value && !error ? (
          <>{year}년 {Number(month)}월 {Number(day)}일에 출고를 요청해요.<br />실제 출고일은 달라질 수 있어요.</>
        ) : (
          <>{Number(min.slice(5, 7))}월 {Number(min.slice(8))}일부터 희망 출고일을 선택할 수 있어요.<br />비워두면 기본 일정에 따라 출고해요.</>
        )}
      </p>
    </div>
  );
}
