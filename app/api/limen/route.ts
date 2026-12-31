import { withApiErrors } from '@/lib/api-errors';
import * as limen from '@/lib/limen-server';
import { guestRoutes } from '@/lib/stay-routes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// LIMEN 손님용 예약 API — 달력·신청·카드 결제·조회·취소. 처리 과정은 lib/stay-routes.ts 에 있다.
const routes = guestRoutes(limen);
export const GET = withApiErrors('GET /api/limen', routes.GET);
export const POST = withApiErrors('POST /api/limen', routes.POST);
