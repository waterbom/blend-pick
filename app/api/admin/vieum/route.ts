import { withApiErrors } from '@/lib/api-errors';
import { adminRoutes } from '@/lib/stay-routes';
import { vieumServer } from '@/lib/vieum-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 븨움(VIEUM) 관리자 API — LIMEN 과 같은 처리 과정, 예약 원장만 다르다.
const routes = adminRoutes(vieumServer);
export const GET = withApiErrors('GET /api/admin/vieum', routes.GET);
export const POST = withApiErrors('POST /api/admin/vieum', routes.POST);
