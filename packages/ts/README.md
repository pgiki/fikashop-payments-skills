# @fikashop/payment-gateway-client

```bash
npm install && npm test && npm run build
```

API contract (in the fikashop-payments-skills repository): `contracts/SUBSCRIPTIONS.md` · `contracts/REFERENCE.md` · `contracts/PRODUCTION.md`

## Highlights

| Area | Functions |
|------|-----------|
| Subscriptions | `subscribeToPlan`, `listSubscriptions`, `changePlan`, `cancelSubscription`, `checkFeatureAccess`, `billFeatureUsage` |
| Catalog | `getSubscriptionPlans` — `tags`, `point`, `includes: ['subscribed_plan_cost_id']`; `getSubscriptionPlan` — `point`, `includes`; `getUsageByPlan` / `getUsageById` |
| Checkout | `walletDeposit`, `getPublicInvoice`, `initiatePublicPay`, `capturePayment` |
| Async recovery | `pollSubscriptionActive`, `waitForWalletCredit`, `waitForInvoicePaid` |
| Idempotency | Pass `idempotencyKey` on subscribe, deposit, and feature bill |
| Webhooks | `processUnifiedWebhook`, `createWebhookRouter`, `verifyUnifiedFikashopSignature` |
| Errors | `formatGatewayFailure`, `describeGatewayFailure` |

Examples: `docs/examples/` in the fikashop-payments-skills repository.
