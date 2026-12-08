import { parseProductFacts } from "@/lib/product-facts";
import { loadShipDates } from "@/lib/ship-inventory";
import { productMetadata, productSite } from "@/lib/product-seo";
import ProductSearchSummary from "@/components/ProductSearchSummary";
import shopPool from "@/lib/db-shop";
import pool from "@/lib/db";
import Header from "@/components/Header";
import { SITES } from "@/lib/sites";
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import ProductDetail from "@/components/ProductDetail";
import ProductPolicy from "@/components/blend/ProductPolicy";
import policyStyles from "@/components/blend/ProductPolicy.module.css";
import { expectedShipLabel } from "@/lib/checkout-draft";
import { shippingLabel } from "@/lib/shipping";

// 인플루언서 전용 링크(?inf=) 검증 — 존재하는 인플루언서만 귀속 (호텔 공구와 동일 패턴)
async function getInfluencer(inf?: string): Promise<{ id: string; name: string } | null> {
  if (!inf) return null;
  try {
    const r = await pool.query("SELECT id, name FROM influencers WHERE id = $1", [inf]);
    return r.rows[0] ?? null;
  } catch {
    return null;
  }
}

interface Product {
  origin_country?:string|null;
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
  remote_zipcodes?: string | null;
  main_image: string | null;
  addon_multi: boolean;
  influencer_id: string | null; // 소속 인플루언서 (지정 시 그 인플루언서 링크만 귀속)
  sale_start_at: string | null;
  sale_end_at: string | null;
  is_visible: boolean; // false = 비전시 (목록에 안 나옴, 상세 URL로는 구매 가능 — 검색엔진에는 안 실리게)
}

// 비전시 상품 상세는 검색엔진 색인 제외 (링크를 받은 사람만 보는 페이지)
export async function generateMetadata({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{k?:string}> }) {
  if ((await searchParams).k !== undefined) return {title:"잘못된 요청입니다",robots:{index:false,follow:false}};
  const { id } = await params;
  const p = await getProduct(id);
  if (!p) return {title:"상품을 찾을 수 없습니다", robots:{index:false,follow:false}};
  return productMetadata(p, productSite(p));

}

interface ProductAddon {
  id: string;
  name: string;
  extra_price: number;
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

async function getProduct(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return undefined;
  const result = await shopPool.query(
    `SELECT id, name, brand, category, description, price, original_price,
            stock, status, shipping_type, shipping_cost, free_shipping_threshold, per_unit_shipping_cost, island_shipping_cost, remote_zipcodes, installation_cost, main_image, addon_multi,
            influencer_id, sale_start_at, sale_end_at, is_visible, to_jsonb(products_shop)->>'expected_ship_date' AS expected_ship_date, to_jsonb(products_shop)->>'origin_country' AS origin_country, to_jsonb(products_shop)->'product_facts' AS product_facts
     FROM products_shop WHERE id = $1 AND is_visible = true AND status IN ('active', 'soldout', 'ended')`,
    [id]
  );
  const product = result.rows[0] as Product | undefined;
  return product ? { ...product, product_facts: parseProductFacts(product.product_facts).value } : undefined;
}

async function getImages(productId: string) {
  const result = await shopPool.query(
    `SELECT id, url, sort_order FROM product_images
     WHERE product_id = $1 ORDER BY sort_order ASC`,
    [productId]
  );
  return result.rows as ProductImage[];
}

async function getOptions(productId: string) {
  const result = await shopPool.query(
    `SELECT id, name, value, extra_price, stock, sort_order, is_active
     FROM product_options WHERE product_id = $1 AND removed_at IS NULL ORDER BY sort_order ASC, name ASC`,
    [productId]
  );
  return result.rows as ProductOption[];
}

async function getAddons(productId: string) {
  const result = await shopPool.query(
    `SELECT id, name, extra_price
     FROM product_addons WHERE product_id = $1 AND is_active = true ORDER BY sort_order ASC`,
    [productId]
  );
  return result.rows as ProductAddon[];
}

async function getReviews(productId: string) {
  const result = await shopPool.query(
    `SELECT rv.id, rv.buyer_name, rv.rating, rv.content, rv.images, rv.created_at,
            COALESCE(rv.helpful_count, 0) AS helpful_count,
            (SELECT oi.option_label FROM order_items oi
              WHERE oi.order_id = rv.order_id AND oi.product_id = rv.product_id LIMIT 1) AS option_label
     FROM reviews rv WHERE rv.product_id = $1 AND rv.is_hidden = false
     ORDER BY rv.created_at DESC LIMIT 50`,
    [productId]
  );
  return result.rows as Review[];
}

// 평점 요약 — 전체 리뷰 기준 (목록은 50건까지만 내려도 통계는 전체)
async function getReviewSummary(productId: string) {
  const r = await shopPool.query(
    `SELECT COUNT(*)::int AS total,
            COALESCE(AVG(rating), 0)::float AS average,
            ARRAY[
              COUNT(*) FILTER (WHERE rating = 1),
              COUNT(*) FILTER (WHERE rating = 2),
              COUNT(*) FILTER (WHERE rating = 3),
              COUNT(*) FILTER (WHERE rating = 4),
              COUNT(*) FILTER (WHERE rating = 5)
            ]::int[] AS distribution,
            COUNT(*) FILTER (WHERE images IS NOT NULL AND array_length(images, 1) > 0)::int AS photo_count
       FROM reviews WHERE product_id = $1 AND is_hidden = false`,
    [productId]
  );
  const row = r.rows[0];
  return {
    total: row.total,
    average: Number(row.average),
    distribution: row.distribution as number[],
    photoCount: row.photo_count,
  };
}

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ inf?: string; k?: string }>;
}) {
  const { id } = await params;
  const { inf, k } = await searchParams;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  if (k !== undefined) {
    const query = new URLSearchParams({k: typeof k === "string" ? k : "invalid"});
    if (inf) query.set("inf", inf);
    redirect(`https://${SITES.sanjipick.host}/p/${encodeURIComponent(id)}?${query}`);
  }
  const product = await getProduct(id);
  if (!product) notFound();
  if (productSite(product) === "sanjipick") {
    const query = new URLSearchParams(); if (inf) query.set("inf", inf);
    redirect(`https://${SITES.sanjipick.host}/p/${encodeURIComponent(id)}${query.size ? "?"+query : ""}`);
  }

  const [images, options, addons, reviews, reviewSummary, influencer, shipChoices] = await Promise.all([
    getImages(id),
    getOptions(id),
    getAddons(id),
    getReviews(id),
    getReviewSummary(id),
    getInfluencer(inf),
    loadShipDates(shopPool,id),
  ]);

  // 소속 인플루언서가 지정된 상품은 그 인플루언서의 링크로만 귀속
  // (다른 인플루언서가 남의 상품 링크를 만들어 공유해도 귀속되지 않게)
  const attributed =
    influencer && (!product.influencer_id || product.influencer_id === influencer.id)
      ? influencer
      : null;

  // 판매 시간창 — 오픈 전/종료 상품은 상세에서도 구매 버튼을 잠근다 (결제 승인 단계에서도 한 번 더 차단)
  const nowMs = Date.now();
  // 리뷰 작성 폼: 로그인 여부에 따라 비회원 휴대폰 인증 노출 (자격 검증은 서버 API가 최종 수행)
  const loggedIn = !!(await cookies()).get("shop_token")?.value;
  const startMs = product.sale_start_at ? new Date(product.sale_start_at).getTime() : null;
  const endMs = product.sale_end_at ? new Date(product.sale_end_at).getTime() : null;
  const saleState: "upcoming" | "open" | "ended" =
    product.status === "ended" || (endMs != null && endMs < nowMs) ? "ended"
      : startMs != null && startMs > nowMs ? "upcoming" : "open";
  const openLabel = (() => {
    if (!product.sale_start_at) return "";
    const d = new Date(new Date(product.sale_start_at).getTime() + 9 * 3600e3); // KST 표시
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  })();

  // main_image를 images 맨 앞에 합쳐서 전달
  const allImages = [
    ...(product.main_image ? [{ id: "main", url: product.main_image, sort_order: -1 }] : []),
    ...images,
  ];

  return (
    <main className="min-h-screen" style={{ background: "var(--background)" }}>
      <Header />
      <ProductDetail
        shipChoices={shipChoices}
        product={product}
        images={allImages}
        options={options}
        addons={addons}
        addonMulti={product.addon_multi}
        reviews={reviews}
        reviewSummary={reviewSummary}
        influencerId={attributed?.id}
        saleState={saleState}
        openLabel={openLabel}
        saleStartMs={startMs}
        saleEndMs={endMs}
        initialNowMs={nowMs}
        loggedIn={loggedIn}
      />
      <ProductSearchSummary scheduled={!!shipChoices} product={product} site="blendpick" options={options} />
      <div className={policyStyles.layout}>
        <ProductPolicy shipping={shippingLabel(product)} schedule={shipChoices ? "옵션과 수량 선택 후 출고일 지정" : expectedShipLabel(product.expected_ship_date)} />
      </div>
    </main>
  );
}
