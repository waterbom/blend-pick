"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Lookup, useStay } from "@/components/limen/Booking";
import { RATE_ROWS } from "@/components/limen/content";
import { SEASON, WEEK, addDays, shortDate, weekdayOf, won } from "@/components/limen/stay";

// 븨움의 달력 예약 — 고르고 계산하는 규칙은 LIMEN 과 같은 StayProvider 가 맡고, 화면만 따로 그린다.
// 비어 있는 날은 빈 동그라미, 고른 날은 채운 동그라미다. 날짜를 다 고르면 결제 페이지로 간다.

const people = (n: number) => (n > 0 ? `${n}명` : "[인원]");
const manwon = (n: number) => `${(Math.round(n / 1000) / 10).toLocaleString("ko-KR")}만`;
const saleDate = (value: string) => `${shortDate(value.slice(0, 10))} ${value.slice(11, 16)}`;
const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

function useCheckout() {
  const { site, checkIn, checkOut, guests } = useStay(), router = useRouter();
  return () => router.push(`${site.path}/checkout?${new URLSearchParams({ in: checkIn, out: checkOut, guests: String(guests) })}`);
}

// 공구 판매 기간. 기간 밖의 예약은 서버도 받지 않는다 (lib/limen-core.cjs 의 checkSale)
function Sale({ draft }: { draft: boolean }) {
  const { config, calendar } = useStay();
  const start = config.saleStart || "", end = config.saleEnd || "", state = calendar?.sale ?? "open";
  if (!start && !end && !draft) return null;
  return <p className="vu-sale"><b>{state === "before" ? "판매 예정" : state === "ended" ? "판매 종료" : "공동구매"}</b>{start || end ? `${start && saleDate(start)} ~ ${end && saleDate(end)}` : "[판매 시작일] ~ [판매 종료일]"}</p>;
}

type Quick = { label: string; start: string; end: string; total: number | null };
function useQuickDates(): Quick[] {
  const { calendar, config, roomOpen, selectable, priceOf } = useStay();
  return useMemo(() => {
    if (!calendar || !roomOpen) return [];
    const days: string[] = [];
    for (let day = calendar.today; day < calendar.lastDay; day = addDays(day, 1)) if (selectable(day)) days.push(day);
    const open = new Set(days);
    const find = (label: string, nights: number, weekdays?: number[]): Quick | null => {
      const all = (day: string) => Array.from({ length: nights }, (_, i) => addDays(day, i));
      const start = nights > config.maxNights ? undefined : days.find(day => (!weekdays || weekdays.includes(weekdayOf(day))) && all(day).every(d => open.has(d)));
      if (!start) return null;
      const prices = all(start).map(priceOf);
      return { label, start, end: addDays(start, nights), total: prices.every(price => price !== null) ? (prices as number[]).reduce((sum, price) => sum + price, 0) : null };
    };
    const found = [find("가장 빠른 1박", 1), find("평일 1박", 1, [0, 1, 2, 3, 4]), find("토요일 1박", 1, [6]), find("금·토 2박", 2, [5])].filter(option => option !== null);
    return found.filter((option, i) => found.findIndex(other => other.start === option.start && other.end === option.end) === i);
  }, [calendar, roomOpen, selectable, priceOf, config.maxNights]);
}

function Month({ ym }: { ym: string }) {
  const { calendar, checkIn, checkOut, choose, selectable, canCheckout, priceOf, seasonOf } = useStay();
  const [hover, setHover] = useState("");
  const year = Number(ym.slice(0, 4)), month = Number(ym.slice(5, 7));
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate(), leading = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const picking = !!checkIn && !checkOut, until = checkOut || (picking && hover > checkIn && canCheckout(hover) ? hover : "");
  return <div className="vu-days" role="group" aria-label={`${year}년 ${month}월`} onMouseLeave={() => setHover("")}>
    {WEEK.map(day => <span key={day} className="vu-week" aria-hidden="true">{day}</span>)}
    {Array.from({ length: count }, (_, i) => {
      const day = `${ym}-${String(i + 1).padStart(2, "0")}`, open = selectable(day), out = picking && day > checkIn && canCheckout(day);
      const start = day === checkIn, end = day === checkOut, inside = !!checkIn && !!until && day > checkIn && day < until, past = !!calendar && day < calendar.today;
      const price = open ? priceOf(day) : null, season = open ? seasonOf(day) : undefined;
      const state = start ? "start" : end ? "end" : open ? "open" : out ? "out" : past ? "past" : "off";
      const label = `${month}월 ${i + 1}일 ${WEEK[weekdayOf(day)]}요일${start ? ", 체크인" : end ? ", 체크아웃" : ""}${open ? `${season ? `, ${SEASON[season]}` : ""}${price !== null ? `, 1박 ${won(price)}` : ", 예약 가능"}` : out ? ", 체크아웃 가능" : past ? ", 지난 날짜" : ", 예약 마감"}`;
      return <button key={day} type="button" className="vu-day" style={i ? undefined : { gridColumnStart: leading + 1 }} data-state={state} data-inside={inside || undefined} data-link={(start && !!until) || (day === until) || undefined} data-season={season}
        disabled={!calendar || (!open && !out)} aria-pressed={start || end || (inside && !!checkOut)} aria-label={label} onClick={() => choose(day)} onMouseEnter={() => setHover(day)} onFocus={() => setHover(day)}>
        <b>{i + 1}</b><small>{start ? "체크인" : end ? "체크아웃" : open ? (price !== null ? manwon(price) : "") : out ? "퇴실" : ""}</small>
      </button>;
    })}
  </div>;
}

function Calendar() {
  const { calendar, config, roomOpen, loadError, refresh, checkIn, checkOut, nights, hint, pick, reset } = useStay();
  const quick = useQuickDates();
  const [month, setMonth] = useState("");
  const months = useMemo(() => {
    const list: string[] = [];
    if (calendar) for (let ym = calendar.today.slice(0, 7); ym <= calendar.lastDay.slice(0, 7);) { list.push(ym); ym = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 1)).toISOString().slice(0, 7); }
    return list;
  }, [calendar]);
  // 따로 넘겨 보기 전에는 고른 날짜의 달, 없으면 예약할 수 있는 첫 달을 보여 준다
  const shown = months.includes(month) ? month : [checkIn, quick[0]?.start ?? "", calendar?.today ?? ""].map(day => day.slice(0, 7)).find(ym => months.includes(ym)) ?? "";
  const at = months.indexOf(shown), touch = useRef<{ x: number; y: number } | null>(null);
  const move = (step: number) => { const next = months[at + step]; if (next) setMonth(next); };
  const status = !calendar ? (loadError || "달력을 불러오는 중이에요")
    : calendar.sale === "before" ? "공동구매가 아직 시작되지 않았어요" : calendar.sale === "ended" ? "공동구매가 끝났어요"
    : !roomOpen ? "지금은 예약을 받지 않고 있어요"
    : hint || (nights ? `${nights}박을 골랐어요` : checkIn ? "이제 체크아웃 날짜를 골라 주세요" : "빈 동그라미가 비어 있는 날이에요");
  return <div className="vu-cal">
    {quick.length > 0 && <div className="vu-quick" role="group" aria-label="빠른 날짜 고르기">
      {quick.map(option => <button key={option.label} type="button" aria-pressed={checkIn === option.start && checkOut === option.end} onClick={() => { pick(option.start, option.end); setMonth(option.start.slice(0, 7)); }}>
        {option.label}<span>{shortDate(option.start)}{option.total !== null && ` · ${manwon(option.total)}원`}</span></button>)}
    </div>}
    <div className="vu-cal-head">
      <h3>{shown ? `${Number(shown.slice(5, 7))}월` : ""}<small>{shown.slice(0, 4)}</small></h3>
      <p role="status" aria-live="polite" data-warn={!!hint || undefined}>{status}{loadError && !calendar && <button type="button" onClick={() => void refresh()}>다시 불러오기</button>}{checkIn && <button type="button" onClick={reset}>다시 고르기</button>}</p>
      <div><button type="button" aria-label="이전 달" disabled={at <= 0} onClick={() => move(-1)}>←</button><button type="button" aria-label="다음 달" disabled={at < 0 || at >= months.length - 1} onClick={() => move(1)}>→</button></div>
    </div>
    <div className="vu-cal-month" key={shown}
      onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={e => {
        const from = touch.current; touch.current = null;
        if (!from) return;
        const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y;
        if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) move(dx < 0 ? 1 : -1);
      }}>
      {shown ? <Month ym={shown} /> : <div className="vu-days" aria-hidden="true">{Array.from({ length: 35 }, (_, i) => <span key={i} className="vu-day" data-state="wait"><b /></span>)}</div>}
    </div>
    <p className="vu-legend"><span data-k="open">비어 있는 날</span><span data-k="pick">고른 날</span><span data-k="off">마감</span>{config.maxNights > 0 && <span>최대 {config.maxNights}박</span>}</p>
  </div>;
}

function Ticket() {
  const { calendar, config, room, roomOpen, maxGuests, checkIn, checkOut, guests, setGuests, nights, quote, seasonOf, pay, payNow } = useStay();
  const checkout = useCheckout(), rates = config.rooms[room], ready = !!nights && !!calendar && roomOpen;
  const total = typeof quote?.total === "number" ? quote.total : null;
  return <aside className="vu-ticket" aria-label="고른 일정">
    <p className="vu-ticket-dates"><span><small>체크인</small>{checkIn ? shortDate(checkIn) : "—"}</span><span><small>체크아웃</small>{checkOut ? shortDate(checkOut) : "—"}</span></p>
    <div className="vu-guests">
      <span>인원<small>최대 {people(maxGuests)}</small></span>
      <button type="button" aria-label="인원 줄이기" disabled={guests <= 1} onClick={() => setGuests(guests - 1)}>−</button>
      <output aria-live="polite">{guests}</output>
      <button type="button" aria-label="인원 늘리기" disabled={guests >= maxGuests} onClick={() => setGuests(guests + 1)}>+</button>
    </div>
    {quote ? <>
      {total !== null && <ul>{quote.nightly.map(night => { const season = seasonOf(night.day); return <li key={night.day}><span>{shortDate(night.day)}{season && <i>{SEASON[season]}</i>}</span>{won(night.price as number)}</li>; })}</ul>}
      <p className="vu-total"><span>{payNow ? "결제 금액" : "예상 숙박요금"} · {nights}박</span><b>{total !== null ? won(total) : "확인 후 안내"}</b></p>
    </> : <dl aria-label="1박 요금">{RATE_ROWS.map(row => <div key={row.key}><dt>{row.label}{row.key === "weekday" && <small>{row.note}</small>}</dt><dd>{typeof rates[row.key] === "number" ? won(rates[row.key] as number) : "문의"}</dd></div>)}</dl>}
    <button type="button" className="vu-btn" disabled={!ready} onClick={checkout}>{!calendar ? "달력 확인 중" : !roomOpen ? "예약 준비 중" : !nights ? "날짜를 골라 주세요" : payNow ? "예약·결제하기" : "예약 신청하기"}</button>
    <small>{pay && (!nights || payNow) ? "카드로 결제하면 바로 확정돼요. 환불되는 금액은 다음 화면에서 날짜별로 보여 드려요." : "신청 단계에서는 결제하지 않아요. 확인한 뒤 문자로 알려 드려요."}</small>
  </aside>;
}

export function Reserve({ draft }: { draft: boolean }) {
  const { config } = useStay();
  return <section className="vu-reserve" id="reserve" aria-labelledby="vu-reserve-title">
    <div className="vu-reserve-head"><h2 id="vu-reserve-title">비어 있는 날</h2><Sale draft={draft} /></div>
    {config.notice && <p className="vu-notice">{config.notice}</p>}
    <div className="vu-reserve-grid"><Calendar /><Ticket /></div>
    <Lookup />
  </section>;
}

// 아래에 떠 있는 예약 줄 — 첫 장면을 지나면 나타나고, 달력이 보이는 동안은 숨는다
export function Dock() {
  const { checkIn, checkOut, nights, guests, roomOpen, payNow, fromPrice } = useStay(), checkout = useCheckout();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const hero = document.getElementById("top"), reserve = document.getElementById("reserve");
    if (!hero || !reserve) return;
    const seen = { hero: true, reserve: false };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) seen[entry.target === hero ? "hero" : "reserve"] = entry.isIntersecting;
      setShown(!seen.hero && !seen.reserve);
    });
    observer.observe(hero); observer.observe(reserve);
    return () => observer.disconnect();
  }, []);
  const ready = !!nights && roomOpen, from = fromPrice();
  return <div className="vu-dock" data-shown={shown || undefined} inert={!shown}>
    <p>{nights ? <>{shortDate(checkIn)} → {shortDate(checkOut)}<small>{nights}박 · {guests}명</small></> : <>븨움<small>{from !== null ? `1박 ${won(from)}부터` : "비어 있는 날을 확인하세요"}</small></>}</p>
    <button type="button" onClick={() => (ready ? checkout() : document.getElementById("reserve")?.scrollIntoView({ behavior: smooth() }))}>{ready ? (payNow ? "예약·결제" : "예약 신청") : "날짜 고르기"}</button>
  </div>;
}
