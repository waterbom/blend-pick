'use client';

import { useEffect, useRef, useState } from 'react';
import { OFFERS, BASE_GUESTS, EXTRA_GUEST_FEE, CLEANING_FEE } from '@/lib/dangung-party-offers.cjs';
import { loadTossPayments } from '@tosspayments/tosspayments-sdk';
import PartyCalendar, { type PartyDate } from './PartyCalendar';
import styles from './PartyRoom.module.css';

type Slot = { id: keyof typeof OFFERS; available: boolean; price: number };
type Data = { enabled: boolean; first?: string; last?: string; maxGuests?: number; day?: string; version?: number; slots?: Slot[]; clientKey?: string; refundTerms?: string; today?: string; dates?: PartyDate[] };
type Receipt = { id: string; status: string; quote: { title: string; day: string; total: number } };
const endpoint='/api/dangung/party';
const resultPath='/hotel/dangung/party-result';
const memoryKey='dangung-party-last-request';
const won=(n:number)=>`${n.toLocaleString('ko-KR')}원`;
const names:Record<string,string>={requested:'토스 결제 전 · 미확정',confirming:'토스 결제 확인 중 · 다시 결제하지 마세요',confirmed:'예약 확정',cancelling:'환불 확인 중',cancelled:'예약 취소',expired:'결제 가능 시간 종료'};
async function read<T>(url:string,init?:RequestInit):Promise<T>{
 const r=await fetch(url,{cache:'no-store',...init});
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'잠시 후 다시 시도해 주세요.');
 return data;
}
const post=(value:unknown):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});

export default function PartyBooking({contact,active}:{contact:string;active:boolean}){
 const [config,setConfig]=useState<Data|null>(null),[date,setDate]=useState(''),[data,setData]=useState<Data|null>(null),[offer,setOffer]=useState<Slot['id']|''>(''),[guests,setGuests]=useState(8);
 const [name,setName]=useState(''),[number,setNumber]=useState(''),[code,setCode]=useState(''),[memo,setMemo]=useState(''),[agreed,setAgreed]=useState(false);
 const [verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[receipt,setReceipt]=useState<Receipt|null>(null);
 const [uncertain,setUncertain]=useState(false);
 const requestId=useRef(''), requestBusy=useRef(false), phoneSeq=useRef(0);

 useEffect(()=>{
  if(!active)return;
  const c=new AbortController();
  read<Data>(endpoint,{signal:c.signal}).then(setConfig).catch(e=>{if(e.name!=='AbortError')setError(e.message);});
  let prior='';try{prior=localStorage.getItem(memoryKey)??'';}catch{}
  if(prior)read<Receipt>(endpoint+'?id='+encodeURIComponent(prior),{signal:c.signal}).then(setReceipt).catch(()=>{});
  return ()=>c.abort();
 },[active]);
 useEffect(()=>{
  if(!date)return;
  const c=new AbortController();
  read<Data>(endpoint+'?day='+encodeURIComponent(date),{signal:c.signal}).then(d=>{if(!c.signal.aborted){setData(d);setLoading(false);}}).catch(e=>{if(e.name!=='AbortError'){setError(e.message);setLoading(false);}});
  return ()=>c.abort();
 },[date]);
 const slot=data?.day===date?data?.slots?.find(s=>s.id===offer&&s.available):undefined;
 const today=config?.today??new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 const extra=Math.max(0,guests-BASE_GUESTS)*EXTRA_GUEST_FEE;
 const total=slot?slot.price+extra+CLEANING_FEE:null;
 function chooseDate(day:string){if(day===date)return;setDate(day);setOffer('');setData(null);setLoading(true);setError('');change();}
 function change(){requestId.current='';setAgreed(false);setUncertain(false);}
 function record(info:Receipt){try{localStorage.setItem(memoryKey,info.id);}catch{}setReceipt(info);setUncertain(false);}
 async function recover(){if(!requestId.current)return false;try{record(await read<Receipt>(endpoint+'?requestId='+encodeURIComponent(requestId.current)));return true;}catch{return false;}}
 async function phone(confirm:boolean){
  if(requestBusy.current)return;requestBusy.current=true;setBusy(true);setError('');setMessage('');
  const seq=phoneSeq.current;
  try{await read('/api/verify/phone'+(confirm?'/confirm':''),post({phone:number,code}));if(seq!==phoneSeq.current)return;
   if(confirm)setVerified(true);
   setMessage(confirm?'휴대폰 인증을 완료했어요.':'인증번호를 보냈어요.');
  }catch(e){if(seq===phoneSeq.current)setError((e as Error).message);}
  finally{requestBusy.current=false;setBusy(false);}
 }
 async function submit(e:React.FormEvent){
  e.preventDefault();if(requestBusy.current||!slot||total===null||!verified||!agreed)return;
  requestBusy.current=true;setBusy(true);setError('');setMessage('');
  try{
   requestId.current||=crypto.randomUUID();
   const info=await read<Receipt>(endpoint,post({action:'request',requestId:requestId.current,day:date,offerId:slot.id,guests,buyerName:name,buyerPhone:number,memo,total,version:data?.version,agreed:true}));
   record(info);
   if(info.status==='requested'&&config?.clientKey){
    const toss=await loadTossPayments(config.clientKey);
    await toss.payment({customerKey:'ANONYMOUS'}).requestPayment({
      method:'CARD',amount:{currency:'KRW',value:info.quote.total},orderId:info.id,orderName:`단궁 파티룸 ${info.quote.title} ${info.quote.day}`,
      customerName:name.trim(),customerMobilePhone:number,successUrl:location.origin+resultPath,
      failUrl:`${location.origin}${resultPath}?failed=1&reservationId=${encodeURIComponent(info.id)}`,
    });
   }
  }catch(e){if(await recover()){setError('결제창이 닫혔거나 열리지 않았어요. 결제 상태를 먼저 확인해 주세요.');}else{setUncertain(true);setError((e as Error).message);try{const [next,d]=await Promise.all([read<Data>(endpoint),read<Data>(endpoint+'?day='+encodeURIComponent(date))]);setConfig(next);setData(d);}catch{}}}
  finally{requestBusy.current=false;setBusy(false);}
 }
 return <section className={`${styles.formSection} dgs-party-booking`} aria-labelledby="party-booking-heading">
  <span className="dgs-kicker">DANGUNG PARTY ROOM</span><h3 id="party-booking-heading">파티룸 예약</h3>
  <p className="dgs-party-rate-note"><strong>기준 {BASE_GUESTS}인</strong> · 초과 1인 {won(EXTRA_GUEST_FEE)} · 청소비 {won(CLEANING_FEE)} 별도</p>
  {error&&<p role="alert" className="booking-error">{error}</p>}
  {uncertain&&!receipt&&<button type="button" className="text-button" disabled={busy} onClick={async()=>{setError('');if(!await recover())setError('접수 내역이 확인되지 않았습니다. 시간대를 확인하고 다시 시도해 주세요.');}}>이전 접수 결과 확인 ↻</button>}
  {!config&&!error&&<p role="status">예약 상태를 확인하고 있어요.</p>}
  {config&&!receipt&&<PartyCalendar today={today} last={config.last} dates={config.dates??[]} selected={date} choose={chooseDate} enabled={config.enabled} busy={busy}/>}
  {config?.enabled&&!receipt&&<p className="dgs-party-selection" role="status">{date?`선택한 이용일 · ${date.replaceAll('-','.')}`:'이용 날짜를 선택해 주세요.'}</p>}
  {receipt&&<div className={styles.receipt} aria-live="polite">
   <strong>{names[receipt.status]??receipt.status}</strong>
   <p>{receipt.quote.day} · {receipt.quote.title} · {won(receipt.quote.total)}</p>
   <p>접수번호 <code>{receipt.id}</code></p>
   <a href={`${resultPath}?orderId=${encodeURIComponent(receipt.id)}`}>예약·결제 상태 확인 ↗</a>
   {['confirmed','expired','cancelled'].includes(receipt.status)&&<button type="button" className="text-button" onClick={()=>{try{localStorage.removeItem(memoryKey);}catch{}setReceipt(null);setData(null);setDate('');setOffer('');setError('');change();}}>새 예약 시작</button>}
  </div>}
  {config?.enabled&&date&&!receipt&&<form onSubmit={submit} className={styles.form}>
   <p>토스 승인 후 예약이 확정됩니다. 날짜를 확보한 뒤 15분 안에 결제해 주세요.</p>
   <fieldset disabled={busy}>

    {loading&&<p role="status">이용 가능한 시간대를 불러오는 중이에요.</p>}
    {data?.day===date&&data.slots?.every(s=>!s.available)&&<p role="status">이용할 수 없는 날짜입니다. 다른 날짜를 선택해 주세요.</p>}
    {data?.day===date&&data?.slots?.some(s=>s.available)&&<label>이용상품<select value={offer} required onChange={e=>{setOffer(e.target.value as Slot['id']);change();}}>
     <option value="">시간대 선택</option>{data.slots.map(s=><option key={s.id} value={s.id} disabled={!s.available}>{OFFERS[s.id].title} · {OFFERS[s.id].start} ~ {OFFERS[s.id].end} · {s.available?won(s.price):'예약 불가'}</option>)}
    </select></label>}
    {slot&&<label>이용 인원<input type="number" min={1} max={config.maxGuests} value={guests||''} required onChange={e=>{setGuests(Number(e.target.value));change();}}/></label>}
    {total!==null&&slot&&<dl className={styles.formPrices}><div><dt>이용료</dt><dd>{won(slot.price)}</dd></div><div><dt>청소비</dt><dd>{won(CLEANING_FEE)}</dd></div><div><dt>추가 인원</dt><dd>{won(extra)}</dd></div><div><dt>지금 결제할 금액</dt><dd>{won(total)}</dd></div></dl>}
    {slot&&<><label>예약자 이름<input value={name} onChange={e=>{setName(e.target.value);change();}} autoComplete="name" minLength={2} maxLength={40} required/></label>
     <label>휴대폰 번호<input type="tel" autoComplete="tel" inputMode="tel" value={number} maxLength={11} onChange={e=>{phoneSeq.current++;setNumber(e.target.value.replace(/\D/g,''));setVerified(false);setCode('');change();}} required/></label>
     {!verified&&<div className={styles.phone}><button type="button" disabled={!/^01[016789]\d{7,8}$/.test(number)} onClick={()=>phone(false)}>인증번호 받기</button><label>인증번호<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/></label><button type="button" disabled={code.length!==6} onClick={()=>phone(true)}>인증 확인</button></div>}
     {message&&<p role="status">{message}</p>}
     <label>요청사항 (선택)<textarea value={memo} maxLength={300} rows={2} onChange={e=>{setMemo(e.target.value);change();}}/></label>
     <div className="dg-preline"><strong>파티룸 취소·환불 규정</strong><p>{data?.refundTerms}</p></div>
     <label className={styles.consent}><input required type="checkbox" checked={agreed} onChange={e=>setAgreed(e.target.checked)}/>파티룸 취소·환불 규정을 확인했고, 예약·연락을 위한 이름과 휴대폰 번호 수집에 동의합니다. <a href="/privacy">개인정보 처리방침</a></label>
     <button type="submit" className="booking-primary" disabled={!agreed||!verified||busy||!data?.refundTerms}>{busy?'결제 준비 중…':'토스 결제하기'}</button>
    </>}
   </fieldset>
  </form>}
  {(config?.enabled===false&&!receipt)&&<p>파티룸 온라인 결제는 준비 중입니다. 이용 가능 날짜와 예약은 카카오로 문의해 주세요.</p>}
  <a className="dgs-text-link" href={contact} target="_blank" rel="noopener noreferrer">파티룸 카카오 문의 ↗</a>
 </section>;
}
