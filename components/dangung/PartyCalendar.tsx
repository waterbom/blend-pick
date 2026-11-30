'use client';
import { useState } from 'react';

export type PartyDate={day:string;available:boolean;price:number|null};
const weekdays=['일','월','화','수','목','금','토'];
const datesIn=(year:number,month:number)=>new Date(Date.UTC(year,month+1,0)).getUTCDate();
export default function PartyCalendar({today,last,dates,selected,choose,enabled,busy}:{today:string;last?:string;dates:PartyDate[];selected:string;choose:(day:string)=>void;enabled:boolean;busy:boolean}){
 const [month,setMonth]=useState(0);
 const current=new Date(today.slice(0,7)+'-01T00:00:00Z');
 current.setUTCMonth(current.getUTCMonth()+month);
 const year=current.getUTCFullYear(),mo=current.getUTCMonth(),prefix=current.toISOString().slice(0,7);
 const byDay=new Map(dates.map(row=>[row.day,row]));
 return <div className="calendar-panel dg-calendar dgs-compact-calendar dgs-party-calendar">
  <div className="calendar-head"><div><h4 aria-live="polite">{year}년 {mo+1}월</h4><p>{enabled?'표시 요금은 이용료 기준 · 청소비 별도':'온라인 결제 준비 중'}</p></div>
   <div className="dg-month-nav"><button type="button" aria-label="파티룸 이전 달" disabled={month===0||busy} onClick={()=>setMonth(m=>m-1)}>←</button><button type="button" aria-label="파티룸 다음 달" disabled={!enabled||!last||prefix>=last.slice(0,7)||busy} onClick={()=>setMonth(m=>m+1)}>→</button></div>
  </div>
  <div className="dg-calendar-key"><span><i className="dgs-party-key"/>예약 가능</span><span><i className="dgs-unavailable-key"/>선택 불가</span></div>
  <div className="calendar-week" aria-hidden="true">{weekdays.map(day=><span key={day}>{day}</span>)}</div>
  <div className="calendar-days" role="group" aria-label="파티룸 이용 날짜 선택">
   {Array.from({length:current.getUTCDay()},(_,i)=><span key={`empty-${i}`} aria-hidden="true"/>)}
   {Array.from({length:datesIn(year,mo)},(_,i)=>{
    const day=`${prefix}-${String(i+1).padStart(2,'0')}`, row=byDay.get(day),open=enabled&&!!row?.available,past=day<today;
    const label=!enabled?'미오픈':open?'예약 가능':past?'지난 날짜':row?'마감':'선택 불가';
    return <button type="button" key={day} className={`${open?'is-party-open':'is-unavailable'} ${day===today?'is-today':''} ${selected===day?'selected':''}`}
     disabled={!open||busy} aria-pressed={selected===day} aria-current={day===today?'date':undefined} aria-label={`${day} ${label}${open&&row.price!=null?` ${row.price.toLocaleString('ko-KR')}원부터`:''}`} onClick={()=>choose(day)}>
     <span className="dg-day-top"><b>{i+1}</b></span><small className="day-price">{open&&row.price!=null?`${row.price/10000}만~`:past?'—':!enabled?'미오픈':row?'마감':'불가'}</small>
    </button>;
   })}
  </div>
 </div>;
}
