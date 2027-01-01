import { rollbackSafely, ApiError, statusErrorCode } from '@/lib/api-errors';
import type { PoolClient } from 'pg';
import shopPool from '@/lib/db-shop';
import { dispatchLineNumbers } from '@/lib/dispatch-number';
import { dispatchIssues } from '@/lib/admin-workflow';
export class DispatchError extends ApiError {
    constructor(message: string, status = 409) { super(statusErrorCode(status), message, status); }
}
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const exportFields = ['id', 'order_number', 'status', 'order_type', 'site', 'buyer_name', 'buyer_phone', 'recipient_name', 'recipient_phone', 'addr_zipcode', 'addr_address', 'addr_detail', 'addr_memo', 'total_amount', 'shipping_fee', 'influencer_name', 'link_code', 'sales_channel', 'created_at'];
const exportOrder = (o: Record<string, unknown>, items: unknown[]) => Object.fromEntries([...exportFields.map(k => [k, o[k]]), ['items', items]]);

function validateSelection(ids: unknown): asserts ids is string[] {
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => !uuid(id)) || new Set(ids).size !== ids.length)
        throw new DispatchError('주문 선택을 확인해주세요.', 400);
}

async function selectedExportOrders(site: string, ids: unknown, db: Pick<PoolClient, 'query'> = shopPool) {
    validateSelection(ids);
    const { rows } = await db.query(`SELECT o.*,
        EXISTS(SELECT 1 FROM refund_operations r WHERE r.order_id=o.id AND r.status NOT IN ('completed','rejected')) AS pending_refunds,
        COALESCE((SELECT jsonb_agg(to_jsonb(oi) || jsonb_build_object('supplier_name',p.supplier_name,'expected_ship_date',COALESCE(to_jsonb(oi)->>'ship_date',to_char(p.expected_ship_date,'YYYY-MM-DD')),'product_code',p.product_code,'parent_product_name',p.name) ORDER BY oi.id)
          FROM order_items oi LEFT JOIN products_shop p ON p.id=COALESCE(oi.product_id,NULLIF(to_jsonb(oi)->>'product_ref','')::uuid) WHERE oi.order_id=o.id),'[]'::jsonb) AS items
        FROM orders o WHERE o.site=$1 AND o.id=ANY($2::uuid[]) ORDER BY o.id`, [site, ids]);
    if (rows.length !== ids.length) throw new DispatchError('현재 사이트의 주문을 찾을 수 없습니다.', 404);
    return rows;
}

// Read-only administrative list: status does not determine whether an order is visible.
export async function currentOrderListExport(site: string, ids: unknown) {
    const rows = await selectedExportOrders(site, ids);
    return rows.map(o => exportOrder(o, o.items));
}

// Historical batches remain immutable. Supplier downloads use a fresh eligibility check.
export async function currentDispatchExport(site: string, ids: unknown, historical?: Record<string, unknown>[], shipDate?: unknown, supplier?: unknown, db?: Pick<PoolClient, 'query'>, handoff = false) {
    if (shipDate !== undefined && (typeof shipDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(shipDate) || !Number.isFinite(Date.parse(shipDate)) || new Date(shipDate).toISOString().slice(0, 10) !== shipDate))
        throw new DispatchError('출고일은 YYYY-MM-DD 형식의 유효한 날짜여야 합니다.', 400);
    if (supplier !== undefined && (typeof supplier !== 'string' || !supplier.trim() || supplier.length > 200))
        throw new DispatchError('공급사를 확인해주세요.', 400);
    const rows = await selectedExportOrders(site, ids, db);
    const snapshot: Record<string, unknown>[] = [], excluded: {order_number:string;reason:string}[] = [];
    for (const o of rows) {
        if (o.status !== 'preparing' || o.pending_refunds || !['shop','campaign'].includes(o.order_type)) {
            excluded.push({order_number:o.order_number,reason:o.pending_refunds?'환불 처리 중':`현재 상태: ${o.status}`});
        } else if (handoff && (o.shipped_at || o.delivered_at || o.tracking_number?.trim() || dispatchIssues({...o, status:'confirmed'}).length)) {
            excluded.push({order_number:o.order_number,reason:'이미 송장이 등록됐거나 결제·배송·상품 정보를 확인해야 합니다.'});
        } else {
            const original = historical?.find(v => v.id === o.id);
            const exportData: Record<string, unknown> = original ? {...original,status:o.status} : exportOrder(o,o.items);
            const items = exportData.items as {id?: string; expected_ship_date?: string; supplier_name?: string}[];
            if (shipDate !== undefined || supplier !== undefined) {
                const numbers = dispatchLineNumbers(o.order_number, items);
                // Number before filtering. A date-specific supplier export must never contain other dates' item rows.
                const dated = items.flatMap((item, index) => (shipDate === undefined || item.expected_ship_date?.slice(0, 10) === shipDate)
                    && (supplier === undefined || item.supplier_name === supplier)
                    ? [{...item, dispatch_line_number:numbers[index], first_order_line:supplier === undefined && index === 0}] : []);
                if (dated.length) snapshot.push({...exportData,...(supplier === undefined ? {} : {total_amount:null,shipping_fee:null}),items:dated});
                else excluded.push({order_number:o.order_number,reason:'선택한 출고일·공급사에 해당하는 발주 상품이 없습니다.'});
            } else snapshot.push(exportData);
        }
    }
    return {snapshot,excluded};
}
// Explicit action immediately before external submission. Lock in the same order as
// refund preparation, then read in a new statement so committed refund intents are visible.
export async function startDispatchHandoff(site: string, ids: unknown, batchId: unknown, shipDate?: unknown, supplier?: unknown) {
    if (batchId !== undefined) {
        if (!uuid(batchId) || ids !== undefined) throw new DispatchError('발주 이력을 확인해주세요.',400);
        const {rows} = await shopPool.query('SELECT order_ids FROM admin_dispatch_batches WHERE site=$1 AND id=$2',[site,batchId]);
        if (!rows.length) throw new DispatchError('발주 이력을 찾을 수 없습니다.',404);
        ids = rows[0].order_ids;
    }
    validateSelection(ids);
    const c = await shopPool.connect();
    try {
        await c.query('BEGIN');
        const locked = await c.query('SELECT id FROM orders WHERE site=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',[site,ids]);
        if (locked.rows.length !== ids.length) throw new DispatchError('현재 사이트의 주문을 찾을 수 없습니다.',404);
        const result = await currentDispatchExport(site, ids, undefined, shipDate, supplier, c, true);
        if (result.snapshot.length) {
            // Refunds are order-level: even one exported line means the whole-order refund needs review.
            await c.query('UPDATE orders SET dispatch_handoff_at=NOW() WHERE site=$1 AND id=ANY($2::uuid[]) AND dispatch_handoff_at IS NULL',
                [site,result.snapshot.map(o=>o.id)]);
        }
        await c.query('COMMIT');
        return result;
    } catch (e) { await rollbackSafely(c); throw e; }
    finally { c.release(); }
}

export async function confirmDispatch(site: string, key: unknown, ids: unknown) {
    if (!uuid(key) || !Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => !uuid(id)) || new Set(ids).size !== ids.length)
        throw new DispatchError('주문 선택과 요청 번호를 확인해주세요.', 400);
    const orderIds = [...ids].sort();
    const c = await shopPool.connect();
    try {
        await c.query('BEGIN');
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [site + ':dispatch:' + key]);
        const previous = await c.query('SELECT * FROM admin_dispatch_batches WHERE site=$1 AND request_key=$2', [site, key]);
        if (previous.rows.length) {
            const batch = previous.rows[0];
            if (JSON.stringify([...batch.order_ids].sort()) !== JSON.stringify(orderIds))
                throw new DispatchError('같은 요청 번호로 주문을 바꿀 수 없습니다.');
            await c.query('COMMIT');
            return batch;
        }
        const r = await c.query(`SELECT o.*,EXISTS(SELECT 1 FROM refund_operations r WHERE r.order_id=o.id AND r.status NOT IN ('completed','rejected')) AS pending_refunds FROM orders o WHERE o.id=ANY($1::uuid[]) AND o.site=$2 ORDER BY o.id FOR UPDATE OF o`, [orderIds, site]);
        if (r.rows.length !== orderIds.length)
            throw new DispatchError('현재 사이트의 주문을 찾을 수 없습니다.', 404);
        const items = await c.query(`SELECT oi.*,p.product_code,p.supplier_name,p.name AS parent_product_name,COALESCE(to_jsonb(oi)->>'ship_date',to_char(p.expected_ship_date,'YYYY-MM-DD')) AS expected_ship_date FROM order_items oi LEFT JOIN products_shop p ON p.id=COALESCE(oi.product_id,NULLIF(to_jsonb(oi)->>'product_ref','')::uuid) WHERE oi.order_id=ANY($1::uuid[]) ORDER BY oi.order_id,(oi.product_id IS NULL),oi.id`, [orderIds]);
        const snapshot = r.rows.map(o => {
            const lines = items.rows.filter(i => i.order_id === o.id);
            const issues = dispatchIssues({ ...o, items: lines });
            if (!['shop', 'campaign'].includes(o.order_type))
                issues.push('일반 상품 발주 대상이 아님');
            if (issues.length)
                throw new DispatchError(`${o.order_number}: ${issues.join(' · ')}`);
            // Explicit export fields: never retain payment credentials or admin tokens.
            return exportOrder(o,lines);
        });
        const batch = await c.query('INSERT INTO admin_dispatch_batches(site,request_key,order_ids,snapshot) VALUES($1,$2,$3,$4) RETURNING *', [site, key, orderIds, JSON.stringify(snapshot)]);
        await c.query("UPDATE orders SET status='preparing',updated_at=NOW() WHERE id=ANY($1::uuid[]) AND site=$2", [orderIds, site]);
        await c.query('COMMIT');
        return batch.rows[0];
    }
    catch (e) {
        await rollbackSafely(c);
        throw e;
    }
    finally {
        c.release();
    }
}
