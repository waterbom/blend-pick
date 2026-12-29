import type { Instrumentation } from 'next';

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { reportApiError } = await import('@/lib/api-errors');
    // Route templates contain no customer IDs, query values or credentials.
    reportApiError(error, `${request.method} ${context.routePath}`);
  }
};

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production' ||
      !process.env.SHOP_DATABASE_URL || process.env.NEXT_PHASE === 'phase-production-build') return;
  const { reconcileDatedPayments } = await import('@/lib/payment-attempt');
  const { reportApiError } = await import('@/lib/api-errors');
  // An independent timer keeps provider latency and outages off the checkout path.
  if (process.env.TOSS_SECRET_KEY?.startsWith('live_')) {
    const { processOrderConfirmations } = await import('@/lib/order-confirmation');
    let sending = false;
    setInterval(async () => {
      if (sending) return;
      sending = true;
      try { await processOrderConfirmations(); }
      catch (error) { reportApiError(error, 'order-confirmation.sweep'); }
      finally { sending = false; }
    }, 5_000).unref();
  }
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try { await reconcileDatedPayments(); }
    catch (error) { reportApiError(error,'ship-date.sweep'); }
    finally { running = false; }
  }, 60_000).unref();
}
