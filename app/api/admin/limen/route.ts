import { withApiErrors } from '@/lib/api-errors';
import * as limen from '@/lib/limen-server';
import { adminRoutes } from '@/lib/stay-routes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// LIMEN 관리자 API — 처리 과정은 lib/stay-routes.ts 에 있다.
const routes = adminRoutes(limen);
export const GET = withApiErrors('GET /api/admin/limen', routes.GET);
export const POST = withApiErrors('POST /api/admin/limen', routes.POST);
