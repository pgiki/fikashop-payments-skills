/**
 * Host webhook endpoint — verify, dedupe, route subscription + payment events.
 * Use with Express/Fastify/Next.js route handlers.
 */
import {
  createWebhookRouter,
  InMemoryUnifiedWebhookHandler,
  processUnifiedWebhook,
} from '@fikashop/payment-gateway-client';

const seenEventIds = new Set<string>();

const handler = {
  isDuplicate(eventId: string) {
    return seenEventIds.has(eventId);
  },
  markReceived(event: { eventId: string }) {
    seenEventIds.add(event.eventId);
  },
  async handleEvent() {
    // Optional audit log — business logic lives in the router below.
  },
};

const handlers = {
  'subscription.updated': async (obj: Record<string, unknown>) => {
    if (obj.active === true) {
      // Unlock features for subscription_id
      console.log('subscription active', obj.subscription_id);
    }
  },
  'subscription.past_due': async (obj: Record<string, unknown>) => {
    console.log('past due — show recovery UI', obj.unpaid_invoices);
  },
  'wallet.deposit_succeeded': async (obj: Record<string, unknown>) => {
    console.log('wallet credited', obj.amount, obj.currency, obj.balance_after);
  },
  'invoice.payment_succeeded': async (obj: Record<string, unknown>) => {
    // Dunning Path B — subscription.updated often follows
    console.log('invoice paid', obj.invoice_uuid, obj.amount_paid);
  },
  'payment.refunded': async (obj: Record<string, unknown>) => {
    console.log('refund posted', obj.refund_id, obj.refunded_amount, obj.payment_reference);
    // Reverse entitlements / notify finance
  },
  'payment.failed': async (obj: Record<string, unknown>) => {
    console.log('payment failed', obj.failure_message, obj.failure_code);
  },
};

const router = createWebhookRouter(handlers);

/** Example Express-style handler */
export async function handleFikashopWebhook(req: {
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
}): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const secret = process.env.FIKASHOP_WEBHOOK_SECRET ?? '';
  const fikashopSignature = String(req.headers['fikashop-signature'] ?? req.headers['Fikashop-Signature'] ?? '');

  return processUnifiedWebhook({
    rawBody: req.rawBody,
    fikashopSignature,
    secret: secret || null,
    handler,
    router: handlers,
  });
}

export { handler, router, seenEventIds };
