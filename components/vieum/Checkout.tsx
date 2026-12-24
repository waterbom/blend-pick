"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { commerceParams, fbqTrack } from "@/lib/analytics";
import { FREE_CANCEL_HOURS, isWeekendNight, refundSchedule } from "@/lib/limen-policy.cjs";
import { Consent, TERMS_CHANGED_NOTICE, TERMS_UNAVAILABLE_NOTICE, useStay } from "@/components/limen/Booking";
import { KAKAO_URL, srcSet, type Photo } from "@/components/limen/content";
import { openStayPayment, stayPaymentError } from "@/components/limen/payment";
import { SEASON, shortDate, stayApi, won, type StayBooking, type StayOrder } from "@/components/limen/stay";

// 예약·결제 페이지 — 달력에서 고른 일정(주소의 in·out·guests)을 받아 한 화면에서 확인하고 결제한다.
//  · 서버와 결제 과정은 LIMEN 과 같다: 금액·규정 재확인 → 날짜 15분 잡기 → 토스 결제창 → 결과 화면에서 승인.
//  · LIMEN 의 예약 창과 다른 점: 1박별 요금과 환불되는 날짜를 결제 전에 보여 주고, 결제를 취소해도 적은 내용이 남는다.
//  · 요금이 정해지지 않은 일정은 결제 없이 신청만 받는다. 어느 쪽인지는 서버가 정한다.
type Phase = "form" | "paying" | "done";

export default function Checkout({ brand, photo, photoAlt, standardTerms }: { brand: string; photo: Photo; photoAlt: string; standardTerms: string }) {
  const { site, calendar, config, loadError, refresh, room, roomOpen, checkIn, checkOut, guests, nights, quote, pick, payNow, clientKey, termsRevision, seasonOf } = useStay();
  const router = useRouter();
  const requestId = useRef(""), sending = useRef(false), held = useRef<{ orderId: string; checkIn: string; checkOut: string } | null>(null), errorBox = useRef<HTMLParagraphElement>(null);
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [memo, setMemo] = useState(""), [agree, setAgree] = useState(false);
  const [acceptedTermsRevision, setAcceptedTermsRevision] = useState<number | null>(null);
  const [code, setCode] = useState(""), [sent, setSent] = useState(false), [verified, setVerified] = useState(""), [notice, setNotice] = useState(""), [error, setError] = useState("");
  const [busy, setBusy] = useState(false), [phase, setPhase] = useState<Phase>("form"), [done, setDone] = useState<StayBooking | null>(null), [copied, setCopied] = useState(false);
  const [unpaid, setUnpaid] = useState<StayOrder | null>(null);
  const digits = phone.replace(/[^0-9]/g, ""), needVerify = !!calendar?.phoneVerify, isVerified = !needVerify || verified === digits;
  const termsKey = calendar?.termsKey, acceptedTermsKey = acceptedTermsRevision === termsRevision ? termsKey : undefined;
  const termsChanged = acceptedTermsRevision !== null && acceptedTermsRevision !== termsRevision;
  const total = typeof quote?.total === "number" ? quote.total : null;
  const back = `${site.path}${nights ? `?${new URLSearchParams({ in: checkIn, out: checkOut, guests: String(guests) })}` : ""}#reserve`;

  // 표준 환불 규정일 때만 날짜로 풀어 보여 준다 (규정을 따로 쓴 숙소는 글 그대로)
  const refunds = useMemo(() => {
    if (!calendar || !nights || config.refundTerms !== standardTerms) return [];
    return refundSchedule({ checkIn, high: !!seasonOf(checkIn), weekend: isWeekendNight(checkIn) }, calendar.today);
  }, [calendar, nights, config.refundTerms, standardTerms, checkIn, seasonOf]);

  // 휴대폰에서 결제창으로 넘어갔다가 '뒤로'로 돌아오면 잡아 둔 날짜를 돌려주고 같은 일정으로 다시 결제할 수 있게 한다
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const order = held.current;
      held.current = null; sending.current = false; requestId.current = "";
      void (order ? stayApi<StayOrder>({ action: "abandon", orderId: order.orderId }, site.api).then(result => {
        if (result.booking.status !== "expired") { router.push(`${site.path}/result?orderId=${encodeURIComponent(order.orderId)}`); return; }
        pick(order.checkIn, order.checkOut);
      }).catch(() => {}) : Promise.resolve()).then(() => { setBusy(false); setPhase("form"); return refresh(); });
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [pick, refresh, router, site]);
  useEffect(() => { if (error) errorBox.current?.scrollIntoView({ block: "center" }); }, [error]);

  // 새로고침 등으로 결제창을 벗어난 경우: 이 브라우저가 잡아 둔 예약 때문에 날짜가 막혀 보인다 — 마감이 아니라 이어서 결제하도록 안내한다
  const blocked = !!calendar && roomOpen && !nights && phase === "form";
  useEffect(() => {
    if (!blocked) return;
    let id = "", stale = false;
    try { id = sessionStorage.getItem(`${site.key}-last-order`) || ""; } catch { /* 저장소 없이도 동작 */ }
    if (id) fetch(`${site.api}?order=${encodeURIComponent(id)}`, { cache: "no-store" }).then(async response => {
      if (!response.ok) return;
      const order: StayOrder = await response.json();
      if (!stale && order.booking.status === "pending") setUnpaid(order);
    }).catch(() => {});
    return () => { stale = true; };
  }, [blocked, site]);
  // 잡아 둔 예약을 정리하고 같은 일정을 다시 고른다 (그사이 결제가 끝났다면 결과 화면으로 간다)
  async function resume() {
    if (!unpaid) return;
    setBusy(true); setUnpaid(null);
    try {
      const { booking } = await stayApi<StayOrder>({ action: "abandon", orderId: unpaid.orderId }, site.api);
      if (booking.status !== "expired") { router.push(`${site.path}/result?orderId=${encodeURIComponent(unpaid.orderId)}`); return; }
      pick(booking.checkIn, booking.checkOut);
    } catch { /* 정리하지 못해도 15분 뒤 날짜가 저절로 열린다 */ }
    await refresh();
    setBusy(false);
  }

  async function verify(action: "send" | "confirm") {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(action === "send" ? "/api/verify/phone" : "/api/verify/phone/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: digits, code }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || "인증을 진행하지 못했어요.");
      if (action === "confirm") setVerified(digits); else setSent(true);
      setNotice(action === "send" ? "인증번호를 보냈어요. 문자를 확인해 주세요." : "휴대폰 인증이 끝났어요.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending.current || !nights) return;
    if (!isVerified) { setError("휴대폰 인증을 먼저 완료해 주세요."); return; }
    if (payNow && !acceptedTermsKey) { setError(!termsKey ? TERMS_UNAVAILABLE_NOTICE : termsChanged ? TERMS_CHANGED_NOTICE : "취소·환불 규정을 확인하고 동의해 주세요."); return; }
    if (!agree) { setError("개인정보 수집·이용에 동의해 주세요."); return; }
    sending.current = true; setBusy(true); setError("");
    try {
      requestId.current ||= crypto.randomUUID();
      const guest = { requestId: requestId.current, room, checkIn, checkOut, guests, guestName: name, guestPhone: digits, memo, agreed: agree };
      if (!payNow || total === null) {
        const booking = await stayApi({ action: "request", ...guest }, site.api);
        setDone(booking); setPhase("done"); window.scrollTo(0, 0);
        fbqTrack("Lead", { content_name: `${site.name} 예약 신청`, content_ids: [`hotel-${site.key}`], value: booking.estimate?.total ?? 0, currency: "KRW" });
        return;
      }
      // 1) 서버가 금액·규정을 다시 확인하고 날짜를 15분 동안 잡는다
      const order = await stayApi<StayOrder>({ action: "reserve", ...guest, agreedTerms: true, amount: total, termsKey: acceptedTermsKey }, site.api);
      if (!order.payable || typeof order.amount !== "number") { router.push(`${site.path}/result?orderId=${encodeURIComponent(order.orderId)}`); return; }
      held.current = { orderId: order.orderId, checkIn, checkOut };
      try { sessionStorage.setItem(`${site.key}-last-order`, order.orderId); } catch { /* 저장소를 못 써도 결제는 진행된다 */ }
      fbqTrack("InitiateCheckout", commerceParams([{ id: `hotel-${site.key}`, quantity: 1, price: order.amount }]));
      // 2) 블랜드픽과 같은 토스 결제창을 연다. 결제가 끝나면 결과 화면으로 이동해 서버에서 승인한다
      setPhase("paying");
      await openStayPayment({ site, clientKey, orderId: order.orderId, amount: order.amount, room, checkIn, checkOut, name, phone: digits });
    } catch (err) {
      const order = held.current;
      held.current = null; requestId.current = ""; setPhase("form");
      if (order) {
        // 결제창을 닫았거나 열지 못함 — 승인된 결제가 없으므로 날짜를 바로 돌려주고, 같은 일정과 적은 내용은 그대로 둔다
        await stayApi<StayOrder>({ action: "abandon", orderId: order.orderId }, site.api).catch(() => {});
        pick(order.checkIn, order.checkOut);
        setError(stayPaymentError(err));
      } else setError((err as Error).message);
      await refresh();
    } finally {
      sending.current = false; setBusy(false);
    }
  }

  const head = <header className="vm-co-head">
    <Link className="lm-wordmark" href={site.path} aria-label={`${site.name} 페이지로 돌아가기`}>{brand}</Link>
    {phase === "form" && <a href={back}>← 날짜 바꾸기</a>}
  </header>;

  if (phase === "done" && done) return <main className="lm-result">
    <Link className="lm-result-brand" href={site.path}>{site.name}</Link>
    <div className="lm-result-card">
      <svg className="lm-done-mark" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" /><path d="m20 33 9 9 16-19" /></svg>
      <h1>예약 신청이 접수됐어요</h1>
      <p>일정을 확인한 뒤 확정 여부와 결제 방법을 문자로 안내드릴게요. 아직 예약이 확정된 것은 아니에요.</p>
      <div className="lm-done-code"><small>예약번호</small><strong>{done.code}</strong>
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(done.code).then(() => setCopied(true)).catch(() => {}); }}>{copied ? "복사했어요" : "번호 복사"}</button></div>
      <dl><div><dt>일정</dt><dd>{shortDate(done.checkIn)} → {shortDate(done.checkOut)} · {done.nights}박</dd></div><div><dt>인원</dt><dd>{done.guests}명</dd></div>
        {typeof done.estimate?.total === "number" && <div><dt>예상 숙박요금</dt><dd>{won(done.estimate.total)}</dd></div>}</dl>
      <p className="lm-done-note">예약번호와 휴대폰 번호로 ‘예약 조회’에서 언제든 확인하고 취소할 수 있어요.</p>
      <div className="lm-result-actions"><a className="lm-btn lm-btn-dark lm-btn-block" href={site.path}>{site.backLabel}</a></div>
    </div>
  </main>;

  if (phase === "paying") return <main className="lm-result">
    <div className="lm-result-card" role="status"><span className="lm-result-spin" aria-hidden="true" /><h1>결제창에서 결제를 진행해 주세요</h1><p>날짜를 15분 동안 잡아 두었어요. 결제창을 닫으면 적어 둔 내용으로 돌아옵니다.</p></div>
  </main>;

  if (!calendar || !roomOpen || !nights) return <>{head}<main className="lm-result vm-co-empty">
    <div className="lm-result-card" aria-live="polite">
      {!calendar && !loadError ? <><span className="lm-result-spin" aria-hidden="true" /><h1>일정을 확인하고 있어요</h1></>
        : <>
          <h1>{unpaid ? "결제를 마치지 않은 예약이 있어요" : !calendar ? "달력을 불러오지 못했어요" : !roomOpen ? "지금은 예약을 받지 않고 있어요" : "날짜를 다시 골라 주세요"}</h1>
          <p>{unpaid ? `${shortDate(unpaid.booking.checkIn)} → ${shortDate(unpaid.booking.checkOut)} 날짜를 잡아 둔 상태예요. 이어서 결제하려면 아래 버튼을 눌러 주세요.` : !calendar ? "잠시 후 다시 시도해 주세요." : !roomOpen ? (calendar.sale === "before" ? "공동구매 판매가 아직 시작되지 않았어요." : calendar.sale === "ended" ? "공동구매 판매가 끝났어요." : "예약이 열리면 달력에서 날짜를 고를 수 있어요.") : "고르신 날짜가 마감됐거나 일정이 올바르지 않아요."}</p>
          <div className="lm-result-actions">
            {unpaid && <button type="button" className="lm-btn lm-btn-dark lm-btn-block" disabled={busy} onClick={() => void resume()}>이 일정으로 다시 결제하기</button>}
            {!calendar && <button type="button" className="lm-btn lm-btn-dark lm-btn-block" onClick={() => void refresh()}>다시 불러오기</button>}
            <a className="lm-btn lm-btn-line lm-btn-block" href={`${site.path}#reserve`}>달력으로 가기</a>
          </div>
        </>}
    </div>
  </main></>;

  const label = busy ? (payNow ? "결제 준비 중…" : "접수하는 중…") : payNow && total !== null ? `${won(total)} 결제하기` : "예약 신청 보내기";
  return <>
    {head}
    <main className="vm-co">
      <h1 className="lm-h2">{payNow ? "예약 확인과 결제" : "예약 신청"}</h1>
      <form onSubmit={submit}>
        <section className="vm-co-card" aria-labelledby="vm-co-guest">
          <h2 id="vm-co-guest"><span>1</span>누가 머무시나요?</h2>
          <fieldset disabled={busy}>
            <label className="lm-field">예약자 이름<input value={name} onChange={e => setName(e.target.value)} required minLength={2} maxLength={40} autoComplete="name" placeholder="홍길동" /></label>
            <label className="lm-field">휴대폰 번호
              <span className="lm-field-row">
                <input value={phone} onChange={e => { setPhone(e.target.value); setNotice(""); }} required inputMode="tel" autoComplete="tel" placeholder="010-0000-0000" pattern="01[016789][\s\-]?\d{3,4}[\s\-]?\d{4}" />
                {needVerify && <button type="button" className="lm-btn lm-btn-line" disabled={digits.length < 10 || isVerified} onClick={() => void verify("send")}>{isVerified ? "인증 완료" : sent ? "다시 받기" : "인증번호 받기"}</button>}
              </span>
            </label>
            {needVerify && sent && !isVerified && <label className="lm-field">인증번호
              <span className="lm-field-row">
                <input value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="문자로 받은 6자리" />
                <button type="button" className="lm-btn lm-btn-line" disabled={code.length < 4} onClick={() => void verify("confirm")}>확인</button>
              </span>
            </label>}
            {notice && <p className="lm-form-notice" role="status">{notice}</p>}
            <label className="lm-field"><span>요청사항 <small>선택</small></span><textarea value={memo} onChange={e => setMemo(e.target.value)} maxLength={300} rows={3} placeholder="도착 예정 시간, 궁금한 점 등을 적어 주세요." /></label>
          </fieldset>
        </section>

        {payNow && <section className="vm-co-card" aria-labelledby="vm-co-refund">
          <h2 id="vm-co-refund"><span>2</span>취소하면 얼마를 돌려받나요?</h2>
          {refunds.length > 0 && total !== null && <ol className="vm-refund" aria-label="취소하는 날에 따른 환불 금액">
            {refunds.map(step => <li key={step.from} data-level={step.percent === 100 ? "full" : step.percent === 0 ? "none" : undefined}>
              <span>{step.from === step.until ? shortDate(step.from) : `${shortDate(step.from)} ~ ${shortDate(step.until)}`}</span>
              <b>{step.percent === 100 ? "전액 환불" : step.percent === 0 ? "환불 없음" : `${step.percent}% 환불`}</b>
              <em>{won(total - Math.round(total * (100 - step.percent) / 100))}</em>
            </li>)}
          </ol>}
          {refunds.length > 0 && <p className="lm-fine">결제하고 {FREE_CANCEL_HOURS}시간 안에 취소하면 입실일 전까지는 전액 돌려드려요.</p>}
          <div className="lm-consent lm-terms">
            <b>취소·환불 규정 전문</b>
            <p tabIndex={0}>{config.refundTerms}</p>
            <label><input type="checkbox" checked={!!acceptedTermsKey} disabled={!termsKey || busy} onChange={e => setAcceptedTermsRevision(e.target.checked && termsKey ? termsRevision : null)} /><span><b>[필수]</b> 위 취소·환불 규정을 확인했고 동의합니다.</span></label>
            {!termsKey && <div className="lm-form-notice"><span role="status">{TERMS_UNAVAILABLE_NOTICE}</span>{" "}<button type="button" className="lm-btn lm-btn-line" onClick={() => void refresh()}>다시 불러오기</button></div>}
            {termsKey && termsChanged && <div className="lm-form-notice" role="status">{TERMS_CHANGED_NOTICE}</div>}
          </div>
        </section>}

        <section className="vm-co-card" aria-labelledby="vm-co-agree">
          <h2 id="vm-co-agree"><span>{payNow ? 3 : 2}</span>{payNow ? "결제" : "신청"}</h2>
          <Consent checked={agree} onChange={setAgree} />
          {error && <p className="lm-form-error" role="alert" ref={errorBox}>{error}</p>}
          <p className="lm-fine">{payNow ? "토스페이먼츠 결제창에서 카드로 결제해요. 결제가 끝나면 바로 예약이 확정되고 확정 문자를 보내드립니다." : "지금은 결제하지 않아요. 일정 확인 후 확정 문자를 보내드립니다."}</p>
          <div className="vm-co-bar">
            <p><small>{shortDate(checkIn)} → {shortDate(checkOut)} · {guests}명</small><b>{total !== null ? won(total) : "요금 확인 후 안내"}</b></p>
            <button type="submit" className="lm-btn lm-btn-dark" disabled={busy}>{label}</button>
          </div>
        </section>
      </form>

      <aside className="vm-co-side" aria-label="예약 내용">
        <img src={photo.src} srcSet={srcSet(photo)} sizes="(max-width: 959px) 92vw, 380px" alt={photoAlt} width={photo.width} height={960} decoding="async" />
        <h2>{site.label}<small>{site.rooms[room].name}</small></h2>
        <dl>
          <div><dt>체크인</dt><dd>{shortDate(checkIn)}{config.checkInTime && <small>{config.checkInTime}</small>}</dd></div>
          <div><dt>체크아웃</dt><dd>{shortDate(checkOut)}{config.checkOutTime && <small>{config.checkOutTime}</small>}</dd></div>
          <div><dt>인원</dt><dd>{guests}명</dd></div>
        </dl>
        {quote && total !== null && <ul>{quote.nightly.map(night => { const season = seasonOf(night.day); return <li key={night.day}><span>{shortDate(night.day)}{season && <i>{SEASON[season]}</i>}</span><span>{won(night.price as number)}</span></li>; })}</ul>}
        <p className="vm-co-total"><span>{payNow ? "결제 금액" : "예상 숙박요금"} · {nights}박</span><strong>{total !== null ? won(total) : "확인 후 안내"}</strong></p>
        <p className="lm-fine">궁금한 점은 블랜드픽 <a href={KAKAO_URL} target="_blank" rel="noopener noreferrer">카카오 상담</a>으로 물어봐 주세요.</p>
      </aside>
    </main>
  </>;
}
