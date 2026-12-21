"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

// LIMEN 예약 관리 — 예약 확정/거절, 카드 결제 예약 환불 취소, 블럭표(객실×날짜 예약 현황)와 날짜별 설정,
// 직접 예약 등록, 객실 요금표·기본 설정.
// 손님 화면(/hotel/limen)의 달력·요금·주소·입실 시간은 모두 여기서 넣은 값으로 바뀐다.
// 날짜별 요금과 시즌, 표준 규정에 따른 환불 금액은 서버(lib/limen-core.cjs)가 계산해 내려준다 — 화면은 다시 계산하지 않는다.

type RoomKey = "one" | "two";
type RateKey = "weekday" | "friday" | "saturday" | "shoulder" | "peak";
type Season = "" | "normal" | "shoulder" | "peak"; // 날짜에 지정한 시즌 ("" = 시즌 달력을 따름, normal = 평시로 고정)
// 표준 환불 규정대로 계산한 금액 (표준 규정에 동의한 결제 예약에만 있다). asked: 손님이 취소를 요청한 시각 기준인지
type RefundQuote = { percent: number; fee: number; refund: number; basis: string; free: boolean; asked: boolean };
// 블럭표 한 칸: 그 밤의 요금 · 적용된 요금 칸 · 시즌 · 운영자가 시즌을 지정했는지
type ChartCell = { price: number | null; rate: RateKey | "custom"; season?: "shoulder" | "peak"; manual?: boolean };
type RoomRates = { open: boolean; guests: number } & Record<RateKey, number | null>;
type Booking = {
  id: string; code: string; status: "requested" | "pending" | "confirming" | "confirmed" | "cancelling" | "cancelled" | "declined" | "expired";
  room: RoomKey; check_in: string; check_out: string; guests: number; guest_name: string; guest_phone: string; memo: string;
  estimate: { total?: number | null; refundTerms?: string }; admin_note: string; cancel_requested: boolean; created_at: string;
  // 카드 결제 예약일 때만 값이 있다
  amount: number | null; paid_at: string | null; refund_amount: number | null; cancel_reason: string | null; receipt_url: string | null;
  refund?: RefundQuote;
};
type DayRow = { room: RoomKey; day: string; closed: boolean; price: number | null; season: Season; note: string };
type Config = {
  open: boolean; minLeadDays: number; maxNights: number; windowDays: number; rooms: Record<RoomKey, RoomRates>;
  checkInTime: string; checkOutTime: string;
  address: string; walkNote: string; parkingNote: string; mapUrl: string; notice: string; rules: string; notifyPhone: string;
  autoSeasons: boolean; payOnline: boolean; refundTerms: string;
};
type Data = {
  today: string; config: Config; days: DayRow[]; bookings: Booking[];
  calendarBookings?: (Booking & { nights: string[] })[];
  chart: Record<RoomKey, Record<string, ChartCell>>;
  seasonGuide: { key: string; label: string; text: string }[]; // 시즌 달력 안내 (손님 화면과 같은 글)
  holidaysUntil: string;        // 공휴일 표가 준비된 마지막 날
  standardRefundTerms: string;  // 공정위 기준 표준 환불 규정
  events: { id: number; action: string; detail: { kind?: string; note?: string; amount?: number; refundAmount?: number; reason?: string }; created_at: string; code: string | null }[];
  smsConfigured: boolean;
  pay: boolean;            // 지금 손님 화면에서 카드 결제가 열려 있는지
  termsReady: boolean;     // 취소·환불 규정이 20자 이상 입력되어 있는지
  paymentReady: boolean;   // 서버에 실결제 키가 있는지
  refundTemplate: string;  // 단궁 예약에 쓰는 환불 규정 (불러와서 고쳐 쓰는 참고용)
};

const ROOMS: { key: RoomKey; name: string }[] = [{ key: "one", name: "원룸" }, { key: "two", name: "투룸" }];
const ROOM_NAME: Record<RoomKey, string> = { one: "원룸", two: "투룸" };
const RATES: { key: RateKey; label: string }[] = [
  { key: "weekday", label: "주중 (일–목)" }, { key: "friday", label: "금요일" }, { key: "saturday", label: "토요일" }, { key: "shoulder", label: "준성수기" }, { key: "peak", label: "극성수기" },
];
const SEASON_NAME: Record<"shoulder" | "peak", string> = { shoulder: "준성수기", peak: "극성수기" };
const STATUS: Record<Booking["status"], string> = {
  requested: "확인 대기", pending: "결제 대기", confirming: "결제 확인 중", confirmed: "예약 확정",
  cancelling: "환불 확인 중", cancelled: "취소", declined: "거절", expired: "결제 미완료",
};
const CANCEL_REQUEST_LABEL = "취소 요청 · 객실 유지 중";
const hasCancelRequest = (booking: Booking) => booking.status === "confirmed" && booking.cancel_requested;
const calendarStatus = (booking: Booking) => hasCancelRequest(booking) ? CANCEL_REQUEST_LABEL : STATUS[booking.status];
const QUIET = "bg-gray-100 text-gray-600", WAIT = "bg-amber-100 text-amber-900";
const TONE: Record<Booking["status"], string> = {
  requested: WAIT, pending: WAIT, confirming: WAIT, cancelling: WAIT, confirmed: "bg-green-100 text-green-900", declined: QUIET, cancelled: QUIET, expired: QUIET,
};
const EVENT: Record<string, string> = {
  requested: "예약 신청 접수", confirmed: "예약 확정", declined: "예약 거절", cancelled: "예약 취소", guest_cancelled: "손님이 신청 취소", guest_cancel_requested: "손님이 취소 요청",
  pay_started: "결제 시작", confirming: "결제 승인 요청", paid: "카드 결제 완료", pay_failed: "결제 승인 실패", pay_abandoned: "결제 중단",
  cancelling: "환불 요청", refunded: "환불 완료", cancelled_without_refund: "환불 없이 취소",
  admin_created: "직접 예약 등록", settings_changed: "기본 설정 변경", days_changed: "날짜 설정 변경", days_cleared: "날짜 설정 초기화", sms_sent: "문자 발송", sms_failed: "문자 발송 실패",
};
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const won = (n: unknown) => `${Number(n || 0).toLocaleString("ko-KR")}원`;
const man = (n: number) => `${Math.round(n / 1000) / 10}`;
const DAY = 86400000;
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const weekdayOf = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();
const nightsOf = (b: Booking) => Math.round((Date.parse(b.check_out) - Date.parse(b.check_in)) / DAY);
const stamp = (value: string) => new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const input = "block w-full border p-2 mt-1 rounded";

export default function LimenAdmin() {
  const [data, setData] = useState<Data | null>(null), [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"requested" | "confirmed" | "all">("requested"), [notify, setNotify] = useState(true);
  const [month, setMonth] = useState(0), [range, setRange] = useState({ start: "", end: "" }), [targets, setTargets] = useState<RoomKey[]>(["one", "two"]);
  const [calendarBooking, setCalendarBooking] = useState("");
  const [dayPrice, setDayPrice] = useState(""), [dayNote, setDayNote] = useState("");

  const [stale, setStale] = useState(false);
  const [syncError, setSyncError] = useState("");
  const operation = useRef(false);
  const locked = busy || stale;

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/limen", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok || !Array.isArray(body?.bookings) || !body?.config) {
      throw Error("최신 예약 목록과 설정을 불러오지 못했습니다.");
    }
    const next = body as Data;
    const calendar = Array.isArray(next.calendarBookings) ? next.calendarBookings : undefined;
    setData({ ...next, calendarBookings: calendar }); setConfig(next.config);
    setCalendarBooking(id => calendar?.some(b => b.id === id) ? id : "");
    if (!calendar) setRange({ start: "", end: "" });
    setStale(false); setSyncError("");
  }, []);

  const refresh = useCallback(async () => {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError("");
    try { await load(); }
    catch { setStale(true); setSyncError("최신 예약 목록과 설정을 불러오지 못했습니다. 목록을 새로고침해 주세요."); }
    finally { operation.current = false; setBusy(false); }
  }, [load]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function post(body: { action: string } & Record<string, unknown>, done: string | ((booking: { status?: string; refundAmount?: number }) => string) = "저장했습니다.") {
    if (operation.current || stale) return false;
    operation.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/limen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => null);
      if (body.action !== "refund" && body.action !== "reconcile" && [400, 401, 403, 404, 422].includes(response.status) && result?.error) {
        setError(result.error);
        return false;
      }
      if (!response.ok || !result || typeof result !== "object") throw Error();
      setNotice(typeof done === "function" ? done(result) : done);
      try { await load(); }
      catch {
        setStale(true); setRange({ start: "", end: "" }); setCalendarBooking("");
        setSyncError("서버 응답은 받았지만 최신 목록을 불러오지 못했습니다. 다시 실행하지 말고 목록을 새로고침해 주세요.");
      }
      return true;
    } catch {
      setStale(true); setRange({ start: "", end: "" }); setCalendarBooking("");
      setSyncError("처리 결과를 확인하지 못했습니다. 다시 실행하기 전에 목록을 새로고침해 주세요.");
      return false;
    } finally {
      operation.current = false; setBusy(false);
    }
  }
  function decide(b: Booking, decision: "confirm" | "decline" | "cancel") {
    if (operation.current || stale) return;
    const label = { confirm: "확정", decline: "거절", cancel: "취소" }[decision];
    const note = decision === "confirm" ? "" : window.prompt(`${b.guest_name}님 예약을 ${label}합니다. 내부 메모를 남기려면 적어 주세요. (손님에게는 보이지 않습니다)`, "");
    if (note === null) return;
    if (decision === "confirm" && !window.confirm(`${b.guest_name}님 ${ROOM_NAME[b.room]} ${b.check_in} ~ ${b.check_out} 예약을 확정할까요?${notify && data?.smsConfigured ? "\n손님에게 확정 문자가 발송됩니다." : ""}`)) return;
    void post({ action: "decide", id: b.id, decision, note, notify }, `${b.guest_name}님 예약을 ${label}했습니다.`);
  }
  // 카드 결제 예약 취소 — 손님이 동의한 규정을 보고 환불 금액을 정한다 (0 = 환불 없이 취소).
  // 표준 규정에 동의한 예약은 서버가 규정대로 계산한 금액을 미리 채워 준다.
  function refund(b: Booking) {
    if (operation.current || stale || b.amount === null) return;
    const guide = b.refund
      ? `표준 규정 기준 환불 금액은 ${won(b.refund.refund)}입니다. (${b.refund.basis}${b.refund.asked ? " · 손님이 취소를 요청한 날 기준" : " · 오늘 기준"}${b.refund.percent ? ` → ${b.refund.percent}% 공제` : " → 전액 환불"})\n천재지변·숙소 사정이면 전액을 환불해 주세요.`
      : "예약 목록의 ‘동의한 환불 규정’을 먼저 확인한 뒤 금액을 직접 입력해 주세요.";
    const suggestedAmount = b.refund && b.refund.refund > 0 ? String(b.refund.refund) : "";
    const raw = window.prompt(`${b.guest_name}님 예약(${ROOM_NAME[b.room]} ${b.check_in} ~ ${b.check_out})을 취소합니다.\n결제금액은 ${won(b.amount)}입니다. 환불액을 원 단위로 입력해 주세요. (예: 35000 또는 35,000 · 0 = 환불 없이 취소)\n${guide}`, suggestedAmount);
    if (raw === null) return;
    const value = raw.trim();
    if (!/^(?:0|[1-9][0-9]*|[1-9][0-9]{0,2}(?:,[0-9]{3})+)$/.test(value)) {
      setError("환불액을 35000 또는 35,000처럼 원 단위 정수로 입력해 주세요. 환불하지 않으려면 0을 입력해 주세요.");
      return;
    }
    const amount = Number(value.replace(/,/g, ""));
    if (!Number.isSafeInteger(amount) || amount > b.amount) {
      setError(`환불 금액은 0원부터 ${won(b.amount)} 사이로 입력해 주세요.`);
      return;
    }
    const noRefund = amount === 0;
    const reason = window.prompt(noRefund ? "환불 없이 예약을 취소하는 사유를 적어 주세요." : "취소 사유를 적어 주세요. (카드사 취소 내역에 남습니다)", b.cancel_requested ? "고객 요청 취소" : "");
    if (reason === null) return;
    if (reason.trim().length < 2) { setError("취소 사유를 2자 이상 입력해 주세요."); return; }
    const confirmation = noRefund
      ? "환불 없이 예약을 취소할까요? 결제금은 돌려주지 않습니다."
      : `${won(amount)}을 카드로 환불하고 예약을 취소할까요?`;
    if (!window.confirm(`${confirmation}\n취소하면 되돌릴 수 없고, 날짜가 다시 열립니다.`)) return;
    const done = noRefund ? `${b.guest_name}님 예약을 환불 없이 취소했습니다.` : `${b.guest_name}님 예약을 취소하고 ${won(amount)}을 환불했습니다.`;
    void post({ action: "refund", id: b.id, amount, reason: reason.trim(), notify }, booking =>
      booking.status === "cancelled" && booking.refundAmount === amount ? done :
      booking.status === "cancelling" ? "환불 결과를 확인 중입니다. 다시 환불하지 말고 예약 목록의 결제 상태를 확인해 주세요." :
      "예약 목록에서 취소 상태와 실제 환불액을 확인해 주세요.");
  }
  const field = <K extends keyof Config>(key: K, value: Config[K]) => setConfig(c => (c ? { ...c, [key]: value } : c));
  const roomField = <K extends keyof RoomRates>(room: RoomKey, key: K, value: RoomRates[K]) =>
    setConfig(c => (c ? { ...c, rooms: { ...c.rooms, [room]: { ...c.rooms[room], [key]: value } } } : c));

  // 객실 → 날짜 → 상태 (블럭표 색칠용)
  const dayInfo = useMemo(() => {
    const map: Record<RoomKey, Map<string, { booking?: Booking; row?: DayRow }>> = { one: new Map(), two: new Map() };
    for (const row of data?.days ?? []) map[row.room]?.set(row.day, { row });
    for (const b of data?.calendarBookings ?? []) {
      if (!map[b.room]) continue;
      for (const day of b.nights) map[b.room].set(day, { ...map[b.room].get(day), booking: b });
    }
    return map;
  }, [data]);
  // 블럭표의 칸을 누르면 그 객실의 날짜 범위를 고른다 (첫 번째 누름 = 시작일, 두 번째 = 종료일)
  function pickCell(room: RoomKey, day: string) {
    const fresh = !range.start || !!range.end || targets.length !== 1 || targets[0] !== room;
    if (fresh) { setTargets([room]); setRange({ start: day, end: "" }); }
    else setRange(day < range.start ? { start: day, end: range.start } : { start: range.start, end: day });
  }
  const rangeEnd = range.end || range.start;
  const dateSelection = !calendarBooking && !!range.start && rangeEnd >= range.start && targets.length > 0;
  const days = (patch: object, done: string) => {
    if (locked || !dateSelection) return;
    void post({ action: "days", rooms: targets, start: range.start, end: rangeEnd, ...patch }, done);
  };

  if (!data || !config) return <div className="commerce-reservation-workspace max-w-[1660px] min-w-0 mx-auto space-y-6"><h1 className="text-2xl font-bold">LIMEN 예약</h1>{syncError ? <div role="alert" className="p-3 bg-red-50 text-red-800"><p>{syncError}</p><button type="button" className="underline" disabled={busy} onClick={refresh}>목록 새로고침</button></div> : <p className="text-sm text-gray-600">불러오는 중…</p>}</div>;

  const waiting = data.bookings.filter(b => b.status === "requested"), upcoming = data.bookings.filter(b => b.status === "confirmed" && b.check_out >= data.today);
  const cancelAsks = data.bookings.filter(hasCancelRequest);
  const unsettled = data.bookings.filter(b => b.status === "confirming" || b.status === "cancelling");
  // 카드 결제가 꺼져 있는 이유 (모두 해결되면 요금이 정해진 날짜부터 결제로 받는다)
  const payBlocks = [
    !config.payOnline && "기본 설정의 ‘카드 결제 받기’가 꺼져 있습니다.",
    !data.termsReady && "취소·환불 규정이 너무 짧습니다(20자 미만). 기본 설정에서 고치거나 비워서 표준 규정으로 되돌려 주세요.",
    !data.paymentReady && "서버에 토스 실결제 키가 설정되어 있지 않습니다.",
  ].filter((v): v is string => !!v);
  const selectedBooking = data.calendarBookings?.find(b => b.id === calendarBooking);
  const history = data.bookings.filter(b => filter === "all" || b.status === filter);
  const showOlderBooking = filter === "all" && !!selectedBooking && !history.some(b => b.id === selectedBooking.id);
  const shown = showOlderBooking && selectedBooking ? [selectedBooking, ...history] : history;
  const base = new Date(`${data.today.slice(0, 7)}-01T00:00:00Z`); base.setUTCMonth(base.getUTCMonth() + month);
  const year = base.getUTCFullYear(), mo = base.getUTCMonth(), ym = `${year}-${String(mo + 1).padStart(2, "0")}`;
  const monthDays = Array.from({ length: new Date(Date.UTC(year, mo + 1, 0)).getUTCDate() }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
  const ready = !locked && dateSelection;
  const selectionLabel = dateSelection ? [
    targets.map(room => ROOM_NAME[room]).join(" · "),
    range.start === rangeEnd ? range.start : range.start + " ~ " + rangeEnd,
    (Math.round((Date.parse(rangeEnd) - Date.parse(range.start)) / DAY) + 1) + "일",
  ].join(" · ") : "";
  // 공휴일 표가 달력 공개 기간보다 먼저 끝나면 그 뒤의 명절·공휴일 전날 요금이 자동으로 잡히지 않는다
  const holidaysShort = config.autoSeasons && addDays(data.today, config.windowDays) > data.holidaysUntil;
  const action = "border px-3 py-2 rounded bg-white disabled:opacity-40";

  return <div className="commerce-reservation-workspace max-w-[1660px] min-w-0 mx-auto space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-bold">LIMEN 예약</h1><p className="text-sm text-gray-600 mt-1">연남동 LIMEN(리멘)의 예약·결제, 객실 요금, 날짜, 안내 문구를 관리합니다. 단궁·유탑 예약과 따로 집계됩니다.</p></div>
      <a className="text-sm underline" href="/hotel/limen" target="_blank" rel="noopener noreferrer">손님 화면 열기 ↗</a>
    </div>
    {error && <p role="alert" className="p-3 bg-red-50 text-red-800">{error}</p>}
    {syncError && <div role="alert" className="p-3 bg-amber-50 text-amber-900"><p>{syncError}</p><button type="button" className="underline" disabled={busy} onClick={refresh}>목록 새로고침</button></div>}
    {notice && <p role="status" className="p-3 bg-green-50 text-green-900">{notice}</p>}

    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
      {[["확인 대기", `${waiting.length}건`], ["다가오는 확정 예약", `${upcoming.length}건`], ["예약 받기", config.open ? ROOMS.filter(r => config.rooms[r.key].open).map(r => r.name).join(" · ") || "객실 모두 중지" : "중지"], ["카드 결제", data.pay ? "받는 중" : "꺼짐"], ["문자 발송", data.smsConfigured ? "설정됨" : "설정 필요"]].map(([k, v]) => <div key={k} className="border rounded-xl p-4"><p className="text-sm">{k}</p><b>{v}</b></div>)}
    </div>
    {data.pay
      ? <p className="p-3 bg-green-50 text-green-900 text-sm">카드 결제를 받고 있습니다. 요금이 모두 정해진 일정은 손님이 토스 결제창에서 결제하면 바로 확정됩니다. 요금이 비어 있는 날짜는 결제 없이 신청으로 받습니다.</p>
      : <div className="p-3 bg-amber-50 text-amber-900 text-sm"><b>카드 결제가 꺼져 있어 모든 예약을 ‘신청 → 확정’으로 받고 있습니다.</b><ul className="list-disc pl-5 mt-1">{payBlocks.map(line => <li key={line}>{line}</li>)}</ul></div>}
    <p className="text-xs text-gray-600">상단 건수·알림은 최근 등록 예약 300건 기준입니다. 달력은 별도로 표시 기간 내 객실을 점유하는 예약을 보여줍니다.</p>
    {unsettled.length > 0 && <p className="p-3 bg-amber-50 text-amber-900 text-sm">결제·환불 확인 중인 예약이 {unsettled.length}건 있습니다. 목록에서 ‘결제 상태 다시 확인’을 눌러 주세요. 확인 중인 날짜는 자동으로 열리지 않습니다.</p>}
    {cancelAsks.length > 0 && <p className="p-3 bg-amber-50 text-amber-900 text-sm">확정 예약 {cancelAsks.length}건에 손님의 취소 요청이 있습니다. 아래 목록에서 ‘취소 요청’ 표시를 확인해 주세요.</p>}

    {!stale && data.calendarBookings ? <div className="hotel-month" aria-labelledby="limen-month-title">
      <div className="hotel-month-heading"><div><p className="hotel-month-eyebrow">LIMEN 운영</p><h2 id="limen-month-title">예약 달력</h2>
        <p>객실별 1박 요금과 예약 상태를 봅니다. 예약 칸은 상세 확인, 빈 칸은 날짜 설정에 사용할 수 있어요.</p></div>
        <div className="hotel-month-nav"><button type="button" aria-label="이전 달" disabled={month === 0} onClick={() => { setCalendarBooking(""); setMonth(m => m - 1); }}>←</button><strong aria-live="polite">{year}년 {mo + 1}월</strong>
          <button type="button" aria-label="다음 달" disabled={month >= 11} onClick={() => { setCalendarBooking(""); setMonth(m => m + 1); }}>→</button><button type="button" disabled={!month} onClick={() => { setCalendarBooking(""); setMonth(0); }}>이번 달</button></div>
      </div>
      <div className="hotel-month-scroll" role="region" tabIndex={0} aria-label="리멘 예약 달력, 좌우로 이동">
        <table className="hotel-month-grid" aria-label={`${year}년 ${mo + 1}월 리멘 예약 달력`}>
          <colgroup><col className="hotel-month-room-col" />{monthDays.map(day => <col key={day} className="hotel-month-day-col" />)}</colgroup>
          <thead><tr><th scope="col" className="hotel-month-room">객실 / 날짜</th>{monthDays.map(day => <th scope="col" key={day} data-today={day === data.today} data-weekend={weekdayOf(day) % 6 === 0} aria-current={day === data.today ? "date" : undefined}>{Number(day.slice(8))}<small>{WEEK[weekdayOf(day)]}</small></th>)}</tr></thead>
          <tbody>{ROOMS.map(room => <tr className="hotel-month-rate" key={room.key}><th scope="row" className="hotel-month-room">{room.name} 1박 요금</th>{monthDays.map(day => {
            const rate = data.chart[room.key]?.[day], value = rate?.price;
            const desc = rate?.season ? SEASON_NAME[rate.season] : rate?.rate === "saturday" && weekdayOf(day) !== 6 ? "공휴일 전날 · 토요일 요금" : "";
            return <td key={day} data-season={rate?.season} title={[value == null ? "요금 미정" : won(value), desc, rate?.rate === "custom" ? "지정 요금" : ""].filter(Boolean).join(" · ")}>{value == null ? "—" : man(value)}{rate?.rate === "custom" ? "*" : ""}</td>;
          })}</tr>)}</tbody>
          <tbody>{ROOMS.map(room => <tr key={room.key}><th scope="row" className="hotel-month-room">{room.name}{(!data.config.open || !data.config.rooms[room.key].open) && <small className="block font-normal">판매 중지</small>}</th>{monthDays.map((day, index) => {
            const info = dayInfo[room.key].get(day), booking = info?.booking;
            const selected = targets.includes(room.key) && !!range.start && day >= range.start && day <= rangeEnd;
            const cancelRequested = !!booking && hasCancelRequest(booking);
            const tone = cancelRequested ? "cancel-requested" : booking?.status ?? (info?.row?.closed ? "closed" : "empty");
            const label = booking ? calendarStatus(booking) : info?.row?.closed ? "운영 차단" : "등록된 예약 표시 없음";
            const title = [room.name, day, booking?.guest_name, label, info?.row?.note].filter(Boolean).join(" · ");
            const leading = !booking || index === 0 || dayInfo[room.key].get(monthDays[index - 1])?.booking?.id !== booking.id;
            return <td key={day} data-today={day === data.today}><button type="button" className="hotel-month-cell" aria-label={title} title={title} data-tone={tone === "confirming" ? "pending" : tone} aria-pressed={booking ? booking.id === calendarBooking : selected} onClick={() => {
              if (booking) { setRange({ start: "", end: "" }); setCalendarBooking(booking.id); }
              else { setCalendarBooking(""); pickCell(room.key, day); }
            }}>{cancelRequested ? <span aria-hidden="true" className="block whitespace-nowrap">취소<br />요청</span> : <span className="block truncate px-0.5">{booking ? (leading ? booking.guest_name || booking.code : "·") : info?.row?.closed ? "차단" : ""}</span>}</button></td>;
          })}</tr>)}</tbody>
        </table>
      </div>
      <p className="hotel-month-key"><span data-tone="confirmed">예약 확정</span><span data-tone="cancel-requested">{CANCEL_REQUEST_LABEL}</span><span data-tone="requested">확인 대기</span><span data-tone="pending">결제 대기·확인 중</span><span data-tone="cancelling">환불 확인 중</span><span data-tone="closed">운영 차단</span></p>
      <p className="hotel-month-note">요금 단위 만원 · * 날짜별 지정 요금 · 해당 날짜의 객실 예약을 표시합니다. 외부 달력은 포함하지 않습니다. 빈 칸이 판매 가능을 뜻하지는 않습니다.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <p role="status">{selectionLabel ? <strong>설정 대상: {selectionLabel}</strong> : "날짜 설정 대상 없음"}</p>
        {range.start && <button type="button" className="underline" onClick={() => setRange({ start: "", end: "" })}>날짜 선택 지우기</button>}
        <a className="underline" href="#limen-date-settings">날짜별 설정으로 이동</a>
      </div>
      {selectedBooking && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm" role="status"><strong>{selectedBooking.guest_name || selectedBooking.code} · {ROOM_NAME[selectedBooking.room]}</strong><span>{selectedBooking.check_in} → {selectedBooking.check_out} · {calendarStatus(selectedBooking)}</span><button type="button" className="underline" onClick={() => {
        setFilter("all");
        requestAnimationFrame(() => {
          const row = document.getElementById(`limen-booking-${selectedBooking.id}`);
          row?.focus({ preventScroll: true });
          row?.scrollIntoView({ block: "center" });
        });
      }}>예약 목록에서 열기</button></div>}
    </div> : <section className="border rounded-xl p-5" aria-label="예약 달력"><h2 className="font-bold text-lg">예약 달력</h2><p>현재 예약 달력을 표시할 수 없습니다.</p>{!stale && <button type="button" className="underline" disabled={busy} onClick={refresh}>달력 새로고침</button>}</section>}
    <section className="border rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-lg">예약 목록 · 처리</h2>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {([["requested", `확인 대기 ${waiting.length}`], ["confirmed", "확정"], ["all", "전체"]] as const).map(([key, label]) => <button key={key} type="button" onClick={() => setFilter(key)} className={`px-3 py-1.5 rounded-full border ${filter === key ? "bg-gray-900 text-white border-gray-900" : ""}`}>{label}</button>)}
          <button type="button" disabled={busy} onClick={refresh}>새로고침 ↻</button>
        </div>
      </div>
      {showOlderBooking && <p className="text-sm text-gray-600 mt-2">달력에서 선택한 이전 예약을 목록 맨 위에 표시합니다.</p>}
      <p className="text-sm text-gray-600 my-2">카드로 결제한 예약은 결제와 동시에 확정됩니다. 취소할 때는 ‘환불 취소’로 환불 금액을 정해 주세요. 결제 없이 들어온 신청은 그 객실의 날짜가 바로 마감으로 표시되고, 확정하면 유지되며 거절·취소하면 다시 열립니다.</p>
      <label className="flex items-center gap-2 text-sm my-3"><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />처리 결과를 손님에게 문자로 알리기{!data.smsConfigured && <span className="text-gray-500">(문자 설정이 없어 발송되지 않습니다)</span>}</label>
      <div className="overflow-auto">
        <table className="w-full text-sm whitespace-nowrap">
          <thead><tr>{["예약번호", "객실", "입실 → 퇴실", "예약자", "인원", "요금·결제", "상태", "처리"].map(t => <th className="p-2 text-left" key={t}>{t}</th>)}</tr></thead>
          <tbody>
            {shown.map(b => <tr className="border-t align-top" key={b.id} id={`limen-booking-${b.id}`} tabIndex={-1}>
              <td className="p-2"><b>{b.code}</b><br /><span className="text-gray-500">{stamp(b.created_at)} 신청</span></td>
              <td className="p-2"><b>{ROOM_NAME[b.room] || b.room}</b></td>
              <td className="p-2">{b.check_in} → {b.check_out}<br /><span className="text-gray-500">{nightsOf(b)}박</span></td>
              <td className="p-2">{b.guest_name}<br />{b.guest_phone ? <a className="underline" href={`tel:${b.guest_phone}`}>{b.guest_phone}</a> : <span className="text-gray-500">연락처 없음</span>}
                {b.memo && <p className="max-w-xs whitespace-pre-wrap text-gray-600 mt-1">요청: {b.memo}</p>}
                {b.admin_note && <p className="max-w-xs whitespace-pre-wrap text-gray-500 mt-1">메모: {b.admin_note}</p>}</td>
              <td className="p-2">{b.guests}명</td>
              <td className="p-2">{b.amount !== null
                ? <>{b.paid_at ? <b>카드 결제 {won(b.amount)}</b> : <span className="text-gray-600">결제 예정 {won(b.amount)}</span>}
                  {b.refund_amount !== null && <span className="block text-gray-600">환불 {won(b.refund_amount)}{b.cancel_reason ? ` · ${b.cancel_reason}` : ""}</span>}
                  {b.refund && b.cancel_requested && <span className="block text-red-700">규정상 환불 {won(b.refund.refund)}<span className="block text-xs text-gray-600">{b.refund.basis}</span></span>}
                  {b.receipt_url && <a className="block underline" href={b.receipt_url} target="_blank" rel="noopener noreferrer">영수증 ↗</a>}
                  {b.estimate?.refundTerms && <details className="mt-1"><summary className="cursor-pointer text-gray-600">동의한 환불 규정</summary><p className="max-w-sm whitespace-pre-wrap text-gray-600 mt-1">{b.estimate.refundTerms}</p></details>}</>
                : typeof b.estimate?.total === "number" ? <>예상 {won(b.estimate.total)}<span className="block text-gray-500">결제 없음</span></> : "요금 미설정"}</td>
              <td className="p-2"><span className={`inline-block px-2 py-1 rounded-full text-xs font-bold ${TONE[b.status]}`}>{STATUS[b.status]}</span>{b.cancel_requested && <span className="block mt-1 text-xs font-bold text-red-700">취소 요청</span>}</td>
              <td className="p-2 space-x-2">
                {b.status === "requested" && <><button type="button" disabled={locked} className="bg-green-800 text-white px-3 py-1.5 rounded" onClick={() => decide(b, "confirm")}>확정</button><button type="button" disabled={locked} className="border px-3 py-1.5 rounded" onClick={() => decide(b, "decline")}>거절</button></>}
                {b.status === "confirmed" && (b.paid_at
                  ? <button type="button" disabled={locked} className="border border-red-300 text-red-800 px-3 py-1.5 rounded" onClick={() => refund(b)}>환불 취소</button>
                  : <button type="button" disabled={locked} className="border border-red-300 text-red-800 px-3 py-1.5 rounded" onClick={() => decide(b, "cancel")}>예약 취소</button>)}
                {(b.status === "confirming" || b.status === "cancelling") && <button type="button" disabled={locked} className="border px-3 py-1.5 rounded" onClick={() => void post({ action: "reconcile", id: b.id }, "결제 기록을 다시 확인했습니다.")}>결제 상태 다시 확인</button>}
              </td>
            </tr>)}
          </tbody>
        </table>
        {!shown.length && <p className="py-6 text-center text-gray-500">{filter === "requested" ? "확인을 기다리는 신청이 없습니다." : "해당하는 예약이 없습니다."}</p>}
      </div>
    </section>

    <section id="limen-date-settings" className="border rounded-xl p-5 space-y-4 scroll-mt-24" aria-label="날짜별 설정">
      <h2 className="font-bold text-lg">날짜별 설정</h2>
      <p className="text-sm font-semibold">{selectionLabel ? "설정 대상: " + selectionLabel : "객실과 날짜를 새로 선택해야 설정을 저장할 수 있습니다."}</p>
      <p className="text-sm text-gray-600">달력에서 시작일과 종료일을 고르거나 직접 입력하세요. 전화·타 플랫폼 예약일은 직접 차단할 수 있습니다.</p>
      {holidaysShort && <p className="p-3 bg-amber-50 text-amber-900 text-sm">공휴일 표가 {data.holidaysUntil}까지만 준비되어 있습니다. 그 뒤의 설·추석 연휴와 공휴일 전날은 자동으로 잡히지 않으니, 아래에서 날짜를 골라 시즌을 지정해 주세요.</p>}
      <fieldset disabled={locked} className="grid sm:grid-cols-4 gap-3 items-end">
        <div className="text-sm">적용할 객실
          <div className="flex gap-4 mt-2">{ROOMS.map(room => <label key={room.key} className="flex items-center gap-2"><input type="checkbox" checked={targets.includes(room.key)} onChange={e => setTargets(list => (e.target.checked ? [...list, room.key] : list.filter(k => k !== room.key)))} />{room.name}</label>)}</div>
        </div>
        <label className="text-sm">시작일<input className={input} type="date" value={range.start} onChange={e => { setCalendarBooking(""); setRange(r => ({ ...r, start: e.target.value })); }} /></label>
        <label className="text-sm">종료일 (포함)<input className={input} type="date" value={range.end} min={range.start} onChange={e => { setCalendarBooking(""); setRange(r => ({ ...r, end: e.target.value })); }} /></label>
        <label className="text-sm">메모 <span className="text-gray-500">(선택 · 닫을 때 함께 저장)</span><input className={input} maxLength={80} value={dayNote} onChange={e => setDayNote(e.target.value)} placeholder="예: 타 플랫폼 예약" /></label>
      </fieldset>
      <div className="grid gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><b className="w-20">예약</b>
          <button type="button" disabled={!ready} className="bg-gray-900 text-white px-3 py-2 rounded disabled:opacity-40" onClick={() => days({ closed: true, note: dayNote }, "선택한 날짜를 닫았습니다.")}>예약 닫기</button>
          <button type="button" disabled={!ready} className={action} onClick={() => days({ closed: false }, "선택한 날짜를 다시 열었습니다.")}>다시 열기</button>
        </div>
        <div className="flex flex-wrap items-center gap-2"><b className="w-20">시즌</b>
          <button type="button" disabled={!ready} className={action} onClick={() => days({ season: "shoulder" }, "준성수기로 지정했습니다.")}>준성수기로 지정</button>
          <button type="button" disabled={!ready} className={action} onClick={() => days({ season: "peak" }, "극성수기로 지정했습니다.")}>극성수기로 지정</button>
          <button type="button" disabled={!ready} className={action} onClick={() => days({ season: "normal" }, "평시 요금으로 고정했습니다.")}>평시로 고정</button>
          <button type="button" disabled={!ready} className={action} onClick={() => days({ season: "" }, "시즌 지정을 풀었습니다. 시즌 달력을 따릅니다.")}>지정 풀기 (자동)</button>
          <span className="text-gray-500">지정한 날은 시즌 달력보다 먼저 적용됩니다.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2"><b className="w-20">그날만의 요금</b>
          <input className="border p-2 rounded w-40" type="number" min={1} value={dayPrice} onChange={e => setDayPrice(e.target.value)} placeholder="1박 요금 (원)" aria-label="그날만의 1박 요금" />
          <button type="button" disabled={!ready || dayPrice === ""} className={action} onClick={() => days({ price: Number(dayPrice) }, "선택한 날짜의 요금을 지정했습니다.")}>이 요금으로 지정</button>
          <button type="button" disabled={!ready} className={action} onClick={() => days({ price: null }, "지정 요금을 지웠습니다. 요금표를 따릅니다.")}>지정 요금 지우기</button>
          <span className="text-gray-500">프로모션·공동구매 요금처럼 요금표와 다른 날에 씁니다.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2"><b className="w-20">초기화</b>
          <button type="button" disabled={!ready} className={action} onClick={() => days({ clear: true }, "선택한 날짜를 기본(시즌 달력과 요금표)으로 되돌렸습니다.")}>닫기·시즌·지정 요금 모두 지우기</button>
        </div>
      </div>
    </section>

    <form className="border rounded-xl p-5 space-y-4" onSubmit={async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget, f = new FormData(form);
      if (await post({ action: "create", room: f.get("room"), checkIn: f.get("checkIn"), checkOut: f.get("checkOut"), guests: Number(f.get("guests")), guestName: f.get("guestName"), guestPhone: f.get("guestPhone"), memo: f.get("memo") }, "예약을 등록했습니다.")) form.reset();
    }}>
      <h2 className="font-bold text-lg">3. 예약 직접 등록</h2>
      <p className="text-sm text-gray-600">전화·다른 채널로 받은 예약을 넣으면 바로 확정으로 등록되고 그 객실의 날짜가 마감됩니다.</p>
      <fieldset disabled={locked} className="grid sm:grid-cols-4 gap-3">
        <label className="text-sm">객실<select className={input} name="room" defaultValue="two" required>{ROOMS.map(room => <option key={room.key} value={room.key}>{room.name} (최대 {config.rooms[room.key].guests}인)</option>)}</select></label>
        <label className="text-sm">입실일<input className={input} name="checkIn" type="date" required /></label>
        <label className="text-sm">퇴실일<input className={input} name="checkOut" type="date" required /></label>
        <label className="text-sm">인원<input className={input} name="guests" type="number" min={1} max={20} defaultValue={2} required /></label>
        <label className="text-sm">예약자 이름<input className={input} name="guestName" maxLength={40} required /></label>
        <label className="text-sm">휴대폰 번호 <span className="text-gray-500">(선택)</span><input className={input} name="guestPhone" inputMode="tel" placeholder="01012345678" /></label>
        <label className="text-sm sm:col-span-2">메모 <span className="text-gray-500">(선택)</span><input className={input} name="memo" maxLength={300} /></label>
      </fieldset>
      <button disabled={locked} className="bg-gray-900 text-white px-4 py-2 rounded">예약 등록</button>
    </form>

    <form className="border rounded-xl p-5 space-y-4" onSubmit={e => { e.preventDefault(); void post({ action: "config", config }, "기본 설정을 저장했습니다. 손님 화면에 바로 반영됩니다."); }}>
      <h2 className="font-bold text-lg">4. 객실 요금표 · 기본 설정</h2>
      <p className="text-sm text-gray-600">요금표는 손님 화면의 ‘객실과 요금’과 달력에 그대로 표시됩니다. 요금 칸을 비우면 그 요일·시즌은 요금 없이 신청으로만 받습니다. 주소·시간처럼 비워 둔 항목은 ‘예약 확정 시 안내’로 표시됩니다.</p>
      <fieldset disabled={locked} className="space-y-4">
        <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={config.open} onChange={e => field("open", e.target.checked)} />예약 받기 <span className="font-normal text-sm text-gray-600">(끄면 두 객실 모두 예약을 받지 않습니다)</span></label>
        <div className="overflow-x-auto">
          <table className="w-full text-sm whitespace-nowrap">
            <thead><tr><th className="p-2 text-left">객실</th><th className="p-2 text-left">예약 받기</th><th className="p-2 text-left">최대 인원</th>{RATES.map(rate => <th key={rate.key} className="p-2 text-left">{rate.label} (원)</th>)}</tr></thead>
            <tbody>
              {ROOMS.map(room => <tr key={room.key} className="border-t">
                <th className="p-2 text-left">{room.name}</th>
                <td className="p-2"><input type="checkbox" aria-label={`${room.name} 예약 받기`} checked={config.rooms[room.key].open} onChange={e => roomField(room.key, "open", e.target.checked)} /></td>
                <td className="p-2"><input className="border p-2 rounded w-20" type="number" min={1} max={20} aria-label={`${room.name} 최대 인원`} value={config.rooms[room.key].guests} onChange={e => roomField(room.key, "guests", Number(e.target.value))} /></td>
                {RATES.map(rate => <td key={rate.key} className="p-2"><input className="border p-2 rounded w-28" type="number" min={1} aria-label={`${room.name} ${rate.label} 요금`} value={config.rooms[room.key][rate.key] ?? ""} onChange={e => roomField(room.key, rate.key, e.target.value === "" ? null : Number(e.target.value))} placeholder="비움" /></td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-gray-600">기준 인원이 곧 최대 인원이며 인원 추가는 받지 않습니다.</p>
        <div className="border rounded-lg p-4 space-y-2 bg-gray-50">
          <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={config.autoSeasons} onChange={e => field("autoSeasons", e.target.checked)} />성수기·공휴일 자동 적용 <span className="font-normal text-sm text-gray-600">(끄면 블럭표에서 지정한 날에만 시즌 요금을 받습니다)</span></label>
          <ul className="text-sm text-gray-600 list-disc pl-5">{data.seasonGuide.map(line => <li key={line.key}><b>{line.label}</b> {line.text}</li>)}</ul>
          <p className="text-sm text-gray-600">다른 숙소들의 시즌 기간과 공정거래위원회 기준(여름 성수기 7.15–8.24)을 따라 정한 달력입니다. 특정 날짜만 바꾸려면 위 ‘블럭표’에서 그 날짜에 시즌이나 요금을 지정하세요.</p>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="text-sm">체크인 시간<input className={input} type="time" value={config.checkInTime} onChange={e => field("checkInTime", e.target.value)} /></label>
          <label className="text-sm">체크아웃 시간<input className={input} type="time" value={config.checkOutTime} onChange={e => field("checkOutTime", e.target.value)} /></label>
          <label className="text-sm">신청·결제 알림 받을 휴대폰<input className={input} inputMode="tel" value={config.notifyPhone} onChange={e => field("notifyPhone", e.target.value)} placeholder="01012345678" /></label>
          <label className="text-sm">예약 준비일 <span className="text-gray-500">(0 = 당일 가능)</span><input className={input} type="number" min={0} max={60} value={config.minLeadDays} onChange={e => field("minLeadDays", Number(e.target.value))} /></label>
          <label className="text-sm">최대 숙박일<input className={input} type="number" min={1} max={30} value={config.maxNights} onChange={e => field("maxNights", Number(e.target.value))} /></label>
          <label className="text-sm">달력 공개 기간 (일)<input className={input} type="number" min={14} max={365} value={config.windowDays} onChange={e => field("windowDays", Number(e.target.value))} /></label>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm">주소 <span className="text-gray-500">(공개됩니다)</span><input className={input} maxLength={120} value={config.address} onChange={e => field("address", e.target.value)} placeholder="비우면 ‘상세 주소는 예약 확정 후 안내’" /></label>
          <label className="text-sm">지도 링크<input className={input} type="url" maxLength={300} value={config.mapUrl} onChange={e => field("mapUrl", e.target.value)} placeholder="https://naver.me/…" /></label>
          <label className="text-sm">오시는 길 한 줄<input className={input} maxLength={80} value={config.walkNote} onChange={e => field("walkNote", e.target.value)} placeholder="예: 홍대입구역 3번 출구에서 걸어서 8분" /></label>
          <label className="text-sm">주차 안내<input className={input} maxLength={80} value={config.parkingNote} onChange={e => field("parkingNote", e.target.value)} placeholder="예: 주차 불가 · 인근 공영주차장 이용" /></label>
        </div>
        <div className="border rounded-lg p-4 space-y-3 bg-gray-50">
          <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={config.payOnline} onChange={e => field("payOnline", e.target.checked)} />카드 결제 받기 <span className="font-normal text-sm text-gray-600">(블랜드픽과 같은 토스 결제 · 결제 즉시 예약 확정)</span></label>
          <p className="text-sm text-gray-600">요금이 모두 정해진 일정만 카드로 결제받습니다. 손님은 결제 전에 아래 취소·환불 규정에 동의하고, 동의한 내용은 예약마다 그대로 저장됩니다. 기본값은 공정거래위원회 「소비자분쟁해결기준(숙박업)」을 옮긴 표준 규정이며, 표준 규정에 동의한 예약은 ‘환불 취소’를 누를 때 규정대로 계산한 환불 금액이 미리 채워집니다. 글을 고치면 그 뒤 예약부터 적용되고 금액은 직접 계산해야 합니다. 비워서 저장하면 표준 규정으로 돌아갑니다.</p>
          <label className="block text-sm">취소·환불 규정 <span className="text-gray-500">(손님 화면에 그대로 표시됩니다)</span>
            <textarea className={`${input} min-h-44`} maxLength={4000} value={config.refundTerms} onChange={e => field("refundTerms", e.target.value)} placeholder={"예: 이용일 7일 전까지 전액 환불\n예: 이용일 3~6일 전 50% 환불\n예: 이용일 2일 전부터 환불 불가"} /></label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="border px-3 py-1.5 rounded text-sm bg-white" disabled={config.refundTerms === data.standardRefundTerms} onClick={() => { if (!config.refundTerms.trim() || window.confirm("지금 적힌 규정을 지우고 표준 규정(공정위 기준)으로 되돌릴까요?")) field("refundTerms", data.standardRefundTerms); }}>표준 규정으로 되돌리기</button>
            <button type="button" className="border px-3 py-1.5 rounded text-sm bg-white" onClick={() => { if (!config.refundTerms.trim() || window.confirm("지금 적힌 규정을 지우고 단궁 예약의 환불 규정으로 바꿀까요? 불러온 뒤 LIMEN에 맞게 고쳐서 저장하세요.")) field("refundTerms", data.refundTemplate); }}>단궁 예약의 환불 규정 불러오기</button>
            {config.refundTerms === data.standardRefundTerms && <span className="text-sm text-gray-600">지금 표준 규정을 쓰고 있습니다.</span>}
          </div>
        </div>
        <label className="block text-sm">예약 영역 공지 한 줄<input className={input} maxLength={200} value={config.notice} onChange={e => field("notice", e.target.value)} /></label>
        <label className="block text-sm">이용 안내 <span className="text-gray-500">(한 줄에 하나씩 · 손님 화면 ‘머무는 동안 지켜 주세요’에 표시)</span><textarea className={`${input} min-h-28`} maxLength={2000} value={config.rules} onChange={e => field("rules", e.target.value)} placeholder={"예: 실내 전 구역 금연\n예: 밤 10시 이후에는 조용히"} /></label>
      </fieldset>
      <button disabled={locked} className="bg-gray-900 text-white px-4 py-2 rounded">기본 설정 저장</button>
    </form>

    <details className="border rounded-xl p-5">
      <summary className="font-bold cursor-pointer">최근 처리 기록 ({data.events.length})</summary>
      <ul className="mt-3 space-y-1 text-sm">
        {data.events.map(e => <li key={e.id} className="flex flex-wrap gap-x-3 border-t py-1.5"><span className="text-gray-500">{stamp(e.created_at)}</span><b>{EVENT[e.action] || e.action}</b>{e.code && <span>{e.code}</span>}{e.detail?.kind && <span className="text-gray-500">{e.detail.kind.startsWith("operator") ? "운영자에게" : "손님에게"}</span>}{e.detail?.note && <span className="text-gray-600">메모: {e.detail.note}</span>}{typeof e.detail?.amount === "number" && <span className="text-gray-600">{won(e.detail.amount)}</span>}{typeof e.detail?.refundAmount === "number" && <span className="text-gray-600">환불 {won(e.detail.refundAmount)}</span>}{e.detail?.reason && <span className="text-gray-600">사유: {e.detail.reason}</span>}</li>)}
      </ul>
    </details>
  </div>;
}
