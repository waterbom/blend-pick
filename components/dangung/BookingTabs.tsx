'use client';

import { useEffect, useRef, useState } from 'react';
import DangungBooking from './Booking';
import PartyBooking from './PartyBooking';

const tabs=[{id:'house',label:'독채',anchor:'#booking'},{id:'party',label:'파티룸',anchor:'#party-booking'}] as const;
type Space=(typeof tabs)[number]['id'];

export default function BookingTabs({clientKey,contact}:{clientKey:string;contact:string}){
 const [active,setActive]=useState<Space>('house');
 const buttons=useRef<Record<Space,HTMLButtonElement|null>>({house:null,party:null});
 function choose(space:Space,focus=false){
  setActive(space);
  if(tabs.some(t=>t.anchor===location.hash))history.replaceState(null,'',tabs.find(t=>t.id===space)!.anchor);
  if(focus)buttons.current[space]?.focus();
 }
 useEffect(()=>{
  const onHash=()=>{const next=tabs.find(t=>t.anchor===location.hash);if(next)setActive(next.id);};
  onHash();
  window.addEventListener('hashchange',onHash);
  const onLink=(e:MouseEvent)=>{
   const link=(e.target as Element|null)?.closest<HTMLAnchorElement>('a[href="#booking"],a[href="#party-booking"]');
   if(!link||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.defaultPrevented)return;
   const selected=tabs.find(t=>t.anchor===link.hash);
   if(selected)setActive(selected.id);
  };
  document.addEventListener('click',onLink);
  return ()=>{window.removeEventListener('hashchange',onHash);document.removeEventListener('click',onLink);};
 },[]);
 return <section id="booking" className="booking-section dgs-booking-switch" aria-labelledby="booking-heading">
  <div id="party-booking" className="dgs-booking-anchor" aria-hidden="true"/>
  <div className="dgs-booking-sticky">
   <div className="dgs-space-header">
    <h2 id="booking-heading" tabIndex={-1}>단궁 예약 달력</h2>
    <p>별도 공간이라 같은 날에도 각각 예약할 수 있어요.</p>
    <div className="dgs-space-tabs" role="tablist" aria-label="예약 공간">
     {tabs.map(({id,label},index)=><button key={id} type="button" ref={el=>{buttons.current[id]=el;}} role="tab" id={`dangung-tab-${id}`} aria-selected={active===id}
      tabIndex={active===id?0:-1} aria-controls={`dangung-panel-${id}`} data-space={id} onClick={()=>choose(id)}
      onKeyDown={e=>{const next=e.key==='Home'?tabs[0]:e.key==='End'?tabs[1]:['ArrowLeft','ArrowRight'].includes(e.key)?tabs[1-index]:null;if(next){e.preventDefault();choose(next.id,true);}}}>
      <span className="dgs-space-dot" aria-hidden="true"/><span><strong>{label}</strong><small>하루 한 팀</small></span><span className="dgs-space-check" aria-hidden="true">{active===id?'✓':''}</span>
     </button>)}
    </div>
   </div>
   <div id="dangung-panel-house" role="tabpanel" aria-labelledby="dangung-tab-house" hidden={active!=='house'}><DangungBooking clientKey={clientKey} inlineCalendar/></div>
   <div id="dangung-panel-party" role="tabpanel" aria-labelledby="dangung-tab-party" hidden={active!=='party'}><PartyBooking contact={contact} active={active==='party'}/></div>
  </div>
 </section>;
}
