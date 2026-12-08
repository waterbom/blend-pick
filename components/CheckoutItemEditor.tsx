'use client';
import {useState} from 'react';
import {optionText} from '@/lib/buyer-flow';
import {shipBlock,shipLabel,type ShipChoice} from '@/lib/ship-dates';
import type { CartItem } from '@/components/CartCheckoutClient';

export default function CheckoutItemEditor({item,disabled,onApply,onDirty}:{
  item:CartItem;disabled:boolean;onDirty:(dirty:boolean)=>void;
  onApply:(option:string|null,quantity:number,date?:string|null)=>Promise<void>
}){
  const [option,setOption]=useState(item.option_id||'');
  const [quantity,setQuantity]=useState(String(item.quantity));
  const [date,setDate]=useState(item.ship_date||'');
  const choices=item.shipChoices;
  const optionsFor=(id:string)=>choices?.filter(s=>s.optionId===(id||null))??[];
  function change(id:string,q:string,day:string){
    const valid=optionsFor(id).some(s=>s.date===day && !shipBlock(s,Number(q)));
    const next=valid?day:'';
    setOption(id);setQuantity(q);setDate(next);
    onDirty(id!==(item.option_id||'')||q!==String(item.quantity)||next!==(item.ship_date||''));
  }
  return <div className="checkout-item-editor">
    {!!item.availableOptions?.length&&<select aria-label={`${item.name} 옵션 변경`} className="checkout-option-input" disabled={disabled} value={option}
      onChange={e=>change(e.target.value,quantity,date)}>{item.availableOptions.map(o=><option key={o.id} value={o.id}>{optionText(o.name,o.value)} · {o.price.toLocaleString()}원</option>)}</select>}
    <input aria-label={`${item.name} 수량 변경`} className="checkout-quantity-input" type="number" min={1} max={999} disabled={disabled} value={quantity} onChange={e=>change(option,e.target.value,date)}/>
    {choices && <div style={{gridColumn:"1 / -1",width:"100%"}}>
      <select aria-label={item.name+" 출고일 변경"} className="checkout-option-input" disabled={disabled} value={date} onChange={e=>change(option,quantity,e.target.value)}>
        <option value="">출고일 선택</option>
        {optionsFor(option).map((s:ShipChoice)=>{
          const reason=shipBlock(s,Number(quantity));
          return <option key={s.date} value={s.date} disabled={!!reason}>{shipLabel(s.date)}{reason&&" · "+reason}</option>;
        })}
      </select>
      {!date&&<p role="status" className="text-xs text-red-700">변경한 옵션과 수량에 맞는 출고일을 다시 선택해 주세요.</p>}
    </div>}
    <div className="checkout-editor-actions">
      <button type="button" className="checkout-edit-button" disabled={disabled||!!choices&&!date||!Number.isSafeInteger(Number(quantity))||Number(quantity)<1||Number(quantity)>999} onClick={()=>onApply(option||null,Number(quantity),date||null)}>변경 적용</button>
      <button type="button" className="checkout-edit-cancel" disabled={disabled} onClick={()=>{setOption(item.option_id||'');setQuantity(String(item.quantity));setDate(item.ship_date||'');onDirty(false);}}>변경 취소</button>
    </div>
  </div>;
}
