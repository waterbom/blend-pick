'use client';
import { useEffect,useRef,useState } from 'react';
import { OFFERS } from '@/lib/dangung-party-offers.cjs';

type Config={enabled:boolean;maxGuests:number;minLeadDays:number;weekendDays:number[];refundTerms:string};
type Item={id:string;status:string;day:string;offer_id:keyof typeof OFFERS|'block'|'team-block';start_minute:number;end_minute:number;guests:number;buyer_name:string;buyer_phone:string;memo:string;quote?:{total?:number;refundTerms?:string};refund_amount:number|null;cancel_reason:string|null};
type State={version:number;config:Config|null;paymentReady:boolean;reservations:Item[]};
const initial:Config={enabled:false,maxGuests:0,minLeadDays:1,weekendDays:[],refundTerms:''};
const states:Record<string,string>={requested:'결제 대기',confirming:'토스 승인 확인 중',cancelling:'토스 환불 확인 중',confirmed:'확정',declined:'반려',cancelled:'취소',blocked:'기존 예약·운영 차단',expired:'요청 만료'};
const weekdays=['일','월','화','수','목','금','토'];
const time=(n:number)=>{const m=n%1440;return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;};
function hours(a:number,b:number){return `${time(a)} ~ ${Math.floor(b/1440)>Math.floor(a/1440)?'다음 날 ':''}${time(b)}`;}
const minutes=(t:string)=>{const [h,m]=t.split(':').map(Number);return h*60+m;};
const path='/api/admin/dangung/party';
const formClass='block w-full rounded-md border bg-white px-3 py-2 mt-1';
async function fetchParty<T>(init?:RequestInit):Promise<T>{
 const r=await fetch(path,{cache:'no-store',...init});const d=await r.json();
 if(!r.ok)throw Error(d.error||'요청을 완료하지 못했습니다.');return d;
}
export default function PartyAdmin(){
 const [data,setData]=useState<State|null>(null),[config,setConfig]=useState<Config>(initial),[reviewed,setReviewed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selection,setSelection]=useState<Item|null>(null),[amount,setAmount]=useState(''),[reason,setReason]=useState('');
 const active=useRef(false);
 async function load(){const d=await fetchParty<State>();setData(d);setConfig(d.config??initial);setReviewed(false);}
 useEffect(()=>{void load().catch(e=>setError(e.message));},[]);
 async function mutate(input:object){
  if(active.current)return;active.current=true;setBusy(true);setError('');setNotice('');
  try{const r=await fetchParty<{status?:string}>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});await load();setSelection(null);setNotice(r.status==='confirming'||r.status==='cancelling'?'토스 응답 확인 중입니다. 예약 시간은 그대로 유지됩니다.':'변경 결과를 확인했습니다.');}
  catch(e){setError((e as Error).message);await load().catch(()=>{});}
  finally{active.current=false;setBusy(false);}
 }
 return <section className="space-y-4 rounded-xl border p-5" aria-labelledby="party-admin-title">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="party-admin-title" className="text-xl font-bold">파티룸 예약</h2><button type="button" disabled={busy} onClick={()=>load().catch(e=>setError(e.message))}>목록 다시 불러오기 ↻</button></div>
  <p className="text-sm text-gray-600">독채와 별도입니다. 토스 결제 승인 후 자동 확정됩니다. 승인이나 환불 결과가 불명확하면 예약 시간을 유지합니다.</p>
  {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
  {notice&&<p role="status" className="rounded bg-green-50 p-3 text-green-900">{notice}</p>}
  {data&&<>
   <form className="space-y-3 border-b pb-4" onSubmit={e=>{e.preventDefault();void mutate({action:'configure',version:data.version,config,existingReviewed:reviewed});}}>
    <h3 className="font-semibold">온라인 결제 설정</h3><p>토스 실결제·휴대폰 인증: {data.paymentReady?"연결됨":"설정 필요"}</p>
    <fieldset disabled={busy} className="space-y-3">
     <div className="grid gap-3 sm:grid-cols-3">
      <p>독채와 별도 공간으로, 독채와 같은 날에도 예약할 수 있습니다.</p>
      <label>최대 인원<input className={formClass} required type="number" min={8} max={80} value={config.maxGuests||''} onChange={e=>setConfig({...config,maxGuests:Number(e.target.value)})}/></label>
      <label>최소 준비일<input className={formClass} required type="number" min={1} max={30} value={config.minLeadDays} onChange={e=>setConfig({...config,minLeadDays:Number(e.target.value)})}/></label>
     </div>
     <fieldset className="flex flex-wrap gap-3"><legend>주말 요금 적용 요일</legend>{weekdays.map((d,i)=><label key={i} className="p-1"><input type="checkbox" checked={config.weekendDays.includes(i)} onChange={e=>setConfig({...config,weekendDays:e.target.checked?[...config.weekendDays,i]:config.weekendDays.filter(n=>n!==i)})}/> {d}</label>)}</fieldset>
     <label className="block">파티룸 취소·환불 규정<textarea className={formClass} value={config.refundTerms??''} onChange={e=>setConfig({...config,refundTerms:e.target.value})} minLength={10} maxLength={4000} rows={4} required={config.enabled}/></label>
     <label className="block"><input type="checkbox" checked={config.enabled} onChange={e=>{setReviewed(false);setConfig({...config,enabled:e.target.checked});}}/> 고객 온라인 결제 열기</label>
     {config.enabled&&<label className="block"><input type="checkbox" required checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> 기존 전화·카카오 예약과 운영 불가 시간을 아래에 등록하거나, 해당 일정이 없음을 확인했습니다.</label>}
     <button type="submit" className="rounded-md bg-emerald-950 px-4 py-2 text-white">결제 설정 저장</button>
    </fieldset>
   </form>
   <form className="space-y-3 border-b pb-4" onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);void mutate({action:'block',day:d.get('day'),start:minutes(String(d.get('from'))),end:minutes(String(d.get('to')))+(d.get('nextDay')?1440:0),memo:d.get('memo'),legacyTeam:d.get('legacyTeam')==='on'});}}>
    <h3 className="font-semibold">기존 예약·운영 차단 등록</h3><p className="text-sm text-gray-600">전화·카카오 예약은 이용팀으로 등록해 같은 날 전체를 닫으세요. 점검이나 연장은 팀 등록 없이 실제 시간만 차단하세요.</p>
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">
     <label>시작 날짜<input className={formClass} type="date" name="day" required/></label>
     <label>시작 시각<input className={formClass} type="time" name="from" required/></label>
     <label>종료 시각<input className={formClass} type="time" name="to" required/></label>
     <label><input type="checkbox" name="nextDay"/> 다음 날 종료</label>
     <label className="sm:col-span-2"><input type="checkbox" name="legacyTeam"/> 기존 전화·카카오 이용팀 (같은 날 전체 마감)</label>
     <label className="sm:col-span-2">사유<input className={formClass} name="memo" maxLength={300} placeholder="예: 카카오로 이미 받은 예약" required/></label>
     <button className="rounded-md bg-emerald-950 px-4 py-2 text-white" type="submit">시간 차단 저장</button>
    </fieldset>
   </form>
   <div className="overflow-x-auto">
    <table className="w-full text-left text-sm">
     <thead><tr>{['이용 일정','상품·예약금액','예약자','상태','처리'].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead>
     <tbody>{data.reservations.map(r=><tr className="border-t" key={r.id}>
      <td className="p-2">{r.day}<br/>{hours(r.start_minute,r.end_minute)}</td>
      <td className="p-2">{r.offer_id==='team-block'?'전화·카카오 이용팀':r.offer_id==='block'?'운영 차단':OFFERS[r.offer_id]?.title}<br/>{r.quote?.total!==undefined&&`${r.quote.total.toLocaleString('ko-KR')}원 · ${r.guests}인`}{r.memo&&<p className="max-w-[240px] whitespace-pre-wrap break-words">{r.memo}</p>}</td>
      <td className="p-2">{r.buyer_name}<br/>{r.buyer_phone}<br/><small>{r.id}</small></td>
      <td className="p-2">{states[r.status]??r.status}{r.status==='cancelled'&&r.refund_amount!==null&&<p>환불 {r.refund_amount.toLocaleString('ko-KR')}원</p>}</td>
      <td className="p-2">
       {['confirming','confirmed','cancelling'].includes(r.status)&&<button type="button" disabled={busy} className="m-1 rounded border p-2" onClick={()=>void mutate({action:'reconcile',id:r.id})}>토스 상태 확인 ↻</button>}
       {r.status==='blocked'&&<button type="button" disabled={busy} className="m-1 rounded border p-2" onClick={()=>{if(confirm(`${r.day} 시간 차단을 해제할까요?`))void mutate({action:'releaseBlock',id:r.id});}}>차단 해제</button>}
       {['confirmed','cancelling'].includes(r.status)&&<button type="button" disabled={busy} className="m-1 rounded border p-2" onClick={()=>{setSelection(r);setAmount(String(r.refund_amount??r.quote?.total??0));setReason(r.cancel_reason??'');}}>{r.status==='cancelling'?'같은 환불 재확인':'취소·환불'}</button>}
      </td>
     </tr>)}</tbody>
    </table>
    {!data.reservations.length&&<p className="p-3 text-sm">접수되거나 차단한 파티룸 일정이 없습니다.</p>}
   </div>
   {selection&&<form className="space-y-3 rounded-lg border border-orange-300 p-4" onSubmit={e=>{e.preventDefault();if(confirm(`예약을 취소하고 ${Number(amount).toLocaleString('ko-KR')}원을 토스에서 환불할까요?`))void mutate({action:'refund',id:selection.id,amount:Number(amount),reason});}}>
    <h3 className="font-semibold">파티룸 취소·환불 · {selection.buyer_name}</h3>
    <p className="whitespace-pre-wrap">예약 당시 규정: {selection.quote?.refundTerms}</p>
    <label className="block">환불 금액<input className={formClass} type="number" min={0} max={selection.quote?.total??0} step={1} value={amount} readOnly={selection.status==='cancelling'} onChange={e=>setAmount(e.target.value)} required/></label>
    <p>0원 환불은 승인된 결제금을 유지하고 예약만 취소합니다.</p>
    <label className="block">사유<input className={formClass} value={reason} readOnly={selection.status==='cancelling'} onChange={e=>setReason(e.target.value)} minLength={2} maxLength={200} required/></label>
    <button type="submit" disabled={busy} className="rounded bg-red-800 px-3 py-2 text-white">취소·환불 확인</button> <button type="button" disabled={busy} onClick={()=>setSelection(null)}>닫기</button>
   </form>}
  </>}
 </section>;
}
