import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyAdminToken } from "@/lib/auth";
import { currentAdminSite, adminProductScopeSql } from "@/lib/admin-site";
import { ApiError, readJsonObject, rollbackSafely, withApiErrors } from "@/lib/api-errors";
import shopPool from "@/lib/db-shop";
import { saveShipDates } from "@/lib/ship-inventory";

type Context = {params: Promise<{id:string}>};
async function settings(req:Request,{params}:Context) {
  const token=(await cookies()).get("admin_token")?.value;
  if (!token || !await verifyAdminToken(token)) throw new ApiError("AUTH_REQUIRED");
  const {id}=await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError("INVALID_INPUT");
  const scope=adminProductScopeSql((await currentAdminSite()).key,"category",2);
  const body=req.method!=="GET" ? await readJsonObject(req) : null;
  const db=await shopPool.connect();
  try {
    await db.query("BEGIN");
    const result=await db.query(`SELECT name,ship_dates_enabled AS enabled,ship_dates_revision AS revision
      FROM products_shop WHERE id=$1 AND archived_at IS NULL AND ${scope.sql} FOR UPDATE`,[id,scope.param]);
    if (!result.rows.length) throw new ApiError("NOT_FOUND");
    const product=result.rows[0];
    if (body) {
      if (req.method==="PATCH") {
        if (typeof body.date!=="string") throw new ApiError("INVALID_INPUT","수정할 출고일을 선택해 주세요.",400);
        await saveShipDates(db,id,product.enabled,body.rows,body.revision,body.date);
      } else {
        await saveShipDates(db,id,body.enabled,body.rows,body.revision);
        product.enabled=body.enabled;
      }
      product.revision++;
    }
    const options=await db.query("SELECT id,value AS name FROM product_options WHERE product_id=$1 AND removed_at IS NULL AND is_active ORDER BY sort_order,id",[id]);
    const slots=await db.query(`SELECT s.option_id AS "optionId", to_char(s.ship_date,'YYYY-MM-DD') AS date,
        to_char(s.cutoff AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD"T"HH24:MI') AS cutoff,s.capacity,s.allocated,s.state,s.listed
        FROM product_ship_slots s WHERE s.product_id=$1 AND (s.listed OR s.allocated>0) ORDER BY s.ship_date,s.option_id`,[id]);
    await db.query("COMMIT");
    return NextResponse.json({...product,options:options.rows,rows:slots.rows.filter(r=>r.listed),reserved:slots.rows.filter(r=>!r.listed)},{headers:{"Cache-Control":"no-store"}});
  } catch (err) { await rollbackSafely(db); throw err; }
  finally { db.release(); }
}
export const GET=withApiErrors("GET /api/admin/products/[id]/ship-dates",settings);
export const PUT=withApiErrors("PUT /api/admin/products/[id]/ship-dates",settings);
export const PATCH=withApiErrors("PATCH /api/admin/products/[id]/ship-dates",settings);
