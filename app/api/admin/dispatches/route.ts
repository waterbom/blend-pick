import { withApiErrors, readJsonObject, apiErrorResponse } from '@/lib/api-errors';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAdminToken } from '@/lib/auth';
import { currentAdminSite } from '@/lib/admin-site';
import shopPool from '@/lib/db-shop';
import { confirmDispatch, currentDispatchExport, startDispatchHandoff, DispatchError } from '@/lib/admin-dispatch';
async function authorized() { const t = (await cookies()).get('admin_token')?.value; return t && await verifyAdminToken(t); }
async function handlePOST(req: Request) {
    if (!await authorized())
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const b = await readJsonObject(req);
        const site = (await currentAdminSite()).key;
        if (b.action === 'download') return NextResponse.json(await currentDispatchExport(site,b.orderIds,undefined,b.shipDate,b.supplier));
        if (b.action === 'handoff') {
            const origin = req.headers.get('origin');
            if (req.headers.get('sec-fetch-site') === 'cross-site' || (origin && !['https://','http://'].some(protocol=>origin===protocol+(req.headers.get('host') ?? ''))))
                return NextResponse.json({error:'관리자 페이지에서 다시 시도해주세요.'},{status:403});
            return NextResponse.json(await startDispatchHandoff(site,b.orderIds,b.batch_id,b.shipDate,b.supplier), {headers:{'Cache-Control':'no-store'}});
        }
        if (b.action !== undefined) return NextResponse.json({error:'지원하지 않는 발주 작업입니다.'},{status:400});
        return NextResponse.json(await confirmDispatch(site, b.request_key, b.orderIds));
    }
    catch (e) {
        return apiErrorResponse(e, { error: e instanceof DispatchError ? e.message : '발주 결과를 확인하지 못했습니다. 이력에서 확인 후 같은 요청으로 다시 시도해주세요.' }, { status: e instanceof DispatchError ? e.status : 500 });
    }
}
async function handleGET(req: Request) {
    if (!await authorized())
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const site = (await currentAdminSite()).key, id = new URL(req.url).searchParams.get('id');
    if (id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    const r = id ? await shopPool.query('SELECT id,snapshot,created_at FROM admin_dispatch_batches WHERE site=$1 AND id=$2', [site, id]) : await shopPool.query('SELECT id,request_key,created_at,cardinality(order_ids) AS order_count FROM admin_dispatch_batches WHERE site=$1 ORDER BY created_at DESC LIMIT 10', [site]);
    if (!id) return NextResponse.json(r.rows);
    const batch = r.rows[0];
    if (!batch) return NextResponse.json({error:'이력을 찾을 수 없습니다.'},{status:404});
    try {
        const current = await currentDispatchExport(site,batch.snapshot.map((o: {id:string})=>o.id),batch.snapshot,new URL(req.url).searchParams.get('shipDate') ?? undefined,new URL(req.url).searchParams.get('supplier') ?? undefined);
        return NextResponse.json({...batch,...current});
    } catch(e) {
        return apiErrorResponse(e, {error:e instanceof DispatchError?e.message:'현재 출고 대상을 확인하지 못했습니다.'},{status:e instanceof DispatchError?e.status:500});
    }
}

export const POST = withApiErrors('POST /api/admin/dispatches', handlePOST);
export const GET = withApiErrors('GET /api/admin/dispatches', handleGET);
