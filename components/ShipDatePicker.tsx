"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { shipBlock, shipLabel, type ShipConfig } from "@/lib/ship-dates";

type Line = {optionId:string|null; qty:number; label?:string};
export const shipNotice = "선택하신 날짜는 상품이 발송되는 출고 예정일입니다. 실제 도착일은 배송 상황에 따라 달라질 수 있습니다.";

export function useShipDates(choices: ShipConfig, lines: Line[], now: number) {
  const router=useRouter();
  useEffect(()=>{
    if(!choices) return;
    const refresh=()=>{ if(document.visibilityState==="visible") router.refresh(); };
    const timer=setInterval(refresh,60_000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[router,choices]);
  const [dates,setDates]=useState<Record<string,string>>({});
  const get = (id:string|null) => dates[id??"base"] || null;
  const rows = lines.map(line=>{
    const key=line.optionId??"base";
    const slots=choices?.filter(s=>s.optionId===line.optionId)??[];
    const selected=slots.find(s=>s.date===get(line.optionId));
    const valid=!!selected && !shipBlock(selected,line.qty,now);
    return {...line,key,slots,valid};
  });
  const validKeys=JSON.stringify(rows.filter(l=>l.valid).map(l=>l.key));
  useEffect(()=>{
    const keep:string[]=JSON.parse(validKeys);
    setDates(prev=>Object.keys(prev).every(k=>keep.includes(k)) ? prev :
      Object.fromEntries(Object.entries(prev).filter(([k])=>keep.includes(k))));
  },[validKeys]);
  const ready=!choices || rows.every(r=>r.valid);
  const picker=choices && rows.length>0 ? (
    <section aria-label="출고일 선택" className="ship-picker">
      <h3>출고일 선택 <span>필수</span></h3>
      {rows.map(({key,label,slots,qty,valid})=>(
        <fieldset key={key}>
          <legend>{label||"기본 상품"} · {qty}개</legend>
          {slots.map(s=>{
            const reason=shipBlock(s,qty,now);
            return <label key={s.date} data-off={!!reason}>
              <input type="radio" name={`ship-${key}`} disabled={!!reason} checked={valid && dates[key]===s.date}
                onChange={()=>setDates(prev=>({...prev,[key]:s.date}))}/>
              <span>{shipLabel(s.date)}</span><small>{reason||`잔여 ${s.remaining}개`}</small>
            </label>;
          })}
          {!slots.length && <p>선택 가능한 출고일이 없습니다.</p>}
          {!!slots.length && !valid && <p role="status">옵션과 수량에 맞는 출고일을 선택해 주세요. 변경 시 다시 선택해야 합니다.</p>}
        </fieldset>
      ))}
      <p>{shipNotice}</p>
    </section>
  ) : null;
  return {picker,ready,get};
}
