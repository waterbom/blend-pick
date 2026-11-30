type Props={baseGuests?:number;extraGuestFee?:number;extraGuestUnit?:string};

export default function GuestNotice({baseGuests,extraGuestFee,extraGuestUnit}:Props){
 const fee=extraGuestFee?.toLocaleString('ko-KR');
 return <ul className="dgs-important-notes" aria-label="독채 인원·요금 안내">
  <li><span>유아 무료</span><p><strong>36개월 미만 유아</strong>는 기준·최대 인원에서 제외됩니다.</p></li>
  {baseGuests!=null&&fee!=null&&<li><span>추가 인원</span><p>{baseGuests}인 초과 <strong>1인 {fee}원</strong> / {extraGuestUnit==='perNight'?'1박':'예약'} · 침구 포함</p></li>}
 </ul>;
}
