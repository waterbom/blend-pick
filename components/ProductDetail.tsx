"use client";

import { useState, useEffect } from "react";
import FallbackImg from "@/components/FallbackImg";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { shopUnitPrice } from "@/lib/shop-price";
import { productShippingFee, shippingLabel } from "@/lib/shipping";
import ReviewSection, { type ReviewSummary } from "@/components/ReviewSection";
import DsSelect from "@/components/DsSelect";
import RollingWon from "@/components/RollingWon";
import { useShipDates } from "@/components/ShipDatePicker";
import type { ShipConfig } from "@/lib/ship-dates";
import { expectedShipLabel } from "@/lib/checkout-draft";
import { addGuestItems } from "@/lib/guest-cart";
import { useSiteKey } from "@/components/SiteContext";
import { submitCartItems } from "@/lib/buyer-flow";
import { commerceParams, trackCartAdded } from "@/lib/analytics";
import { useMetaEvent } from "@/lib/use-meta-event";
import GroupbuyCalendar from "@/components/blend/GroupbuyCalendar";
import calendarStyles from "@/components/blend/GroupbuyCalendar.module.css";
import ProductFactsCard from "@/components/ProductFactsCard";
import ShoppingHelpLinks from "@/components/ShoppingHelpLinks";
import ProductHeading from "@/components/blend/ProductHeading";

function buildCheckoutUrl(productId: string, optionId: string | null, quantity: number, influencerId?: string | null) {
  const params = new URLSearchParams({ quantity: String(quantity) });
  if (optionId) params.set("optionId", optionId);
  if (influencerId) params.set("inf", influencerId); // 인플루언서 귀속 유지
  return `/products/${productId}/checkout?${params.toString()}`;
}

interface Product {
  product_facts?: unknown;
  expected_ship_date?:string|null;
  id: string;
  name: string;
  brand: string;
  category: string;
  description: string | null;
  price: number;
  original_price: number | null;
  stock: number;
  status: string;
  shipping_type: string;
  shipping_cost: number;
  free_shipping_threshold: number | null;
  per_unit_shipping_cost?: number | null;
  island_shipping_cost?:number|null; remote_zipcodes?:string|null; installation_cost?:number|null;
  main_image: string | null;
}

interface ProductImage {
  id: string;
  url: string;
  sort_order: number;
}

interface ProductOption {
  id: string;
  name: string;
  value: string;
  extra_price: number;
  stock: number;
  sort_order: number;
  is_active: boolean;
}

// 옵션 구매 가능 여부: 판매중이고 재고가 있어야 함
function optUnavailable(o: ProductOption) {
  return !o.is_active || o.stock === 0;
}
function optLabel(o: ProductOption, productSoldout = false) {
  if (!o.is_active) return " · 판매중지";
  if (productSoldout || o.stock === 0) return " · 품절";
  return "";
}

interface Review {
  id: string;
  buyer_name: string;
  rating: number;
  content: string;
  images: string[] | null;
  created_at: string;
  option_label?: string | null;
  helpful_count?: number;
}

// 선택한 옵션 한 줄(네이버식 옵션 조합) — 옵션마다 독립 수량 + 라인별 추가옵션(수량)
interface SelectedLine {
  optionId: string;
  qty: number;
  addons: Record<string, number>; // 추가옵션 id → 수량 (이 옵션 라인에 붙는 추가상품)
}

// 추가옵션(추가상품)
interface ProductAddon {
  id: string;
  name: string;
  extra_price: number;
}

export default function ProductDetail({
  shipChoices=null,
  product,
  images,
  options,
  addons,
  addonMulti,
  reviews,
  influencerId,
  saleState: initialSaleState = "open",
  openLabel = "",
  saleStartMs = null,
  saleEndMs = null,
  initialNowMs,
  loggedIn = false,
  reviewSummary,
}: {
  shipChoices?: ShipConfig;
  product: Product;
  images: ProductImage[];
  options: ProductOption[];
  addons: ProductAddon[];
  addonMulti: boolean;
  reviews: Review[];
  influencerId?: string | null;
  saleState?: "upcoming" | "open" | "ended"; // 판매 시간창 (서버 판정)
  openLabel?: string; // 오픈 예정 시각 표시용 "7/22 19:00"
  saleStartMs?: number | null; // 판매 시작 시각 (epoch ms) — 페이지 열어둔 채로 오픈되면 자동 활성화
  saleEndMs?: number | null;
  initialNowMs?: number; // Keep the calendar's first KST date identical during SSR and hydration.
  loggedIn?: boolean; // 리뷰 작성 폼에서 비회원 인증 노출 여부
  reviewSummary?: ReviewSummary;
}) {
  const router = useRouter();
  useMetaEvent("ViewContent", product.id, commerceParams([{ id: product.id, quantity: 1, price: product.price }]));
  const siteKey = useSiteKey();
  const [lines, setLines] = useState<SelectedLine[]>([]);
  const [quantity, setQuantity] = useState(1); // 옵션 없는 상품용
  const [soloAddons, setSoloAddons] = useState<Record<string, number>>({}); // 옵션 없는 상품용 추가옵션 (id → 수량)
  const [cartLoading, setCartLoading] = useState(false);
  const [cartDone, setCartDone] = useState(false);
  const [cartError, setCartError] = useState("");
  const [buyLoading, setBuyLoading] = useState(false);

  useEffect(() => {
    const key = `purchase-resume:${product.id}`;
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      sessionStorage.removeItem(key);
      const saved = JSON.parse(raw);
      if (!Number.isFinite(saved.at) || Date.now() - saved.at > 30 * 60_000) return;
      if (Number.isSafeInteger(saved.quantity) && saved.quantity > 0) setQuantity(Math.min(saved.quantity, product.stock < 0 ? saved.quantity : product.stock));
      if (Array.isArray(saved.lines)) setLines(saved.lines.flatMap((line: SelectedLine) => {
        const option = options.find(o => o.id === line.optionId && !optUnavailable(o));
        if (!option || !Number.isSafeInteger(line.qty) || line.qty < 1) return [];
        return [{ optionId: option.id, qty: Math.min(line.qty, option.stock < 0 ? line.qty : option.stock), addons: {} }];
      }));
      setCartError("선택한 상품을 복원했습니다. 옵션과 수량을 확인한 뒤 장바구니에 담아주세요.");
    } catch { /* Storage unavailable: product remains usable. */ }
  }, [product.id, product.stock, options]);

  // 맨 위로 버튼 — 한 화면 이상 내려가면 우하단에 표시 (기존 플로팅 버튼들 위)
  const [showTop, setShowTop] = useState(false);
  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 600);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // 판매 시간창 실시간 판정 — 페이지를 열어둔 채 오픈 시각이 되면 새로고침 없이 버튼이 활성화됨
  // (서버가 준 시각 기준, 결제 승인 단계에서 서버가 한 번 더 검증하므로 기기 시계가 빨라도 안전)
  const [nowMs, setNowMs] = useState(() => initialNowMs ?? Date.now());
  useEffect(() => {
    const hasSchedule = !!shipChoices || saleStartMs != null || saleEndMs != null;
    if (!hasSchedule && siteKey !== "blendpick") return;
    const id = setInterval(() => setNowMs(Date.now()), hasSchedule ? 1000 : 60_000);
    return () => clearInterval(id);
  }, [saleStartMs, saleEndMs, siteKey, shipChoices]);
  const saleState: "upcoming" | "open" | "ended" =
    product.status === "ended" || (saleEndMs != null && saleEndMs < nowMs)
      ? "ended"
      : saleStartMs == null && saleEndMs == null
      ? initialSaleState
      : saleStartMs != null && saleStartMs > nowMs
        ? "upcoming"
        : "open";
  // 오픈 24시간 이내면 남은 시간 카운트다운 표시
  const countdown = (() => {
    if (saleState !== "upcoming" || saleStartMs == null) return "";
    const left = saleStartMs - nowMs;
    if (left > 24 * 3600e3) return "";
    const h = Math.floor(left / 3600e3), m = Math.floor((left % 3600e3) / 60e3), s = Math.floor((left % 60e3) / 1e3);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")} 남음`;
  })();

  const hasOptions = options.length > 0;
  const optById = (id: string) => options.find((o) => o.id === id);
  const isSoldout = product.status === "soldout" || product.stock === 0;
  const discount =
    product.original_price && product.original_price > product.price
      ? Math.round((1 - product.price / product.original_price) * 100)
      : null;

  // 옵션 상품: 선택 라인 합계 / 옵션 없는 상품: 기본가 × 수량
  const linesTotal = lines.reduce((sum, l) => {
    const o = optById(l.optionId);
    return sum + shopUnitPrice(product.price, o?.extra_price, true) * l.qty;
  }, 0);
  const itemsTotal = hasOptions ? linesTotal : product.price * quantity;
  const totalCount = hasOptions ? lines.reduce((s, l) => s + l.qty, 0) : quantity;

  // 배송비 — 어드민 설정(무료/유료/조건부/건별) 전부 반영. 건별은 수량 2개째부터 건당 추가
  const shippingCost = productShippingFee(product, Math.max(1, totalCount), itemsTotal);

  // 추가옵션: 옵션 상품은 라인(옵션)마다 따로, 옵션 없는 상품은 상품 전체에 담는다
  const hasAddons = addons.length > 0;
  const mainSelected = hasOptions ? lines.length > 0 : true;
  const addonById = (id: string) => addons.find((a) => a.id === id);
  const picked = (m: Record<string, number>) => Object.entries(m).filter(([, q]) => q > 0);
  const addonSum = (m: Record<string, number>) =>
    picked(m).reduce((s, [id, q]) => s + (addonById(id)?.extra_price ?? 0) * q, 0);
  const addonQtySum = (m: Record<string, number>) => picked(m).reduce((s, [, q]) => s + q, 0);
  const addonsTotal = hasOptions
    ? lines.reduce((s, l) => s + addonSum(l.addons), 0)
    : addonSum(soloAddons);
  const addonCount = hasOptions
    ? lines.reduce((s, l) => s + addonQtySum(l.addons), 0)
    : addonQtySum(soloAddons);
  const grandTotal = itemsTotal + addonsTotal;

  // 추가옵션 수량 변경 (0 = 해제) — 단일 선택 모드면 같은 묶음의 다른 추가옵션 해제
  const nextAddonMap = (prev: Record<string, number>, addonId: string, qty: number) => {
    const next = !addonMulti && qty > 0 ? { [addonId]: qty } : { ...prev, [addonId]: qty };
    if (qty <= 0) delete next[addonId];
    return next;
  };
  function setLineAddon(optionId: string, addonId: string, qty: number) {
    setLines((prev) =>
      prev.map((l) => (l.optionId === optionId ? { ...l, addons: nextAddonMap(l.addons, addonId, qty) } : l))
    );
  }
  function setSoloAddon(addonId: string, qty: number) {
    setSoloAddons((prev) => nextAddonMap(prev, addonId, qty));
  }

  const anySelectedSoldout = lines.some((l) => {
    const o = optById(l.optionId);
    return !o || optUnavailable(o);
  });
  const saleClosed = saleState !== "open"; // 오픈 전이거나 종료됨
  const shippingDays = useShipDates(shipChoices,hasOptions
    ? lines.map(l=>({...l,label:optById(l.optionId)?.value})) : [{optionId:null,qty:quantity}],nowMs);
  const canBuy =
    shippingDays.ready && product.status === "active" && !saleClosed && !isSoldout && (hasOptions ? lines.length > 0 && !anySelectedSoldout : true);

  // 옵션 셀렉트는 커스텀 DsSelect(버튼+상태 기반) — 기본 <select> 전용이던
  // iOS 뒤로가기 폼 복원(absorb) 대응이 원천적으로 불필요해져 함께 제거했다.

  // 드롭다운에서 옵션 추가 (이미 담긴 옵션은 무시)
  function addLine(optionId: string) {
    if (!optionId) return;
    setLines((prev) =>
      prev.some((l) => l.optionId === optionId) ? prev : [...prev, { optionId, qty: 1, addons: {} }]
    );
  }
  function setLineQty(optionId: string, qty: number) {
    setLines((prev) =>
      prev.map((l) => (l.optionId === optionId ? { ...l, qty: Math.max(1, qty) } : l))
    );
  }
  function removeLine(optionId: string) {
    setLines((prev) => prev.filter((l) => l.optionId !== optionId));
  }

  async function handleAddCart() {
    if (!canBuy || cartLoading) return;
    if (addonCount > 0) {
      setCartError("추가상품을 함께 선택한 주문은 ‘바로 구매’로 진행해주세요. 선택한 구성은 그대로 주문서에 전달됩니다.");
      return;
    }
    setCartLoading(true);
    setCartDone(false);
    setCartError("");
    try {
      const payloads = hasOptions
        ? lines.map((l) => ({ product_id: product.id, option_id: l.optionId, ship_date:shippingDays.get(l.optionId), quantity: l.qty }))
        : [{ product_id: product.id, option_id: null, ship_date:shippingDays.get(null), quantity }];
      const result = await submitCartItems(payloads, body => fetch("/api/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }));
      trackCartAdded(payloads.slice(0, result.completed), product, options);
      if (result.error) {
        const remaining = hasOptions ? lines.slice(result.completed) : lines;
        if (hasOptions && result.completed) setLines(remaining);
        setCartError(`${result.completed ? `${result.completed}개 옵션은 담겼습니다. ` : ""}${result.error}`);
        if (result.unauthorized) {
          try {
            addGuestItems(siteKey, payloads.slice(result.completed).map(body => {
              const o = options.find(o => o.id === body.option_id);
              return {...product,...body,option_name:o?.name||null,option_value:o?.value||null,extra_price:o?.extra_price??null};
            }));
            trackCartAdded(payloads.slice(result.completed), product, options);
            setCartError("");setCartDone(true);
          } catch { setCartError("브라우저에 장바구니를 저장하지 못했습니다. 바로 구매로 진행해주세요."); }
        }
        return;
      }
      setCartDone(true);
      setTimeout(() => setCartDone(false), 2000);
    } finally {
      setCartLoading(false);
    }
  }

  function handleBuyNow() {
    if (!canBuy) return;

    // 추가옵션이 선택되지 않았고 옵션도 없는 단일상품 → 기존 단일 결제 흐름
    if (addonCount === 0 && !hasOptions && !shipChoices) {
      router.push(buildCheckoutUrl(product.id, null, quantity, influencerId));
      return;
    }

    // 그 외(옵션 상품 or 추가옵션 포함) → 장바구니 결제 흐름(cartCheckoutData)으로 통일
    setBuyLoading(true);
    const base = {
      brand: product.brand,
      main_image: product.main_image,
      shipping_type: product.shipping_type,
      shipping_cost: product.shipping_cost,
      free_shipping_threshold: product.free_shipping_threshold,
      per_unit_shipping_cost: product.per_unit_shipping_cost ?? null,
      status: product.status,
    };
    // 메인 상품 items
    const mainItems = hasOptions
      ? lines.map((l) => {
          const o = optById(l.optionId)!;
          return {
            id: crypto.randomUUID(), // 실제 장바구니 행 아님 → cart 삭제 시 no-op
            product_id: product.id,
            name: product.name,
            price: product.price,
            ...base,
            stock: product.stock,
            option_id: o.id,
            ship_date: shippingDays.get(o.id),
            option_name: o.name,
            option_value: o.value,
            extra_price: o.extra_price,
            quantity: l.qty,
          };
        })
      : [{
          id: crypto.randomUUID(),
          product_id: product.id,
          name: product.name,
          price: product.price,
          ...base,
          stock: product.stock,
          option_id: null,
          ship_date: shippingDays.get(null),
          option_name: null,
          option_value: null,
          extra_price: null,
          quantity,
        }];
    // 추가옵션 items (product_id 없음, 고정가) — 옵션 상품은 어느 옵션에 붙는지 이름에 표기
    const addonEntries: { addon: ProductAddon; qty: number; parentOption: string|null; optionValue: string | null }[] = hasOptions
      ? lines.flatMap((l) =>
          picked(l.addons).map(([id, qty]) => ({
            addon: addonById(id)!,
            qty,
            parentOption: l.optionId,
            optionValue: optById(l.optionId)?.value ?? null,
          }))
        )
      : picked(soloAddons).map(([id, qty]) => ({ addon: addonById(id)!, qty, parentOption:null, optionValue: null }));
    const addonItems = addonEntries.map(({ addon: a, qty, parentOption, optionValue }) => ({
      id: crypto.randomUUID(),
      product_id: null,
      is_addon: true,
      parent_option_id:parentOption, ship_date:shippingDays.get(parentOption),
      name: `[추가] ${a.name}${optionValue ? ` — ${optionValue}` : ""}`,
      price: a.extra_price,
      ...base,
      stock: 9999,
      option_id: null,
      option_name: null,
      option_value: null,
      extra_price: null,
      quantity: qty,
    }));
    const items = [...mainItems, ...addonItems];
    sessionStorage.setItem(
      "cartCheckoutData",
      JSON.stringify({ fromCart:false, items, totalAmount: grandTotal, shippingCost, influencerId: influencerId ?? null })
    );
    router.push("/cart/checkout");
  }

  const stepBtn = "w-9 h-9 flex items-center justify-center text-lg transition-colors hover:bg-gray-50";

  return (
    <div className={`product-detail-shell ${siteKey === "blendpick" ? calendarStyles.detailShell : "max-w-5xl mx-auto px-6 py-10"}`}>
      {/* 브레드크럼 */}
      <div className="flex items-center gap-2 text-xs mb-6" style={{ color: "var(--text-muted)" }}>
        <Link href="/products" className="hover:underline">Products</Link>
        <span>›</span>
        <span>{product.category}</span>
        <span>›</span>
        <span style={{ color: "var(--text-primary)" }}>{product.name}</span>
      </div>

      <div className={`product-detail-top ${siteKey === "blendpick" ? calendarStyles.topLayout : ""}`}>
      {siteKey === "blendpick" && <ProductHeading name={product.name} brand={product.brand} category={product.category} saleState={saleState} saleStartMs={saleStartMs} saleEndMs={saleEndMs} nowMs={nowMs} soldOut={isSoldout} reviewSummary={reviewSummary} />}
      <div className="product-detail-layout grid grid-cols-1 md:grid-cols-2 gap-10 mb-16">
        {/* 대표 이미지 */}
        <div
          className="product-media relative w-full self-start overflow-hidden"
          style={{ background: "var(--cream-dark)", border: "1px solid #E4E1D6" }}
        >
          <FallbackImg
            src={images[0]?.url}
            alt={product.name}
            className="product-media-image w-full h-full object-contain"
            loading="eager"
            fetchPriority="high"
          />
          {isSoldout && (
            <div className="absolute inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.45)" }}>
              <span className="text-white text-lg font-bold">품절</span>
            </div>
          )}
          {discount && !isSoldout && (
            <span className="absolute top-0 left-0 text-white text-xs"
              style={{ background: "#244B1F", padding: "8px 14px", fontFamily: "'IBM Plex Mono', monospace", fontWeight: 600 }}>
              -{discount}%
            </span>
          )}
        </div>

        {/* 정보 영역 */}
        <div className="flex flex-col">
          {siteKey !== "blendpick" && <><p className="text-xs font-medium mb-1" style={{ color: "var(--text-muted)" }}>{product.brand}</p>
          <h1 className="mb-4" style={{ color: "var(--text-primary)", font: "600 26px/1.45 'Noto Serif KR', serif" }}>
            {product.name}
          </h1></>}

          {/* 가격 (기본가) — 할인율은 상품 목록과 같은 딥 그린 */}
          {hasOptions && <p className="mb-1 text-xs" style={{ color: "var(--text-secondary)" }}>상품 표시가 · 선택한 구성의 가격은 옵션에서 확인</p>}
          <div className="flex items-end gap-2.5 mb-4 tnum">
            {discount && (
              <span className="text-xl font-extrabold mb-0.5" style={{ color: "#244B1F" }}>
                {discount}%
              </span>
            )}
            <span className="text-3xl font-extrabold" style={{ color: "var(--text-primary)" }}>
              {product.price.toLocaleString()}원
            </span>
            {product.original_price && product.original_price > product.price && (
              <span className="text-sm line-through mb-1" style={{ color: "var(--text-muted)" }}>
                {product.original_price.toLocaleString()}원
              </span>
            )}
          </div>

          <p className="text-sm mt-3">{shipChoices ? "옵션과 수량 선택 후 출고일 지정" : expectedShipLabel(product.expected_ship_date)}</p>
          {/* 배송 */}
          <div className="py-3 mb-4 text-sm" style={{ borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)", color: "var(--text-secondary)" }}>
            {shippingLabel(product)}
          </div>

          <ProductFactsCard facts={product.product_facts} />
          <ShoppingHelpLinks />

          {/* 옵션 선택 (드롭다운 → 다중 라인) */}
          {hasOptions && (
            <div className="mb-4">
              <label className="text-xs font-medium block mb-1.5" style={{ color: "var(--text-secondary)" }}>
                옵션 선택 <span style={{ color: "var(--sale)" }}>(필수) *</span>
              </label>
              {/* 상품이 품절/오픈 전이어도 옵션·가격은 확인 가능 — 구매만 canBuy 로 차단.
                  옵션가는 그 자체가 판매 단가 — 기본가 대비 증감은 라벨, 실제 단가는 우측 힌트로 */}
              <DsSelect
                options={options.map((o) => {
                  const diff = o.extra_price - product.price;
                  const diffLabel = diff === 0 ? "" : diff > 0 ? ` (+${diff.toLocaleString()}원)` : ` (−${(-diff).toLocaleString()}원)`;
                  return {
                    value: o.id,
                    label: `${o.value}${diffLabel}`,
                    hint: optUnavailable(o)
                      ? (!o.is_active ? "판매중지" : "품절")
                      : `${shopUnitPrice(product.price, o.extra_price, true).toLocaleString()}원`,
                    disabled: optUnavailable(o),
                  };
                })}
                placeholder="옵션을 선택하세요"
                onChange={addLine}
              />

              {/* 선택된 옵션 라인 */}
              {lines.length > 0 && (
                <div className="space-y-2 mt-3">
                  {lines.map((l) => {
                    const o = optById(l.optionId);
                    if (!o) return null;
                    const lineUnit = shopUnitPrice(product.price, o.extra_price, true);
                    return (
                      <div key={l.optionId} className="p-3" style={{ background: "#F6F4EE", border: "1px solid #E4E1D6" }}>
                        <div className="flex items-start justify-between gap-2 mb-2.5">
                          <span className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>{o.value}</span>
                          <button
                            onClick={() => removeLine(l.optionId)}
                            className="shrink-0 leading-none transition-colors hover:text-black"
                            style={{ color: "#8B927F", fontFamily: "'IBM Plex Mono', monospace", fontSize: "10px", letterSpacing: ".16em" }}
                            aria-label="옵션 삭제"
                          >
                            REMOVE
                          </button>
                        </div>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center overflow-hidden" style={{ border: "1px solid #E4E1D6", background: "#fff" }}>
                            <button onClick={() => setLineQty(l.optionId, l.qty - 1)} className="w-8 h-8 flex items-center justify-center text-base transition-colors hover:bg-gray-50" style={{ color: "var(--text-secondary)" }}>−</button>
                            <span className="w-9 text-center text-sm font-medium tnum" style={{ color: "var(--text-primary)" }}>{l.qty}</span>
                            <button onClick={() => setLineQty(l.optionId, l.qty + 1)} className="w-8 h-8 flex items-center justify-center text-base transition-colors hover:bg-gray-50" style={{ color: "var(--text-secondary)" }}>+</button>
                          </div>
                          <span className="text-sm font-bold tnum" style={{ color: "var(--text-primary)" }}>{(lineUnit * l.qty + addonSum(l.addons)).toLocaleString()}원</span>
                        </div>

                        {/* 이 옵션에 붙는 추가옵션 — 옵션(라인)마다 따로 담고 수량도 각자 */}
                        {hasAddons && (
                          <div className="mt-2.5 pt-2.5 space-y-1.5" style={{ borderTop: "1px dashed var(--line)" }}>
                            <p className="text-[11px] font-semibold m-0" style={{ color: "var(--text-muted)" }}>
                              추가옵션{!addonMulti && " (1종만 선택 가능)"}
                            </p>
                            {addons.map((a) => {
                              const q = l.addons[a.id] ?? 0;
                              return (
                                <div key={a.id} className="flex items-center gap-2">
                                  <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                                    <input type="checkbox" checked={q > 0}
                                      onChange={() => setLineAddon(l.optionId, a.id, q > 0 ? 0 : 1)}
                                      className="w-4 h-4 shrink-0" style={{ accentColor: "var(--accent)" }} />
                                    <span className="text-xs truncate" style={{ color: "var(--text-primary)" }}>{a.name}</span>
                                  </label>
                                  {q > 0 && (
                                    <div className="flex items-center overflow-hidden shrink-0" style={{ border: "1px solid #E4E1D6", background: "#fff" }}>
                                      <button onClick={() => setLineAddon(l.optionId, a.id, q - 1)} className="w-6 h-6 flex items-center justify-center text-sm" style={{ color: "var(--text-secondary)" }}>−</button>
                                      <span className="w-6 text-center text-xs font-medium tnum" style={{ color: "var(--text-primary)" }}>{q}</span>
                                      <button onClick={() => setLineAddon(l.optionId, a.id, q + 1)} className="w-6 h-6 flex items-center justify-center text-sm" style={{ color: "var(--text-secondary)" }}>+</button>
                                    </div>
                                  )}
                                  <span className="text-xs font-semibold tnum shrink-0" style={{ color: "var(--text-secondary)" }}>
                                    +{(a.extra_price * Math.max(q, 1)).toLocaleString()}원
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 수량 (옵션 없는 상품만) */}
          {!hasOptions && !isSoldout && (
            <div className="flex items-center gap-3 mb-4">
              <span className="text-sm" style={{ color: "var(--text-secondary)" }}>수량</span>
              <div className="flex items-center overflow-hidden" style={{ border: "1px solid #E4E1D6" }}>
                <button onClick={() => setQuantity((q) => Math.max(1, q - 1))} className={stepBtn} style={{ color: "var(--text-secondary)" }}>−</button>
                <span className="w-10 text-center text-sm font-medium" style={{ color: "var(--text-primary)" }}>{quantity}</span>
                <button onClick={() => setQuantity((q) => q + 1)} className={stepBtn} style={{ color: "var(--text-secondary)" }}>+</button>
              </div>
            </div>
          )}

          {/* 추가옵션(추가상품) — 옵션 없는 상품 전용 (옵션 상품은 각 옵션 카드 안에서 담음) */}
          {hasAddons && !isSoldout && !hasOptions && (
            <div className="mb-4">
              <p className="text-sm font-semibold mb-2" style={{ color: "var(--text-secondary)" }}>
                추가옵션 {!addonMulti && <span className="text-xs font-normal text-gray-400">(1종만 선택 가능)</span>}
              </p>
              <div className="space-y-1.5">
                {addons.map((a) => {
                  const q = soloAddons[a.id] ?? 0;
                  return (
                    <div key={a.id} className="flex items-center gap-2 py-1">
                      <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={q > 0}
                          onChange={() => setSoloAddon(a.id, q > 0 ? 0 : 1)}
                          className="w-4 h-4 shrink-0"
                          style={{ accentColor: "var(--accent)" }}
                        />
                        <span className="text-sm truncate" style={{ color: "var(--text-primary)" }}>{a.name}</span>
                      </label>
                      {q > 0 && (
                        <div className="flex items-center overflow-hidden shrink-0" style={{ border: "1px solid #E4E1D6", background: "#fff" }}>
                          <button onClick={() => setSoloAddon(a.id, q - 1)} className="w-7 h-7 flex items-center justify-center text-sm" style={{ color: "var(--text-secondary)" }}>−</button>
                          <span className="w-7 text-center text-xs font-medium tnum" style={{ color: "var(--text-primary)" }}>{q}</span>
                          <button onClick={() => setSoloAddon(a.id, q + 1)} className="w-7 h-7 flex items-center justify-center text-sm" style={{ color: "var(--text-secondary)" }}>+</button>
                        </div>
                      )}
                      <span className="text-sm font-semibold tnum shrink-0" style={{ color: "var(--text-secondary)" }}>
                        +{(a.extra_price * Math.max(q, 1)).toLocaleString()}원
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 합계 */}
          {shippingDays.picker}
          {(itemsTotal > 0 && (hasOptions ? lines.length > 0 : true)) && (
            <div className="flex items-baseline justify-between mb-5 pt-1">
              <span className="text-sm" style={{ color: "var(--text-secondary)" }}>
                상품 {totalCount}개 · 배송·설치비 별도{addonCount > 0 ? ` + 추가옵션 ${addonCount}개` : ""}
              </span>
              <RollingWon value={grandTotal} size={28} color="#1C2418" />
            </div>
          )}

          {saleState === "ended" && (
            <p className="mb-3 rounded-lg px-4 py-3 text-sm font-semibold" style={{ color: "#9f3038", background: "#fff3f2", border: "1px solid #e3b7bb" }}>
              마감된 공구예요. 상품 정보는 확인할 수 있지만 구매는 할 수 없어요.
            </p>
          )}

          {/* 버튼 */}
          <div className="flex gap-3 mt-auto">
            <button
              onClick={handleAddCart}
              disabled={!canBuy || cartLoading}
              className="flex-1 py-3.5 text-sm font-medium transition-all"
              style={{
                border: "1.5px solid",
                color: saleState === "ended" ? "#9f3038" : canBuy ? "var(--accent)" : "#8B927F",
                borderColor: saleState === "ended" ? "#e3b7bb" : canBuy ? "var(--accent)" : "#E4E1D6",
                background: saleState === "ended" ? "#fff3f2" : "#fff",
                cursor: !canBuy ? "not-allowed" : "pointer",
              }}
            >
              {saleState === "upcoming" ? "오픈 전" : saleState === "ended" ? "공구 마감" : cartDone ? "장바구니에 담김" : cartLoading ? "처리중..." : isSoldout ? "품절" : "장바구니"}
            </button>
            <button
              onClick={handleBuyNow}
              disabled={!canBuy || buyLoading}
              className="flex-1 py-3.5 text-sm font-bold text-center transition-all"
              style={{
                background: saleState === "ended" ? "#9f3038" : canBuy ? "var(--accent)" : "#DDD9CC",
                color: saleState === "ended" || canBuy ? "#fff" : "#8B927F",
                cursor: !canBuy ? "not-allowed" : "pointer",
                ...(saleState === "upcoming" ? { fontFamily: "'IBM Plex Mono', monospace", letterSpacing: ".16em" } : {}),
              }}
            >
              {saleState === "upcoming"
                ? `OPEN${openLabel ? ` ${openLabel}` : ""}`
                : saleState === "ended" ? "마감된 공구예요"
                : buyLoading ? "이동중..." : isSoldout ? "품절" : "바로 구매"}
            </button>
          </div>

          {cartError && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--text-primary)" }}>{cartError} <Link href="/cart" className="underline">장바구니 확인</Link></p>}
          {cartDone && <p role="status" className="mt-3 text-sm"><Link href="/cart" className="underline">장바구니 보기 →</Link></p>}

          {/* 오픈 카운트다운 — 시간이 되면 이 화면 그대로 버튼이 자동 활성화됨 */}
          {countdown && (
            <p className="text-xs mt-2 text-center font-semibold tnum" style={{ color: "var(--accent)" }}>
              오픈까지 {countdown} · 시간이 되면 자동으로 구매 버튼이 열려요
            </p>
          )}

          {/* 옵션 미선택 안내 */}
          {hasOptions && lines.length === 0 && !isSoldout && !saleClosed && (
            <p className="text-xs mt-2 text-center" style={{ color: "var(--text-muted)" }}>
              옵션을 선택해주세요
            </p>
          )}
        </div>
      </div>

      {siteKey === "blendpick" && <GroupbuyCalendar key={product.id} saleStartMs={saleStartMs} saleEndMs={saleEndMs} nowMs={nowMs} soldOut={isSoldout} ended={saleState === "ended"} />}
      </div>

      {/* 리뷰 섹션 — 딥 포레스트 10a/10b 디자인 */}
      <div className={siteKey === "blendpick" ? calendarStyles.lowerContent : undefined}>
      <div className="mb-12">
        <ReviewSection
          productId={product.id}
          loggedIn={loggedIn}
          reviews={reviews}
          summary={reviewSummary ?? { total: reviews.length, average: 0, distribution: [0, 0, 0, 0, 0], photoCount: 0 }}
        />
      </div>

      {/* 추가 이미지 — 세로 정렬 (원본이 커도 한눈에 보이게 폭 제한) */}
      {images.length > 1 && (
        <div className="product-description-media mb-8 space-y-2 max-w-xl mx-auto">
          {images.slice(1).map((img, i) => (
            <FallbackImg
              key={img.id ?? i}
              src={img.url}
              alt={`상세 이미지 ${i + 1}`}
              className="w-full h-auto object-contain"
              loading="lazy"
            />
          ))}
        </div>
      )}

      {/* 상품 상세 HTML */}
      {product.description && (
        <div className="mb-16">
          <div
            className="text-sm leading-relaxed product-desc max-w-xl mx-auto"
            style={{ color: "var(--text-secondary)" }}
            dangerouslySetInnerHTML={{ __html: product.description }}
          />
        </div>
      )}
      </div>


      {/* 맨 위로 — 도우미·문의·오픈예정 플로팅 버튼 위에 표시 */}
      {showTop && (
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="맨 위로"
          className={`fixed z-40 w-10 h-10 text-lg font-bold transition-opacity ${siteKey === "blendpick" ? "right-4 bottom-[calc(236px+env(safe-area-inset-bottom,0px))] sm:right-6 sm:bottom-[calc(244px+env(safe-area-inset-bottom,0px))]" : "right-6 bottom-[150px]"}`}
          style={{ background: "#fff", border: "1px solid #E4E1D6", color: "var(--text-primary)" }}
        >
          ↑
        </button>
      )}
    </div>
  );
}

