import { collectionMetadata, collectionPath } from "@/lib/catalog-seo";
import shopPool from "@/lib/db-shop";
import { getTopSellerIds } from "@/lib/best-sellers";
import Header from "@/components/Header";
import Link from "next/link";
import FallbackImg from "@/components/FallbackImg";
import ProductCarousel from "@/components/ProductCarousel";
import { SITES } from "@/lib/sites";
import { BLEND_CATALOG_SQL, BLEND_CLOSED_SQL, VISIBLE_SQL } from "@/lib/sale-window";
import styles from "./catalog.module.css";
import { shippingLabel, type ShippingRule } from "@/lib/shipping";
import { splitHomeProducts } from "@/lib/blend-home";

export async function generateMetadata({searchParams}:{searchParams:Promise<{category?:string|string[]}>}) {
  const raw=(await searchParams).category;
  const category=typeof raw==="string" ? raw:"";
  const known=await getCategories();
  const valid=!!category && known.includes(category);
  return collectionMetadata("blendpick",valid ? category+" 공동구매":"전체 공동구매",
    valid ? category+" 상품의 가격, 옵션, 공동구매 기간과 마감 여부를 확인하세요.":"블랜드픽의 진행 중인 공구부터 마감된 공구까지 둘러보세요. 상품별 옵션·가격·판매 기간·배송 조건을 확인할 수 있습니다.",
    collectionPath(valid ? category:undefined),raw!==undefined && !valid);
}

// 산지픽 카테고리 상품은 블랜드픽 목록에서 제외 — 산지픽 도메인의 /products 는 proxy가 /sanji/products 로 보낸다
const SANJI_CATS = SITES.sanjipick.categories;

// 딥 포레스트 팔레트 (호텔 예약 페이지와 동일 토큰)
const C = {
  green900: "#1C2418",
  green800: "#244B1F",
  green700: "#2D5A27",
  sage: "#7A8B6F",
  sageLight: "#9FBF93",
  mintOnDark: "#C7D6C0",
  surfaceSoft: "#F6F4EE",
  hairline: "#E4E1D6",
  muted: "#6B7263",
  muted2: "#4A5442",
  muted3: "#8B927F",
  soldText: "#5C6553",
  strike: "#B4B0A2",
} as const;

const SERIF = "'Noto Serif KR', serif";
const MONO = "'IBM Plex Mono', ui-monospace, monospace";
const KAKAO_CHANNEL_URL = process.env.NEXT_PUBLIC_KAKAO_CHANNEL_URL || "http://pf.kakao.com/_VyING/chat";

interface Product extends ShippingRule {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  original_price: number | null;
  stock: number;
  status: string;
  main_image: string | null;
  sale_closed: boolean;
}

async function getProducts(category?: string) {
  const params: (string | string[])[] = [SANJI_CATS];
  // 공개된 마감 공구도 이력으로 노출한다. 미래 오픈 상품은 아래 오픈 예정 영역에서 구분한다.
  let where = `WHERE ${BLEND_CATALOG_SQL} AND ${VISIBLE_SQL} AND category <> ALL($1::text[])`;
  if (category) {
    params.push(category);
    where += ` AND category = $2`;
  }
  const result = await shopPool.query(
    `SELECT id, name, brand, category, price, original_price, stock, status, main_image, shipping_type, shipping_cost, free_shipping_threshold, per_unit_shipping_cost,
            island_shipping_cost, remote_zipcodes, installation_cost,
            COALESCE((${BLEND_CLOSED_SQL}), false) AS sale_closed
     FROM products_shop ${where}
     ORDER BY sale_closed ASC, (status = 'soldout' OR stock = 0) ASC, created_at DESC`,
    params
  );
  return result.rows as Product[];
}

async function getCategories() {
  const result = await shopPool.query(
    `SELECT DISTINCT category FROM products_shop WHERE ${BLEND_CATALOG_SQL} AND ${VISIBLE_SQL} AND category <> ALL($1::text[]) ORDER BY category`,
    [SANJI_CATS]
  );
  return result.rows.map((r) => r.category as string);
}

interface UpcomingProduct {
  id: string;
  name: string;
  brand: string | null;
  image: string | null;
  open_label: string; // "7. 20" 형식
}

// 곧 오픈하는 공구 — 우리 Shop에 등록된 상품 중 판매 시작(sale_start_at)이 미래로 예약된 것만
async function getUpcoming(category?: string): Promise<UpcomingProduct[]> {
  try {
    const params: (string | string[])[] = [SANJI_CATS];
    const categoryFilter = category ? " AND category = $2" : "";
    if (category) params.push(category);
    const result = await shopPool.query(`
      SELECT id, name, brand, main_image AS image,
             to_char(sale_start_at AT TIME ZONE 'Asia/Seoul', 'FMMM월 FMDD일 HH24:MI') AS open_label
      FROM products_shop
      WHERE status = 'active' AND ${VISIBLE_SQL} AND sale_start_at > NOW()
        AND stock <> 0 AND (sale_end_at IS NULL OR sale_end_at > sale_start_at)
        AND category <> ALL($1::text[])${categoryFilter}
      ORDER BY sale_start_at ASC
    `, params);
    return result.rows as UpcomingProduct[];
  } catch (e) {
    console.error("[products] upcoming 조회 실패:", e);
    return [];
  }
}

// 카테고리 세그먼트 (직각, 보더 겹침)
function CategoryTab({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link href={href}
      className="px-4 lg:px-[22px] py-2 lg:py-2.5 text-[12.5px] lg:text-[13px] -ml-px first:ml-0 transition-colors duration-150"
      style={{
        background: active ? C.green800 : "#fff",
        color: active ? "#fff" : C.muted2,
        fontWeight: active ? 600 : 400,
        border: `1px solid ${active ? C.green800 : C.hairline}`,
      }}>
      {label}
    </Link>
  );
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const raw = (await searchParams).category;
  const category = typeof raw === "string" ? raw : undefined;
  const [products, categories, upcoming, topSellers] = await Promise.all([
    getProducts(category),
    getCategories(),
    getUpcoming(category),
    getTopSellerIds(2),
  ]);

  // 상품 4개 이상이면 컴팩트 4열, 적으면 대형 에디토리얼 2열 (핸드오프 권장)
  const { current: onSale, past } = splitHomeProducts(products);
  const closedCount = products.filter((product) => product.sale_closed).length;
  const soldOutCount = products.length - onSale.length - closedCount;

  function productGrid(items: Product[]) {
    const compact = items.length >= 4;
    return (
      <div
            className={`grid ${compact ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 lg:grid-cols-2"}`}
            style={{ marginTop: "-1px" }}
          >
            {items.map((p) => {
              const discount = p.original_price && p.original_price > p.price
                ? Math.round((1 - p.price / p.original_price) * 100)
                : null;
              const soldOut = p.stock === 0 || p.status === "soldout";
              const closed = p.sale_closed;
              const unavailable = soldOut || closed;
              const imgH = compact ? "h-[180px] lg:h-[220px]" : "h-[240px] lg:h-[380px]";

              const cardInner = (
                <>
                  {/* 이미지 */}
                  <div className={`relative overflow-hidden ${imgH}`} style={{ background: closed ? "#fff3f2" : C.surfaceSoft }}>
                    <div className={closed ? styles.closedImage : undefined} style={soldOut && !closed ? { filter: "grayscale(.55)", opacity: 0.75, height: "100%" } : { height: "100%" }}>
                      <FallbackImg src={p.main_image} alt={p.name} className="w-full h-full object-contain" />
                    </div>
                    {closed && <span className={styles.closedBadge}>공구 마감</span>}
                    {soldOut && !closed && (
                      <div className="absolute inset-0 flex items-center justify-center" style={{ background: "rgba(28,36,24,.28)" }}>
                        <span className="px-5 lg:px-[26px] py-2 lg:py-2.5 text-[12px] lg:text-[13px] font-bold"
                          style={{ background: C.green900, color: "#FDFCF9", letterSpacing: ".24em" }}>
                          품 절
                        </span>
                      </div>
                    )}
                    {discount != null && !unavailable && (
                      <span className="absolute top-0 left-0 px-3 lg:px-3.5 py-1.5 lg:py-2 text-[12px] lg:text-[13px]"
                        style={{ fontFamily: MONO, fontWeight: 600, background: soldOut ? C.muted3 : C.green800, color: "#fff" }}>
                        -{discount}%
                      </span>
                    )}
                    {topSellers.indexOf(p.id) >= 0 && !soldOut && !closed && (
                      <span className="absolute top-0 right-0 flex items-center gap-2 px-3 lg:px-3.5 py-1.5 lg:py-2 text-[11px] lg:text-[12px]"
                        style={{
                          fontFamily: MONO, fontWeight: 600, letterSpacing: ".18em",
                          background: "linear-gradient(135deg, #FF6B2C 0%, #E23A2E 55%, #C4452C 100%)",
                          color: "#FFF7EF",
                          borderBottom: "2px solid #FFB03A",
                        }}>
                        {/* 지금 팔리는 중 느낌의 라이브 펄스 닷 */}
                        <span className="relative flex w-1.5 h-1.5">
                          <span className="absolute inline-flex h-full w-full rounded-full opacity-80 animate-ping" style={{ background: "#FFD54D" }} />
                          <span className="relative inline-flex rounded-full w-1.5 h-1.5" style={{ background: "#FFE9B8" }} />
                        </span>
                        BEST 0{topSellers.indexOf(p.id) + 1}
                      </span>
                    )}
                  </div>

                  {/* 정보 */}
                  <div className={`flex flex-col gap-1.5 lg:gap-2 flex-1 ${compact ? "p-3.5 lg:p-4" : "p-5 lg:py-6 lg:px-7"}`}>
                    <div className="text-[10px] lg:text-[11px]" style={{ letterSpacing: ".14em", color: C.sage }}>{p.brand}</div>
                    <div className={`${compact ? "text-[13px]" : "text-[14.5px] lg:text-[16px]"} font-semibold leading-[1.5] line-clamp-2`}
                      style={{ color: closed ? "#693f40" : soldOut ? C.soldText : C.green900 }}>
                      {p.name}
                    </div>
                    {unavailable && <span className="text-xs" style={{ color: C.muted }}>참고 가격</span>}
                    <div className="flex flex-wrap items-baseline gap-2 lg:gap-2.5 mt-0.5 tnum">
                      <span className={`${compact ? "text-[16px]" : "text-[19px] lg:text-[22px]"} font-bold`}
                        style={{ color: closed ? "#856563" : soldOut ? C.muted3 : C.green900 }}>
                        {p.price.toLocaleString()}원
                      </span>
                      {p.original_price && p.original_price > p.price && !unavailable && (
                        <span className="text-[12px] lg:text-[13.5px] line-through" style={{ color: C.strike }}>
                          {p.original_price.toLocaleString()}원
                        </span>
                      )}
                    </div>
                    {!unavailable && <div className="text-[11px] lg:text-[12px]"
                      style={p.shipping_type === "free" ? { color: C.green700, fontWeight: 600 } : { color: C.muted3 }}>
                      {shippingLabel(p)}
                    </div>}
                    <div className={compact ? "mt-auto pt-2.5" : "mt-auto pt-3 lg:pt-4"}>
                      {closed ? (
                        <span className={styles.closedNotice}>공구 마감 · 구매 불가</span>
                      ) : soldOut ? (
                        <span className={styles.closedNotice}>현재 품절 · 상품 정보 보기</span>
                      ) : (
                        <span className={`inline-block font-bold text-white ${compact ? "px-4 py-2 text-[12px]" : "px-6 lg:px-7 py-2.5 lg:py-3 text-[13px]"}`}
                          style={{ background: C.green800 }}>
                          구매하기 →
                        </span>
                      )}
                    </div>
                  </div>
                </>
              );

              // 카드 전체가 상세 페이지 링크 (품절 상품도 상세에서 확인 가능)
              return (
                <Link key={p.id} href={`/products/${p.id}`}
                  className={`flex flex-col transition-colors duration-150 ${closed ? styles.closedProduct : "bg-white hover:bg-[#FDFCF9]"}`}
                  // 카드마다 자기 테두리를 그림 — 인접 카드끼리 겹쳐 1px 선이 되고,
                  // 마지막 줄이 덜 차도 빈 칸에 그리드 선이 안 생긴다 (필러 불필요)
                  style={{ outline: `1px solid ${closed ? "#edcac7" : C.hairline}`, outlineOffset: "-0.5px" }}>
                  {cardInner}
                </Link>
              );
            })}
          </div>
    );
  }

  return (
    <main className="min-h-screen" style={{ background: "var(--background)", color: C.green900 }}>
      {/* 딥 포레스트 전용 폰트 */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link
        href="https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
        rel="stylesheet"
      />
      <Header />
      <section className={styles.intro} aria-labelledby="collection-title">
        <div className={styles.card}>
          <div className={styles.copy}>
            <span className={styles.eyebrow}>BLEND PICK COLLECTION</span>
            <h1 id="collection-title" className={styles.title}>{category && categories.includes(category) ? category+" 공동구매":"전체 공동구매"}</h1>
            <p className={styles.description}>진행 중인 공구부터 마감된 공구까지 한눈에 둘러보세요. 마감된 공구는 상품 정보만 확인할 수 있어요.</p>
          </div>
          <span className={styles.mark} aria-hidden="true">
            <svg width="38" height="38" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 11h18l2 17H5l2-17Z" />
              <path d="M11 12V8a5 5 0 0 1 10 0v4M12 19l3 3 6-6" />
            </svg>
          </span>
        </div>
      </section>

      {/* ── 상품 패럴랙스 캐러셀 — 톤 밴드(B안) 위에, 좌우 여백엔 세로 캡션 ── */}
      {onSale.length > 0 && (
        <div className="bp-band relative pt-5 lg:pt-8 pb-5 lg:pb-6">
          <span className="bp-gutter bp-gutter-l">BLEND PICK — GROUP BUY</span>
          <span className="bp-gutter bp-gutter-r">NOW ON SALE — {String(onSale.length).padStart(2, "0")}</span>
          <ProductCarousel
            products={onSale.map((p) => ({
              id: p.id,
              name: p.name,
              brand: p.brand,
              price: p.price,
              original_price: p.original_price,
              main_image: p.main_image,
              sold_out: p.stock === 0 || p.status === "soldout",
            }))}
          />
        </div>
      )}

      {/* ── 필터 바 — 캐러셀 밴드의 border-bottom과 겹치지 않게 위 여백·보더 없음 ── */}
      <div style={{ borderBottom: `1px solid ${C.hairline}` }}>
        <div className="max-w-[1240px] mx-auto px-5 lg:px-12 py-4 lg:py-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap">
            <CategoryTab href="/products" label="전체" active={!category} />
            {categories.map((cat) => (
              <CategoryTab key={cat} href={`/products?category=${encodeURIComponent(cat)}`} label={cat} active={category === cat} />
            ))}
          </div>
          <div className={styles.counts}>
            <span>판매 중 {onSale.length}</span>
            {soldOutCount > 0 && <span className={styles.soldOutCount}>품절 {soldOutCount}</span>}
            <span className={styles.closedCount}>공구 마감 {closedCount}</span>
            <span>오픈 예정 {upcoming.length}</span>
          </div>
        </div>
      </div>

      <div className="max-w-[1240px] mx-auto px-5 lg:px-12">
        <section className="py-5 lg:py-7" aria-labelledby="current-deals-title">
          <h2 id="current-deals-title" className="mb-4 text-xl font-semibold" style={{ fontFamily: SERIF }}>지금 구매 가능한 공구</h2>
          {onSale.length > 0 ? productGrid(onSale) : <div className="rounded-xl border bg-white p-5 lg:p-7" style={{ borderColor: C.hairline }}>
            <p className="m-0 font-semibold">지금 구매할 수 있는 공구가 없어요.</p>
            <p className="mt-2 mb-0 text-sm" style={{ color: C.muted2 }}>{upcoming.length ? "아래의 오픈 예정 공구에서 일정을 확인해 보세요." : "지난 공구를 둘러보거나 산지픽에서 먹거리 공구를 확인해 보세요."}</p>
            {!upcoming.length && <a className="mt-3 inline-block font-semibold underline underline-offset-4" href={`https://${SITES.sanjipick.host}/`}>산지픽 공구 보기 ↗</a>}
          </div>}
        </section>

        {/* ── 곧 오픈하는 공구 (UPCOMING) — 예정 상품이 없으면 섹션 자체를 숨김 ── */}
        {upcoming.length > 0 && (
        <div className="mt-10 lg:mt-12 mb-12 lg:mb-14">
          <div className="flex flex-col lg:flex-row lg:justify-between lg:items-baseline gap-2 mb-4 lg:mb-5">
            <div>
              <div className="text-[10px] lg:text-[11px] mb-2 lg:mb-2.5"
                style={{ fontFamily: MONO, fontWeight: 500, letterSpacing: ".28em", color: C.sage }}>
                UPCOMING — {upcoming.length}
              </div>
              <h2 className="m-0 text-[19px] lg:text-[24px]" style={{ fontFamily: SERIF, fontWeight: 600 }}>
                곧 오픈하는 공구
              </h2>
            </div>
            <div className="text-[12px] lg:text-[13px]" style={{ color: C.muted }}>
              공구 문의는{" "}
              <a href={KAKAO_CHANNEL_URL} target="_blank" rel="noopener noreferrer"
                style={{ color: C.green700, textDecoration: "underline", textUnderlineOffset: 2 }}>
                카카오톡 채널
              </a>
              에서 확인해 주세요
            </div>
          </div>
          {/* 실제 오픈 예정 상품만 — 남는 칸은 카드별 아웃라인이라 빈 칸이 안 생김 (상품 그리드와 동일 방식) */}
          <div className="grid grid-cols-2 lg:grid-cols-4">
            {upcoming.map((u) => (
              <Link key={u.id} href={`/products/${u.id}`}
                className="bg-white p-4 lg:p-5 flex flex-col gap-3 transition-colors duration-150 hover:bg-[#FDFCF9]"
                style={{ outline: `1px solid ${C.hairline}`, outlineOffset: "-0.5px" }}>
                <div className="h-[110px] lg:h-[140px] overflow-hidden" style={{ background: C.surfaceSoft }}>
                  <FallbackImg src={u.image} alt={u.name} className="w-full h-full object-contain" />
                </div>
                <div>
                  <div className="text-[10px] lg:text-[11px] mb-1" style={{ fontFamily: MONO, letterSpacing: ".14em", color: C.green700, fontWeight: 600 }}>
                    {u.open_label} 오픈 · 한국시간
                  </div>
                  <div className="text-[12.5px] lg:text-[13px] font-semibold line-clamp-2" style={{ color: C.green900 }}>
                    {u.name}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
        )}

        {past.length > 0 && <section id="past-deals" className="scroll-mt-24 py-5 lg:py-7" aria-labelledby="past-deals-title">
          <h2 id="past-deals-title" className="mb-1 text-xl font-semibold" style={{ fontFamily: SERIF }}>지난 공구와 품절 상품</h2>
          <p className="mb-4 text-sm" style={{ color: C.muted2 }}>현재 구매할 수 없으며 상품 정보만 확인할 수 있어요.</p>
          {productGrid(past)}
        </section>}

      </div>
    </main>
  );
}
