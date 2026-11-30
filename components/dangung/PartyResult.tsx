'use client';
import { useEffect, useRef, useState } from 'react';

type Receipt={
 id:string;status:string;receiptUrl?:string;refundAmount?:number;
 quote:{day:string;title:string;start:string;end:string;guests:number;total:number;refundTerms:string};
};
const endpoint='/api/dangung/party';
const path='/hotel/dangung/party-result';
const won=(n:number)=>`${n.toLocaleString('ko-KR')}원`;
const labels:Record<string,string>={requested:'결제 전 · 예약 미확정',confirming:'토스 결제 확인 중',confirmed:'파티룸 예약 확정',cancelling:'토스 환불 확인 중',cancelled:'예약 취소 완료',expired:'결제 가능 시간 종료'};
async function read(query:string,payload?:object):Promise<Receipt>{
 const r=await fetch(endpoint+query,{cache:'no-store',...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})});
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'잠시 후 다시 확인해 주세요.');
 return data;
}
export default function PartyResult(){
 const [order,setOrder]=useState<Receipt|null>(null),[id,setId]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(true),[failed,setFailed]=useState(false);
 const running=useRef(false);
 async function check(){
  if(running.current)return;
  running.current=true;setBusy(true);setError('');
  const q=new URLSearchParams(location.search);
  const fromFailure=q.get('failed')==='1';
  const orderId=(fromFailure?q.get('reservationId'):q.get('orderId'))||'';
  setId(orderId);setFailed(fromFailure);
  try{
   if(!orderId)throw Error('예약번호가 없습니다. 파티룸 예약 화면에서 다시 확인해 주세요.');
   let data:Receipt;
   if(!fromFailure&&q.has('paymentKey')){
    const raw=q.get('amount')||'';
    if(!/^\d{1,9}$/.test(raw))throw Error('토스 결제 금액을 확인할 수 없습니다. 다시 결제하지 말고 문의해 주세요.');
    data=await read('',{action:'confirm',orderId,paymentKey:q.get('paymentKey'),amount:Number(raw)});
   }else{
    data=await read('?id='+encodeURIComponent(orderId));
    if(['confirming','cancelling'].includes(data.status))data=await read('',{action:'reconcile',orderId});
   }
   if(data.status!=='confirming')history.replaceState(null,'',`${path}?orderId=${encodeURIComponent(data.id)}`);
   setOrder(data);
  }catch(e){setError((e as Error).message);}
  finally{running.current=false;setBusy(false);}
 }
 useEffect(()=>{void check();},[]);
 return <main className="dg-result">
  <a className="dg-result-back" href="/hotel/dangung#party-booking">← 단궁 파티룸</a>
  <div className="dg-result-brand">DANGUNG · PARTY ROOM</div>
  <h1>{order?labels[order.status]??'파티룸 예약 확인':'파티룸 예약 확인'}</h1>
  {error&&<p role="alert" className="booking-error">{error}</p>}
  {busy&&<p role="status">예약 정보를 확인하고 있어요…</p>}
  {id&&<p>예약번호 <b className="dg-order-id">{id}</b></p>}
  {order&&<section aria-label="파티룸 예약 상세">
   <p>{order.quote.day} · {order.quote.title} · {order.quote.start} ~ {order.quote.end} · {order.quote.guests}인</p>
   <p>예약 금액 <strong>{won(order.quote.total)}</strong></p>
   {order.status==='confirmed'&&order.receiptUrl&&<p><a href={order.receiptUrl} target="_blank" rel="noopener noreferrer">토스 결제 영수증 보기 ↗</a></p>}
   {order.status==='requested'&&<p>{failed?'토스 결제창에서 승인되지 않았습니다. ':'아직 승인된 결제가 없습니다. '}결제 대기 시간이 끝나면 시간대를 다시 선택할 수 있어요.</p>}
   {['confirming','cancelling'].includes(order.status)&&<p>중복 결제하지 마시고 아래에서 상태를 다시 확인해 주세요. 계속 확인되지 않으면 예약번호로 문의해 주세요.</p>}
   {order.status==='cancelled'&&typeof order.refundAmount==='number'&&<p>환불 금액: {won(order.refundAmount)}</p>}
   <details><summary>예약 당시 취소·환불 규정</summary><p className="dg-preline">{order.quote.refundTerms}</p></details>
  </section>}
  {id&&<button className="booking-primary" type="button" disabled={busy} onClick={()=>void check()}>결제 상태 다시 확인 ↻</button>}
  <p><a href="https://pf.kakao.com/_VyING/chat" target="_blank" rel="noopener noreferrer">예약 확인·취소 문의 · 카카오 상담 ↗</a></p>
 </main>;
}
