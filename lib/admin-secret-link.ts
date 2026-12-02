import { randomBytes } from "node:crypto";
import { ApiError } from "@/lib/api-errors";
import type { PoolClient } from "pg";
import { validLinkPeriod, validLinkPrice } from "@/lib/secret-link";
export function linkSettingsError(body: Record<string, any>): string | null {
  if (body.link_price != null && body.link_price !== "" && !validLinkPrice(body.link_price)) return "비전시 가격은 0 이상의 정수로 입력해주세요.";
  if (Array.isArray(body.options) && body.options.some((o: any) => o.link_price != null && o.link_price !== "" && !validLinkPrice(o.link_price))) return "옵션 비전시 가격을 확인해주세요.";
  if ((body.link_start_at || body.link_end_at) && !validLinkPeriod(body.link_start_at, body.link_end_at)) return "링크 시작·종료 일시를 확인해주세요.";
  // Stop an unusable secret link BEFORE committing product/option changes.
  // The client sets revoke_link=false only when secret-link selling is enabled.
  if (body.revoke_link === false) {
    if (!validLinkPeriod(body.link_start_at, body.link_end_at)) return "비전시 링크의 시작·종료 시간을 입력해주세요.";
    const options = Array.isArray(body.options) ? body.options.filter((o: any) => o?.name) : [];
    const active = options.filter((o: any) => o.active !== false);
    if (options.length && !active.some((o: any) => validLinkPrice(o.link_price))) {
      return "옵션 상품의 비전시 가격이 없습니다. 해결방법: '비전시 링크 > 옵션별 판매가격'에서 판매 중인 옵션 하나 이상에 가격을 입력한 뒤 저장해주세요.";
    }
    if (!options.length && !validLinkPrice(body.link_price)) {
      return "비전시 가격이 없습니다. 해결방법: '비전시 링크 > 링크가격'에 가격을 입력한 뒤 저장해주세요.";
    }
  }
  return null;
}
export async function saveLinkSettings(client: PoolClient, id: string, body: Record<string, any>) {
  const { rows } = await client.query("SELECT link_code, link_start_at, link_end_at FROM products_shop WHERE id=$1 FOR UPDATE", [id]);
  const old = rows[0];
  if (!old) throw new Error("상품을 찾을 수 없습니다.");
  const start = body.link_start_at === undefined ? old.link_start_at : body.link_start_at || null;
  const end = body.link_end_at === undefined ? old.link_end_at : body.link_end_at || null;
  const changed = String(start ? new Date(start).toISOString() : "") !== String(old.link_start_at ? new Date(old.link_start_at).toISOString() : "") || String(end ? new Date(end).toISOString() : "") !== String(old.link_end_at ? new Date(old.link_end_at).toISOString() : "");
  // A different window receives a different token. An expired URL never comes back to life.
  if (old.link_code && (changed || body.revoke_link)) {
    await client.query("UPDATE product_secret_links SET revoked_at=COALESCE(revoked_at,NOW()) WHERE code=$1", [old.link_code]);
    await client.query("UPDATE products_shop SET link_code=NULL WHERE id=$1", [id]);
  }
  await client.query("UPDATE products_shop SET link_start_at=$2, link_end_at=$3 WHERE id=$1", [id, start, end]);
  return { changed, replace: Boolean(old.link_code) && changed && body.revoke_link !== true };
}

// Caller holds the product row lock and commits the product and its link together.
export async function ensureSavedSecretLink(client: PoolClient, id: string, changed: boolean) {
  const { rows } = await client.query("SELECT link_code, link_start_at, link_end_at, link_price FROM products_shop WHERE id=$1 FOR UPDATE", [id]);
  const product = rows[0];
  if (!product) throw new ApiError("NOT_FOUND");
  // Keep unchanged historical settings editable, without breathing life into expired URLs.
  if (product.link_code || (!changed && new Date(product.link_end_at).getTime() <= Date.now())) return false;
  const code = await issueSecretLinkCode(client, id, product);
  await client.query("UPDATE products_shop SET link_code=$2 WHERE id=$1", [id, code]);
  return true;
}

export async function issueSecretLinkCode(client: PoolClient, id: string, p: {
  link_start_at: string | Date | null; link_end_at: string | Date | null; link_price: number | null;
}): Promise<string> {
  if (!validLinkPeriod(p.link_start_at,p.link_end_at) || new Date(p.link_end_at!).getTime() <= Date.now()) throw new ApiError('STATE_CONFLICT', "저장된 링크 시작·종료 일시를 확인해주세요. 종료된 기간은 재발급할 수 없습니다.");
  const opts=await client.query("SELECT link_price, is_active FROM product_options WHERE product_id=$1 AND removed_at IS NULL",[id]);
  if (opts.rows.length ? !opts.rows.some(o=>o.is_active && validLinkPrice(o.link_price)) : !validLinkPrice(p.link_price)) {
    throw new ApiError('STATE_CONFLICT', opts.rows.length
      ? "판매 중인 옵션의 비전시 가격이 없습니다. 해결방법: 상품 수정 > 비전시 링크 > 옵션별 판매가격에서 판매할 옵션 하나 이상에 가격을 입력한 뒤 상품 저장을 눌러주세요."
      : "비전시 가격이 없습니다. 해결방법: 상품 수정 > 비전시 링크 > 링크가격을 입력한 뒤 상품 저장을 눌러주세요.");
  }
  const previous=await client.query("SELECT code,revoked_at FROM product_secret_links WHERE product_id=$1 AND starts_at=$2 AND ends_at=$3",[id,p.link_start_at,p.link_end_at]);
  let code=previous.rows[0]?.code;
  if (previous.rows[0]?.revoked_at) throw new ApiError('STATE_CONFLICT', "해제한 기간에는 다시 발급할 수 없습니다. 새 판매 기간을 설정해주세요.");
  if (!code) {
    const overlap=await client.query("SELECT 1 FROM product_secret_links WHERE product_id=$1 AND starts_at < $3 AND ends_at > $2 LIMIT 1",[id,p.link_start_at,p.link_end_at]);
    if (overlap.rows.length) throw new ApiError('STATE_CONFLICT', "이전에 발급한 기간과 겹쳐 저장하지 않았습니다. 현재 링크와 설정은 변경되지 않았습니다.");
    code=randomBytes(16).toString("hex");
    await client.query("INSERT INTO product_secret_links(code,product_id,starts_at,ends_at) VALUES($1,$2,$3,$4)",[code,id,p.link_start_at,p.link_end_at]);
  }
  return code;
}
