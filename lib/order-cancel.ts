import shopPool from '@/lib/db-shop';
import type { SiteKey } from '@/lib/sites';
import { runRefund, RefundError } from '@/lib/refund-operation';
import { releaseShipSlot } from "@/lib/ship-inventory";
import { rollbackSafely, ApiError, apiErrorDetails, statusErrorCode } from '@/lib/api-errors';
function shipmentStarted(order: {status: string; shipped_at?: string | null; tracking_number?: string | null; delivered_at?: string | null}) {
    return order.status === 'shipped' || !!order.shipped_at || !!order.delivered_at || !!order.tracking_number?.trim();
}

export type ShopCancelResult = {ok:true;alreadyCancelled?:true;requested?:true;refunded:boolean} | {ok:false;error:string;httpStatus:number};
// A downloaded preview is not shipment evidence. A deliberate handoff is.
const dispatchReview = (o: Parameters<typeof shipmentStarted>[0] & {dispatch_handoff_at?: string | null}) =>
    shipmentStarted(o) || !!o.dispatch_handoff_at;
class DispatchReviewRequired extends RefundError {}
function cancelFailure(e: unknown): ShopCancelResult {
    const failure = e instanceof RefundError ? new ApiError(statusErrorCode(e.status),e.message,e.status) : e instanceof ApiError ? e : new ApiError('REFUND_REVIEW_REQUIRED', undefined, 503, {cause:e});
    return {...apiErrorDetails(failure),ok:false};
}
async function requestDispatchReview(orderId: string, site?: SiteKey): Promise<ShopCancelResult> {
    try {
        const c = await shopPool.connect();
        try {
            await c.query('BEGIN');
            const scope = [orderId,site??null];
            const {rows} = await c.query("SELECT status FROM orders WHERE id=$1 AND ($2::text IS NULL OR site=$2) AND order_type<>'hotel' FOR UPDATE",scope);
            if (!rows.length) throw new RefundError('주문을 찾을 수 없습니다.',404);
            if (rows[0].status !== 'cancel_requested') {
                const requested = await c.query(`UPDATE orders SET cancel_request_prev_status=status,status='cancel_requested',
                    dispatch_stop_confirmed_at=NULL,dispatch_stop_confirmed_by=NULL,updated_at=NOW()
                    WHERE id=$1 AND ($2::text IS NULL OR site=$2) AND status IN ('paid','confirmed','preparing','shipped')
                    AND (status='shipped' OR dispatch_handoff_at IS NOT NULL OR shipped_at IS NOT NULL OR delivered_at IS NOT NULL OR NULLIF(TRIM(tracking_number),'') IS NOT NULL)
                    AND NOT EXISTS(SELECT 1 FROM refund_operations r WHERE r.order_id=orders.id AND r.status NOT IN ('completed','rejected')) RETURNING id`,scope);
                if (!requested.rows.length) throw new RefundError('출고 상태가 변경되었습니다. 주문 내역에서 다시 확인해주세요.',409);
            }
            await c.query('COMMIT');
            return {ok:true,requested:true,refunded:false};
        } catch (e) { await rollbackSafely(c); throw e; }
        finally { c.release(); }
    } catch (e) { return cancelFailure(e); }
}
export async function cancelShopOrder(orderId:string,reason:string,opts:{deductShipping?:boolean;site?:SiteKey;customerRequest?:boolean;dispatchStopConfirmed?:boolean;requireCancelRequest?:boolean;adminName?:string}={}):Promise<ShopCancelResult> {
    try {
        const found=await shopPool.query("SELECT * FROM orders WHERE id=$1 AND order_type<>'hotel' AND ($2::text IS NULL OR site=$2)",[orderId,opts.site??null]);
        if(!found.rows.length)return {ok:false,error:'주문을 찾을 수 없습니다.',httpStatus:404};
        if(found.rows[0].status==='cancelled')return {ok:true,alreadyCancelled:true,refunded:false};
        if (opts.customerRequest && found.rows[0].status==='cancel_requested') return {ok:true,requested:true,refunded:false};
        if (opts.customerRequest && dispatchReview(found.rows[0])) return requestDispatchReview(orderId, opts.site);
        const result=await runRefund({sourceKey:'cancel:'+orderId,orderId,site:opts.site,
            prepare:async(c,o)=>{
                if(opts.requireCancelRequest && o.status!=='cancel_requested')throw new RefundError('취소 요청 상태가 변경되었습니다. 주문을 다시 확인해주세요.',409);
                if (opts.customerRequest && (o.status==='cancel_requested' || o.dispatch_handoff_at)) throw new DispatchReviewRequired('출고 상태를 확인해야 합니다.',409);
                if(opts.customerRequest && (!['paid','confirmed','preparing'].includes(o.status) || shipmentStarted(o)))throw new RefundError('출고 상태가 변경되었습니다. 주문 내역에서 다시 확인해주세요.',409);
                if(o.order_type==='hotel'||!['paid','confirmed','preparing','shipped','delivered','cancel_requested'].includes(o.status))throw new RefundError('현재 상태는 주문 취소로 변경할 수 없습니다. 교환·반품 상세에서 확인해주세요.');
                if (!opts.customerRequest && (dispatchReview(o) || ['preparing','delivered','cancel_requested'].includes(o.status))) {
                    if (opts.dispatchStopConfirmed !== true) throw new RefundError('공급사 출고 중지 또는 회수 완료를 확인한 뒤 취소 승인해주세요.',409);
                    await c.query('UPDATE orders SET dispatch_stop_confirmed_at=NOW(),dispatch_stop_confirmed_by=$2 WHERE id=$1',[orderId,opts.adminName||'관리자']);
                }
                const refunds=Number((await c.query('SELECT COALESCE(SUM(amount),0) amount FROM order_refund_amounts WHERE order_id=$1',[orderId])).rows[0].amount);
                return {amount:Math.max(0,Number(o.total_amount)-refunds-(opts.deductShipping?Number(o.shipping_fee||0):0)),reason};
            },
            apply:async(c,o)=>{
                if(o.status==='cancelled')return;
                await c.query("UPDATE orders SET status='cancelled',cancelled_at=NOW(),updated_at=NOW(),refund_amount_unresolved=false WHERE id=$1",[orderId]);
                const its=await c.query(`SELECT product_id,option_id,quantity,(to_jsonb(order_items)->>'ship_slot_id') AS ship_slot_id FROM order_items WHERE order_id=$1 AND product_id IS NOT NULL ORDER BY product_id,option_id`,[orderId]);
                for(const i of its.rows){
                    await c.query('UPDATE products_shop SET stock=CASE WHEN stock<0 THEN stock ELSE stock+$1 END,updated_at=NOW() WHERE id=$2',[i.quantity,i.product_id]);
                    const beforeShipping = !shipmentStarted(o) && ['paid','confirmed','preparing'].includes(o.status==='cancel_requested' ? o.cancel_request_prev_status||'' : o.status);
                    if (beforeShipping && i.ship_slot_id) await releaseShipSlot(c,i.ship_slot_id,i.quantity);
                    if(i.option_id)await c.query('UPDATE product_options SET stock=CASE WHEN stock<0 THEN stock ELSE stock+$1 END WHERE id=$2',[i.quantity,i.option_id]);
                }
            }});
        return {ok:true,refunded:result.amount>0,...(result.alreadyCompleted?{alreadyCancelled:true as const}:{})};
    } catch(e) {
        // Handoff may win the lock after the first read. Switch to the same review flow.
        if (e instanceof DispatchReviewRequired) return requestDispatchReview(orderId, opts.site);
        return cancelFailure(e);
    }
}
