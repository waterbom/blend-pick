import { withApiErrors } from '@/lib/api-errors';
import { vieumGate, vieumServer } from '@/lib/vieum-server';
import { guestRoutes } from '@/lib/stay-routes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 븨움(VIEUM)의 손님용 예약 API. 공개 전에는 관리자 외에는 404 로 답한다.
const routes = guestRoutes(vieumServer, vieumGate);
export const GET = withApiErrors('GET /api/vieum', routes.GET);
export const POST = withApiErrors('POST /api/vieum', routes.POST);
