"use client";
import { useState } from "react";
import { shipLabel, type ShipState } from "@/lib/ship-dates";

export type Slot = {optionId:string|null; capacity:number; allocated:number; state:ShipState};
export type Day = {date:string; cutoff:string; slots:Slot[]};
export type ShipOption = {id:string|null; name:string};
type Draft = Slot & { included:boolean; name:string; active:boolean };

export default function ShipDayEdit({day,options,reserved,busy,onSave,onCancel}:{
  day:Day; options:ShipOption[]; reserved:Slot[]; busy:boolean;
  onSave:(cutoff:string, slots:Slot[])=>void; onCancel:()=>void;
}) {
  const [cutoffDate,setCutoffDate]=useState(day.cutoff.split("T")[0]);
  const [cutoffTime,setCutoffTime]=useState(day.cutoff.split("T")[1]);
  const [rows,setRows]=useState<Draft[]>(()=>{
    const items:Draft[]=options.map(({id,name})=>{
      const listed=day.slots.find(s=>s.optionId===id);
      const stored=listed??reserved.find(s=>s.optionId===id);
      return {optionId:id,capacity:stored?.capacity??0,allocated:stored?.allocated??0,
        state:stored?.state??"selling",included:!!listed,name,active:true};
    });
    for(const s of day.slots) if(!options.some(o=>o.id===s.optionId))
      items.push({...s,included:true,name:"판매 중지된 옵션",active:false});
    return items;
  });
  const selected=rows.filter(r=>r.included);
  function change(id:string|null,patch:Partial<Draft>){
    setRows(prev=>prev.map(r=>r.optionId===id?{...r,...patch}:r));
  }
  const blocked=!selected.length || selected.some(r=>!r.active);
  return <form aria-label={shipLabel(day.date)+" 수정"} className="mt-4 border-t pt-4" onSubmit={e=>{
    e.preventDefault(); if(!busy&&!blocked) onSave(cutoffDate+"T"+cutoffTime,selected.map(({optionId,capacity,allocated,state})=>({optionId,capacity,allocated,state})));
  }}>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-semibold">주문 마감일<input className="block mt-1 border p-2 max-w-full rounded" type="date" required max={day.date} value={cutoffDate} onChange={e=>setCutoffDate(e.target.value)}/></label>
        <label className="text-sm font-semibold">마감시간 (한국시간)<input className="block mt-1 border p-2 max-w-full rounded" type="time" required value={cutoffTime} onChange={e=>setCutoffTime(e.target.value)}/></label>
      </div>
      <fieldset className="min-w-0 space-y-2"><legend className="font-bold text-sm">이 날짜에 판매할 옵션</legend>
        {rows.map(r=><div key={r.optionId??"base"} className="border-b py-2 text-sm">
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={r.included} onChange={e=>change(r.optionId,{included:e.target.checked})}/>{r.name}</label>
          {r.included && r.active && <div className="flex flex-wrap items-center gap-3 mt-2">
            <label>총 수량 <input aria-label={r.name+" 총 수량"} className="border p-2 w-24 rounded" type="number" min={r.allocated} max={2147483647} step="1" required value={Number.isNaN(r.capacity)?"":r.capacity} onChange={e=>change(r.optionId,{capacity:e.target.valueAsNumber})}/></label>
            <select className="border p-2 rounded" aria-label={r.name+" 판매 상태"} value={r.state} onChange={e=>change(r.optionId,{state:e.target.value as ShipState})}>
              <option value="selling">판매 중</option><option value="closed">마감</option><option value="soldout">품절</option>
            </select>
            <span>예약 {r.allocated}개 · 잔여 {Math.max(0,(r.capacity||0)-r.allocated)}개</span>
          </div>}
          {!r.included && r.allocated>0 && <p className="mt-1 text-gray-600">기존 예약 {r.allocated}개는 유지됩니다.</p>}
        </div>)}
      </fieldset>
      {blocked&&<p role="status" className="text-sm">{!selected.length?"판매할 옵션을 하나 이상 선택해 주세요.":"판매 중지된 옵션은 체크를 해제해 주세요."}</p>}
      <p className="text-sm text-gray-600">변경한 마감시간과 옵션은 새 주문에 적용됩니다. 이미 접수된 주문과 예약 수량은 유지됩니다.</p>
      <div className="flex flex-wrap gap-2">
        <button className="bg-green-900 text-white px-4 py-2 rounded font-bold disabled:opacity-50" disabled={busy||blocked} type="submit">{busy?"저장 중…":"수정 저장"}</button>
        <button className="ops-button" type="button" onClick={onCancel}>수정 취소</button>
      </div>
    </fieldset>
  </form>;
}
