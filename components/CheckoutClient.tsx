"use client";

import RequestedShipDate from "@/components/RequestedShipDate";
import { earliestShipDate, shipDateError, shippingMemoWithDate } from "@/lib/requested-ship-date";
import { validateBuyerName } from "@/lib/validate-name";
import { useState } from "react";
import { commerceParams } from "@/lib/analytics";
import { useMetaEvent } from "@/lib/use-meta-event";
import { loadTossPayments } from "@tosspayments/tosspayments-sdk";
import AddressSearchButton from "@/components/AddressSearchButton";
import PhoneVerifyField from "@/components/PhoneVerifyField";

interface Props {
  site?: import("@/lib/sites").SiteKey;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity?: number;
  optionIndex?: number | null;
  shippingCost: number;
  clientKey: string;
  phoneVerifyRequired?: boolean; // 비회원이면 휴대폰 인증 후 결제
  campaignId?: string;
  influencerId?: string;
  influencerName?: string;
}

export default function CheckoutClient({
  site,
  productId,
  productName,
  unitPrice,
  quantity = 1,
  optionIndex = null,
  shippingCost,
  clientKey,
  phoneVerifyRequired = false,
  campaignId,
  influencerId,
  influencerName,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const itemTotal = unitPrice * quantity;
  const totalAmount = itemTotal + shippingCost;
  useMetaEvent("InitiateCheckout", productId, commerceParams([{ id: productId, quantity, price: unitPrice }], totalAmount));

  const [form, setForm] = useState({
    customerName: "",
    customerPhone: "",
    customerEmail: "",
    shippingName: "",
    shippingPhone: "",
    shippingZipcode: "",
    shippingAddress: "",
    shippingAddress2: "",
    shippingMemo: "",
    requestedShipDate: "",
    sameAsBuyer: false,
  });
  const [dateError, setDateError] = useState("");
  const [memoCustom, setMemoCustom] = useState(false); // 배송 메모 "직접 입력" 모드

  function handleChange(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name, value, type } = e.target;
    const checked = type === "checkbox" ? (e.target as HTMLInputElement).checked : undefined;
    setForm((prev) => {
      const next = { ...prev, [name]: type === "checkbox" ? checked : value };
      if (name === "sameAsBuyer" && checked) {
        next.shippingName = prev.customerName;
        next.shippingPhone = prev.customerPhone;
      }
      return next;
    });
  }

  async function handlePay() {
    if (phoneVerifyRequired && !phoneVerified) {
      alert("비회원 주문은 휴대폰 인증 후 결제할 수 있어요.");
      return;
    }
    if (!form.customerName || !form.customerPhone) {
      alert("구매자 이름과 연락처를 입력해주세요.");
      return;
    }
      const nameError = validateBuyerName(form.customerName);
      if (nameError) { alert(nameError); return; }
    if (!form.shippingAddress || !form.shippingZipcode) {
      alert("배송지를 입력해주세요.");
      return;
    }

    const error = shipDateError(form.requestedShipDate, earliestShipDate([], Date.now(), site), site);
    if (error) {
      setDateError(error);
      document.getElementById("requested-ship-date")?.focus();
      return;
    }
    setLoading(true);

    const checkoutData = {
      productId,
      productName,
      unitPrice,
      quantity,
      optionIndex,
      shippingCost,
      totalAmount,
      campaignId: campaignId || null,
      influencerId: influencerId || null,
      influencerName: influencerName || null,
      customerName: form.customerName,
      customerPhone: form.customerPhone,
      customerEmail: form.customerEmail,
      shippingName: form.shippingName || form.customerName,
      shippingPhone: form.shippingPhone || form.customerPhone,
      shippingZipcode: form.shippingZipcode,
      shippingAddress: form.shippingAddress,
      shippingAddress2: form.shippingAddress2,
      shippingMemo: shippingMemoWithDate(form.shippingMemo, form.requestedShipDate),
    };
    sessionStorage.setItem("checkoutData", JSON.stringify(checkoutData));

    const orderId = crypto.randomUUID();

    try {
      const tossPayments = await loadTossPayments(clientKey);
      const payment = tossPayments.payment({ customerKey: "ANONYMOUS" });
      await payment.requestPayment({
        method: "CARD",
        amount: { currency: "KRW", value: totalAmount },
        orderId,
        orderName: productName,
        successUrl: `${window.location.origin}/checkout/success`,
        failUrl: `${window.location.origin}/checkout/fail`,
        customerName: form.customerName,
        customerEmail: form.customerEmail || undefined,
        customerMobilePhone: form.customerPhone.replace(/-/g, ""),
      });
    } catch (e) {
      console.error(e);
      setLoading(false);
    }
  }

  const inputClass = "ds-input";
  const inputStyle = {};
  const focusOn = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.borderColor = "var(--accent-hover)");
  const focusOff = (e: React.FocusEvent<HTMLInputElement>) => (e.target.style.borderColor = "#E4E1D6");

  return (
    <div className="space-y-9">
      {/* 구매자 정보 */}
      <section>
        <div className="ds-section-title">구매자 정보</div>
        <div className="space-y-3.5 pt-5">
          {[
            { name: "customerName", label: "이름 *", placeholder: "홍길동" },
            { name: "customerPhone", label: "연락처 *", placeholder: "010-0000-0000" },
            { name: "customerEmail", label: "이메일 (선택)", placeholder: "example@email.com" },
          ].map(({ name, label, placeholder }) => (
            <div key={name}>
              <label className="ds-label">{label}</label>
              <input
                name={name}
                value={(form as any)[name]}
                onChange={handleChange}
                placeholder={placeholder}
                className={inputClass}
                style={inputStyle}
                onFocus={focusOn}
                onBlur={focusOff}
              />
              {name === "customerPhone" && phoneVerifyRequired && (
                <PhoneVerifyField phone={form.customerPhone} verified={phoneVerified} onVerified={() => setPhoneVerified(true)} />
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 배송지 정보 */}
      <section>
        <div className="ds-section-title">
          <span>배송 정보</span>
          <label className="flex items-center gap-1.5 text-xs font-sans cursor-pointer tracking-normal" style={{ color: "var(--accent)", fontWeight: 600 }}>
            <input type="checkbox" name="sameAsBuyer" checked={form.sameAsBuyer} onChange={handleChange} />
            구매자 정보와 동일
          </label>
        </div>
        <div className="space-y-3.5 pt-5">
          <div className="grid grid-cols-2 gap-3">
            {[
              { name: "shippingName", label: "받는 분 *", placeholder: "홍길동" },
              { name: "shippingPhone", label: "연락처 *", placeholder: "010-0000-0000" },
            ].map(({ name, label, placeholder }) => (
              <div key={name}>
                <label className="ds-label">{label}</label>
                <input
                  name={name}
                  value={(form as any)[name]}
                  onChange={handleChange}
                  placeholder={placeholder}
                  className={inputClass}
                  style={inputStyle}
                  onFocus={focusOn}
                  onBlur={focusOff}
                />
              </div>
            ))}
          </div>
          <div>
            <AddressSearchButton
              onSelect={(zip, addr) =>
                setForm((prev) => ({ ...prev, shippingZipcode: zip, shippingAddress: addr }))
              }
            />
            {form.shippingZipcode && (
              <p className="text-xs mt-1.5 tnum" style={{ color: "var(--text-muted)" }}>
                [{form.shippingZipcode}] {form.shippingAddress}
              </p>
            )}
          </div>
          <div style={{ display: "none" }}>
            <input name="shippingZipcode" value={form.shippingZipcode} onChange={handleChange} readOnly />
            <input name="shippingAddress" value={form.shippingAddress} onChange={handleChange} readOnly />
          </div>
          <div>
            <label className="ds-label">상세주소</label>
            <input name="shippingAddress2" value={form.shippingAddress2} onChange={handleChange} placeholder="101동 101호" className={inputClass} style={inputStyle} onFocus={focusOn} onBlur={focusOff} />
          </div>
          <RequestedShipDate hideUnavailableDays={site === "sanjipick"} value={form.requestedShipDate} min={earliestShipDate([], Date.now(), site)}
            error={dateError}
            onChange={requestedShipDate => {
              setDateError("");
              setForm(prev => ({ ...prev, requestedShipDate }));
            }} />
          <div>
            <label className="ds-label">배송 메모</label>
            <select value={memoCustom ? "__custom__" : form.shippingMemo}
              onChange={(e) => {
                if (e.target.value === "__custom__") { setMemoCustom(true); setForm((p) => ({ ...p, shippingMemo: "" })); }
                else { setMemoCustom(false); setForm((p) => ({ ...p, shippingMemo: e.target.value })); }
              }}
              className={inputClass} style={{ ...inputStyle, appearance: "auto" }}>
              <option value="">선택 안함</option>
              <option value="문 앞에 놔주세요">문 앞에 놔주세요</option>
              <option value="경비실에 맡겨주세요">경비실에 맡겨주세요</option>
              <option value="배송 전 연락 부탁드려요">배송 전 연락 부탁드려요</option>
              <option value="__custom__">직접 입력...</option>
            </select>
            {memoCustom && (
              <input name="shippingMemo" value={form.shippingMemo} onChange={handleChange}
                placeholder="배송 메모를 입력해주세요 (예: 부재 시 문 앞)" maxLength={100}
                className={`${inputClass} mt-2`} style={inputStyle} />
            )}
          </div>
        </div>
      </section>

      {/* 결제 금액 요약 + 버튼 */}
      <section>
        <div className="ds-card">
          <div className="px-6 py-5 ds-serif font-semibold text-base" style={{ borderBottom: "1px solid #E4E1D6", color: "#1C2418" }}>
            결제 금액
          </div>
          <div className="px-6 py-5 flex flex-col gap-3 text-[13px]">
            <div className="flex justify-between">
              <span style={{ color: "#6B7263" }}>상품 금액{quantity > 1 ? ` (${unitPrice.toLocaleString()}원 × ${quantity})` : ""}</span>
              <span className="ds-mono font-semibold">{itemTotal.toLocaleString()}원</span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "#6B7263" }}>배송비</span>
              <span className="ds-mono font-semibold" style={shippingCost === 0 ? { color: "var(--accent)" } : undefined}>
                {shippingCost === 0 ? "무료" : `${shippingCost.toLocaleString()}원`}
              </span>
            </div>
          </div>
          <div className="flex justify-between items-baseline px-6 py-4" style={{ background: "var(--surface-soft)", borderTop: "2px solid var(--accent-hover)" }}>
            <span className="text-xs" style={{ letterSpacing: "0.14em", color: "#7A8B6F" }}>총 결제 금액</span>
            <span className="font-bold text-2xl" style={{ color: "#1C2418" }}>{totalAmount.toLocaleString()}원</span>
          </div>
        </div>

        <button
          onClick={handlePay}
          disabled={loading}
          className="ds-btn ds-btn-primary w-full mt-3.5"
          style={{ height: "56px", fontSize: "15px" }}
        >
          {loading ? "처리 중..." : `${totalAmount.toLocaleString()}원 결제하기`}
        </button>
      </section>
    </div>
  );
}
