/** Route unified webhook envelopes to typed handlers by `envelope.type`. */
export function createWebhookRouter(handlers) {
    return async function routeWebhook(envelope) {
        const handler = handlers[envelope.type];
        if (!handler)
            return false;
        const obj = envelope.data?.object ?? {};
        await handler(obj, envelope);
        return true;
    };
}
export const WEBHOOK_EVENT_TYPES = [
    'payment.created',
    'payment.processing',
    'payment.succeeded',
    'payment.failed',
    'payment.cancelled',
    'payment.refunded',
    'checkout.session.created',
    'checkout.session.completed',
    'checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed',
    'checkout.session.expired',
    'invoice.created',
    'invoice.updated',
    'invoice.cancelled',
    'invoice.deleted',
    'invoice.payment_succeeded',
    'invoice.settlement_posted',
    'invoice.settlement_failed',
    'invoice.fiscal.submitted',
    'invoice.fiscal.accepted',
    'invoice.fiscal.rejected',
    'wallet.deposit_succeeded',
    'wallet.transfer_succeeded',
    'subscription.created',
    'subscription.updated',
    'subscription.cancelled',
    'subscription.past_due',
];
//# sourceMappingURL=webhook-router.js.map