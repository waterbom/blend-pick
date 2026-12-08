"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { shipLabel, type ShipState } from "@/lib/ship-dates";
import { apiErrorMessage, readApiJson } from "@/lib/api-error-message";

import ShipDayEdit, {type Slot, type Day} from "./ShipDayEdit";
type Settings={name:string;enabled:boolean;revision:number;options:{id:string|null;name:string}[];reserved?:(Slot & {date:string})[];rows:(Slot & {date:string;cutoff:string})[]};

export default function ShipDatesAdmin({productId}:{productId:string}) {
  const url=`/api/admin/products/${productId}/ship-dates`;
  const [product,setProduct]=useState<Settings|null>(null);
  const [days,setDays]=useState<Day[]>([]);
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(false);
  const [bulk,setBulk]=useState(false);
  const [editing,setEditing]=useState<string|null>(null);
  function apply(data:Settings) {
    setBulk(!data.rows.length); setEditing(null);
    const grouped=new Map<string,Day>();
    for (const {date,cutoff,...slot} of data.rows) {
      const day=grouped.get(date)??{date,cutoff,slots:[] as Slot[]};
      day.slots.push(slot); grouped.set(date,day);
    }
    setDays([...grouped.values()]); setEnabled(data.enabled); setProduct(data);
  }
  useEffect(()=>{
    const controller=new AbortController();
    fetch(url,{signal:controller.signal}).then(async r=>{
      const data=await readApiJson(r);
      if (!r.ok) throw Error(apiErrorMessage(data));
      if (!controller.signal.aborted) apply(data);
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[url]);
  if (!product) return <p role="status">{error||"출고일을 불러오고 있습니다."}</p>;
  const options=product.options.length?product.options:[{id:null,name:"기본 상품"}];
  function update(i:number, patch:Partial<Day>) {
    setDays(prev=>prev.map((d,n)=>i===n?{...d,...patch}:d));setSaved(false);
  }
  function startBulk(add:boolean) {
    setBulk(true); setSaved(false); setError("");
    if(add)setDays(prev=>[...prev,{date:"",cutoff:"",slots:options.length===1?[{optionId:options[0].id,capacity:0,allocated:0,state:"selling"}]:[]}]);
  }
  async function send(method:"PATCH"|"PUT",payload:object){
    if (!product||busy) return;
    setBusy(true);setSaved(false);setError("");
    try {
      const r=await fetch(url,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,revision:product.revision})});
      const data=await readApiJson(r);
      if (!r.ok) throw Error(apiErrorMessage(data,"출고일 설정을 저장하지 못했습니다."));
      apply(data);setSaved(true);
    } catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function save(){
    if (!product || busy) return;
    if (days.some(d=>!d.date||!d.cutoff||!d.slots.length) || new Set(days.map(d=>d.date)).size!==days.length) {
      setError("날짜별로 출고일, 주문 마감과 적용 옵션을 입력해 주세요. 같은 날짜는 한 번만 등록할 수 있어요.");return;
    }
    const rows=days.flatMap(d=>d.slots.map(s=>({...s,date:d.date,cutoff:d.cutoff})));
    await send("PUT",{enabled,rows});
  }
  return <main className="ops-workspace max-w-4xl">
    <Link className="underline text-sm" href={`/admin/products/${productId}`}>← 상품 수정</Link>
    <h1 className="text-2xl font-bold mt-4">출고일 관리</h1>
    <p className="my-2">{product.name}</p>
    <Link className="text-sm underline" href={`/admin/products/${productId}?step=options`}>상품 옵션명·가격 수정</Link>
    {!bulk && <section className="mt-5" aria-label="등록된 출고일">
      <h2 className="text-lg font-bold">등록된 출고일</h2>
      <p className="text-sm mt-1">필수 출고일 선택 {enabled?"사용 중":"꺼짐"} · 마감시간은 한국시간 기준입니다.</p>
      {days.map(d=><article className="bg-white border rounded-lg p-4 my-3" key={d.date}>
        <div className="flex flex-wrap gap-3 justify-between items-start">
          <div className="min-w-0">
            <h3 className="font-bold">{shipLabel(d.date)}</h3>
            <p className="text-sm mt-1">주문 마감 <time dateTime={d.cutoff+"+09:00"}>{d.cutoff.replace("T"," ")}</time></p>
          </div>
          {editing!==d.date && <button type="button" className="ops-button" disabled={editing!==null} onClick={()=>{setEditing(d.date);setError("");setSaved(false);}}>시간·옵션 수정</button>}
        </div>
        {editing===d.date ? <ShipDayEdit day={d} options={options} reserved={(product.reserved??[]).filter(r=>r.date===d.date)} busy={busy}
          onSave={(cutoff,slots)=>{void send("PATCH",{date:d.date,rows:slots.map(s=>({...s,date:d.date,cutoff}))});}}
          onCancel={()=>{setEditing(null);setError("");}}/> :
          <p className="text-sm mt-2 break-words">적용 옵션 · {d.slots.map(s=>options.find(o=>o.id===s.optionId)?.name??"판매 중지된 옵션").join(", ")}</p>}
        {editing===d.date && error&&<p className="my-2 text-red-700" role="alert">{error}</p>}
      </article>)}
      <div className="flex flex-wrap gap-2 my-4">
        <button type="button" className="ops-button" disabled={editing!==null} onClick={()=>startBulk(true)}>+ 출고일 추가</button>
        <button type="button" className="ops-button" disabled={editing!==null} onClick={()=>startBulk(false)}>기능·전체 일정 편집</button>
      </div>
    </section>}
    {bulk && <form onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset disabled={busy} className="min-w-0">
        <label className="flex items-center gap-2 py-3 text-base font-bold">
          <input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);setSaved(false);}}/>필수 출고일 선택 사용
        </label>
        <p className="text-sm text-gray-600">주문 마감은 한국시간 기준입니다. 총 수량에는 결제 대기와 판매 완료 수량이 포함됩니다. 설정을 바꿔도 접수된 주문의 출고일은 유지됩니다.</p>
        {days.map((d,i)=><section key={i} className="p-4 my-4 border rounded-lg bg-white space-y-4">
          <div className="flex items-center justify-between">
            <strong>{shipLabel(d.date)||"새 출고일"}</strong>
            <button type="button" className="underline text-sm" onClick={()=>{setDays(days.filter((_,n)=>n!==i));setSaved(false);}}>날짜 삭제</button>
          </div>
          <div className="flex flex-wrap gap-4">
            <label>출고일<input className="block border p-2 max-w-full" type="date" required value={d.date}
              onChange={e=>update(i,{date:e.target.value})}/></label>
            <label>주문 마감 (한국시간)<input className="block border p-2 max-w-full" type="datetime-local" required value={d.cutoff}
              max={d.date?d.date+"T23:59":undefined} onChange={e=>update(i,{cutoff:e.target.value})}/></label>
          </div>
          <strong className="block text-sm">적용 옵션과 판매 가능 수량</strong>
          {options.map(o=>{
            const slot=d.slots.find(s=>s.optionId===o.id);
            const change=(patch:Partial<Slot>)=>update(i,{slots:d.slots.map(s=>s===slot?{...s,...patch}:s)});
            return <div key={o.id||"base"} className="flex flex-wrap items-center gap-3 border-t pt-3 text-sm">
              <label className="flex gap-2 items-center flex-1 min-w-36"><input type="checkbox" checked={!!slot}
                onChange={()=>update(i,{slots:slot?d.slots.filter(s=>s!==slot):[...d.slots,{optionId:o.id,capacity:0,allocated:0,state:"selling"}]})}/>{o.name}</label>
              {slot && <>
                <label>총 수량 <input className="border p-2 w-24" type="number" min={slot.allocated} required value={Number.isNaN(slot.capacity)?"":slot.capacity}
                  onChange={e=>change({capacity:e.target.valueAsNumber})}/></label>
                <span>예약 {slot.allocated} · 잔여 {Math.max(0,(slot.capacity||0)-slot.allocated)}</span>
                <select aria-label={o.name+" 판매 상태"} className="border p-2" value={slot.state} onChange={e=>change({state:e.target.value as ShipState})}>
                  <option value="selling">판매 중</option><option value="closed">마감</option><option value="soldout">품절</option>
                </select>
              </>}
            </div>;
          })}
          {d.slots.some(s=>!options.some(o=>o.id===s.optionId)) && <button className="underline text-red-700" type="button" onClick={()=>update(i,{slots:d.slots.filter(s=>options.some(o=>o.id===s.optionId))})}>판매 중지·삭제된 옵션을 이 날짜에서 제외</button>}
        </section>)}
        <div className="flex gap-3 mt-5 flex-wrap">
          <button type="button" className="ops-button" onClick={()=>startBulk(true)}>+ 출고일 추가</button>
          <button className="bg-green-900 text-white px-5 py-2 rounded font-bold" type="submit">{busy?"저장 중…":"출고일 설정 저장"}</button>
          {product.rows.length>0 && <button className="ops-button" type="button" onClick={()=>{apply(product);setError("");setSaved(false);}}>편집 취소</button>}
        </div>
      </fieldset>
    </form>}
      {bulk&&error&&<p className="my-3 text-red-700" role="alert">{error}</p>}
      {saved&&<p className="my-3 text-green-800" role="status">출고일 설정을 저장했습니다.</p>}
  </main>;
}
