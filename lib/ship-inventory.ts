import { crabWeekdaysOnly, weekendDelay } from "@/lib/requested-ship-date";
import type { PoolClient } from "pg";
import { ApiError } from "@/lib/api-errors";
import { isShipDay, type ShipConfig, type ShipState } from "@/lib/ship-dates";

type DB = Pick<PoolClient, "query">;
type Row = { date: string; optionId: string | null; capacity: number; cutoff: string; state: ShipState };

export async function loadShipDates(db: DB, productId: string, previewOnly=false): Promise<ShipConfig> {
  const {rows} = await db.query(`SELECT p.ship_dates_enabled, s.option_id AS "optionId",
    to_char(s.ship_date,'YYYY-MM-DD') AS date, s.cutoff, s.capacity-s.allocated AS remaining, s.state
    FROM products_shop p LEFT JOIN product_ship_slots s ON s.product_id=p.id AND (p.ship_dates_enabled OR $2::boolean) AND s.listed
    WHERE p.id=$1 ORDER BY s.ship_date`, [productId,previewOnly]);
  if (!previewOnly && !rows[0]?.ship_dates_enabled) return null;
  return rows.filter(r=>r.date && !(crabWeekdaysOnly(productId) && weekendDelay(r.date))).map(r=>({optionId:r.optionId,date:r.date,cutoff:new Date(r.cutoff).toISOString(),remaining:r.remaining,state:r.state}));
}

export async function saveShipDates(db: DB, productId: string, enabled: boolean, rows: Row[], revision: number, editDate?: string) {
  const fail = (msg: string): never => { throw new ApiError("INVALID_INPUT", msg, 400); };
  if (typeof enabled !== "boolean" || !Array.isArray(rows) || rows.length>2000 || !Number.isSafeInteger(revision))
    fail("출고일 설정을 확인해 주세요.");
  if (editDate !== undefined && (!isShipDay(editDate) || !rows.length || rows.some(r=>r?.date!==editDate)))
    fail("수정할 출고일과 적용 옵션을 확인해 주세요.");
  const saved = await db.query(`UPDATE products_shop SET ship_dates_enabled=$2,ship_dates_revision=ship_dates_revision+1
    WHERE id=$1 AND ship_dates_revision=$3 RETURNING id`,[productId,enabled,revision]);
  if (!saved.rows.length) throw new ApiError("STATE_CONFLICT","다른 관리자가 설정을 변경했습니다. 새로고침해 주세요.",409);
  const opts = await db.query("SELECT id FROM product_options WHERE product_id=$1 AND removed_at IS NULL AND is_active", [productId]);
  const allowed = new Set(opts.rows.length ? opts.rows.map(o=>o.id) : [null]);
  const keys = new Set<string>(), cutoffs = new Map<string,string>();
  if (enabled && !rows.length) fail("출고일과 적용 옵션을 등록해 주세요.");
  if (editDate !== undefined) {
    const old = await db.query("UPDATE product_ship_slots SET listed=false WHERE product_id=$1 AND ship_date=$2 AND listed RETURNING id", [productId,editDate]);
    if (!old.rows.length) throw new ApiError("STATE_CONFLICT","이 출고일이 더 이상 등록되어 있지 않습니다. 새로고침해 주세요.",409);
  } else {
    await db.query("UPDATE product_ship_slots SET listed=false WHERE product_id=$1 AND listed", [productId]);
  }
  for (const r of rows) {
    if (!r || !allowed.has(r.optionId) || !isShipDay(r.date) || !Number.isSafeInteger(r.capacity) || r.capacity<0 || r.capacity>2147483647 ||
        !["selling","closed","soldout"].includes(r.state)) fail("적용 옵션과 수량, 출고일을 확인해 주세요.");
    if (typeof r.cutoff !== "string" || !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(r.cutoff) ||
        !isShipDay(r.cutoff.slice(0,10)) || r.cutoff.slice(0,10)>r.date) fail("마감은 출고일 당일 또는 그 이전의 한국시간으로 지정해 주세요.");
    const key = r.date + "/" + r.optionId;
    if (keys.has(key)) fail("같은 출고일에 같은 옵션을 두 번 등록할 수 없습니다.");
    if (cutoffs.has(r.date) && cutoffs.get(r.date)!==r.cutoff) fail("같은 날짜의 마감 시각은 같아야 합니다.");
    keys.add(key); cutoffs.set(r.date,r.cutoff);
    const old=await db.query("SELECT id,allocated FROM product_ship_slots WHERE product_id=$1 AND option_id IS NOT DISTINCT FROM $2::uuid AND ship_date=$3 FOR UPDATE",[productId,r.optionId,r.date]);
    if (old.rows.length) {
      if (old.rows[0].allocated>r.capacity) fail(`${r.date} 예약 수량 ${old.rows[0].allocated}개보다 적게 설정할 수 없습니다.`);
      await db.query("UPDATE product_ship_slots SET capacity=$2,cutoff=$3,state=$4,listed=true WHERE id=$1",[old.rows[0].id,r.capacity,r.cutoff+"+09:00",r.state]);
    } else {
      await db.query("INSERT INTO product_ship_slots(product_id,option_id,ship_date,capacity,cutoff,state) VALUES($1,$2,$3,$4,$5,$6)",[productId,r.optionId,r.date,r.capacity,r.cutoff+"+09:00",r.state]);
    }
  }
}

// Called inside the stock transaction. Even concurrent approvals must satisfy the same atomic predicate.
export async function reserveShipSlot(db: DB, id: string, quantity: number) {
  const r = await db.query(`UPDATE product_ship_slots SET allocated=allocated+$2
    WHERE id=$1 AND listed AND state='selling' AND capacity-allocated >= $2 AND cutoff>clock_timestamp()
      AND ship_date >= (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date RETURNING id`,[id,quantity]);
  return r.rows.length===1;
}
export async function releaseShipSlot(db: DB, id: string, quantity: number) {
  const r=await db.query("UPDATE product_ship_slots SET allocated=allocated-$2 WHERE id=$1 AND allocated >= $2 RETURNING id",[id,quantity]);
  if (!r.rows.length) throw new Error("출고일별 예약 수량을 확인해 주세요.");
}
