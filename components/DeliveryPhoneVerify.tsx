"use client";

import { useState } from "react";
import PhoneVerifyField from "@/components/PhoneVerifyField";

export default function DeliveryPhoneVerify({ mismatch }: { mismatch: boolean }) {
  const [phone, setPhone] = useState("");
  const [verified, setVerified] = useState(false);
  return (
    <section className="ds-card">
      {mismatch && <p role="alert" className="text-sm mb-3 text-red-700">인증한 번호로 이 주문을 찾을 수 없어요. 주문자 번호와 문자 링크를 확인해 주세요.</p>}
      <h2 className="font-bold text-lg">주문자 휴대폰 인증</h2>
      <p className="text-sm leading-6 mt-2 mb-5">주문할 때 입력한 번호로 인증하면 이 주문의 배송 상태를 확인할 수 있어요.</p>
      <label className="sr-only" htmlFor="delivery-phone">주문자 휴대폰 번호</label>
      <input className="ds-input" id="delivery-phone" type="tel" inputMode="tel" autoComplete="tel"
        value={phone} onChange={e => setPhone(e.target.value)} placeholder="010-0000-0000" />
      <PhoneVerifyField phone={phone} verified={verified} onVerified={() => {
        setVerified(true);
        window.location.reload();
      }} />
    </section>
  );
}
