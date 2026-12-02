import { ApiError, rollbackSafely, readJsonObject, apiErrorResponse, withApiErrors } from '@/lib/api-errors';
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyAdminToken } from "@/lib/auth";
import shopPool from "@/lib/db-shop";
import { currentAdminSite, adminProductScopeSql } from "@/lib/admin-site";
import { sanjiSecretLinkUrl } from "@/lib/secret-link";
import { issueSecretLinkCode } from "@/lib/admin-secret-link";
async function handle(revoke: boolean, id: string, req: Request) {
  const token = (await cookies()).get("admin_token")?.value;
  if (!token || !(await verifyAdminToken(token))) return NextResponse.json({error:"Unauthorized"},{status:401});
  const site = (await currentAdminSite()).key;
  if (site !== "sanjipick") return NextResponse.json({error:"산지픽에서 설정해주세요."},{status:404});
  const input = req.body === null ? {} : await readJsonObject(req);
  const scope = adminProductScopeSql(site, "category", 2);
  const client = await shopPool.connect();
  try {
    await client.query("BEGIN");
    const {rows} = await client.query(`SELECT * FROM products_shop WHERE id=$1 AND ${scope.sql} AND archived_at IS NULL FOR UPDATE`, [id,scope.param]);
    const p=rows[0];
    if (!p) { await client.query("ROLLBACK"); return NextResponse.json({error:"상품을 찾을 수 없습니다."},{status:404}); }
    if (Object.prototype.hasOwnProperty.call(input, 'expected_updated_at') && new Date(input.expected_updated_at).getTime() !== new Date(p.updated_at).getTime()) throw new ApiError('STATE_CONFLICT', '상품 또는 재고가 변경되었습니다. 새로고침 후 링크를 설정해주세요.');
    if (revoke) {
      await client.query("UPDATE product_secret_links SET revoked_at=COALESCE(revoked_at,NOW()) WHERE code=$1",[p.link_code]);
      const changed=await client.query("UPDATE products_shop SET link_code=NULL, updated_at=NOW() WHERE id=$1 RETURNING updated_at",[id]);
      await client.query("COMMIT"); return NextResponse.json({ok:true,updated_at:changed.rows[0].updated_at});
    }
    const code = await issueSecretLinkCode(client, id, p);
    const changed=await client.query("UPDATE products_shop SET link_code=$2,updated_at=NOW() WHERE id=$1 RETURNING updated_at",[id,code]);
    await client.query("COMMIT");
    return NextResponse.json({ok:true,code,url:sanjiSecretLinkUrl(id,code),updated_at:changed.rows[0].updated_at});
  } catch(e) {
    await rollbackSafely(client);
    return apiErrorResponse(e, {error:e instanceof Error ? e.message : "링크 처리에 실패했습니다."},{status:409});
  } finally {client.release();}
}
async function handlePOST(_:Request,{params}:{params:Promise<{id:string}>}) {return handle(false,(await params).id,_);}
async function handleDELETE(_:Request,{params}:{params:Promise<{id:string}>}) {return handle(true,(await params).id,_);}

export const POST = withApiErrors('POST /api/admin/products/[id]/secret-link', handlePOST);
export const DELETE = withApiErrors('DELETE /api/admin/products/[id]/secret-link', handleDELETE);
