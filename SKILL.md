---
name: fikashop-payments-skills
description: >-
  Integrate fikashop payments and subscriptions: wallet balance and top-up,
  shared-invoice payment, plans, subscribing, feature gating and billing,
  dunning recovery, and server webhooks. Use when building a wallet-powered
  or subscription-powered app against the fikashop API.
---

# Fikashop Payments Integration

**Agent- and stack-neutral:** this skill uses the open Agent Skills format (a folder with `SKILL.md`) and works in any compatible coding agent (Claude Code, Cursor, Codex, Gemini CLI, OpenCode, …) — install it into your agent's skills directory (see the repo README) and invoke the `fikashop-payments-skills` skill. The contract is plain HTTP + JSON: implement it in whatever language/framework your app uses. The TypeScript (`packages/ts`) and Python (`packages/python`) SDKs and the `docs/examples/` files are reference implementations, not requirements.

**Read first:** [REFERENCE.md](contracts/REFERENCE.md) (endpoints, response formats, webhooks) · [SUBSCRIPTIONS.md](contracts/SUBSCRIPTIONS.md) (subscriptions) · [ENDPOINTS.md](contracts/ENDPOINTS.md) (quick reference) · [fixtures/](contracts/fixtures/) ([index](contracts/fixtures/README.md))

**Plain-language terms:** [GLOSSARY.md](contracts/GLOSSARY.md). **Pinned OpenAPI subset:** [openapi-payments.yaml](contracts/openapi-payments.yaml).

## Overview

Fikashop provides payment processing, wallet management, and subscription billing. You integrate by calling our REST API from your app (client) and your server.

**You need two things to start:**

1. An OIDC access token from `https://oidc.fikachu.com` (end-user token for client calls)
2. A partner code or ID for `X-Partner-Id` — supplied for your integration, or resolved from `GET /shop/api/admin/partners/` (staff-token gated; see below). Partner context selects which wallet is billed; omit it and calls fall back to the global wallet / platform catalog (except `user-balance/` and `wallet-debit/`, which require it).

## Which flow?

| Goal                     | Flow              | Key endpoints                                                                              |
| ------------------------ | ----------------- | ------------------------------------------------------------------------------------------ |
| Top up partner wallet    | **Checkout A**    | `GET …/balance/` → `POST …/wallet-deposit/`                                                |
| Read a wallet balance    | **Subscriptions** | `GET …/balance/` (own) or `GET …/user-balance/?user_id=` (another user — partner required) |
| Pay a shared invoice     | **Checkout B**    | `GET …/public/{uuid}/` → `POST …/pay/` → `POST /payments/process/{ref}/`                   |
| Subscribe / manage plans | **Subscriptions** | `GET …/plans/`, `POST …/`, features, `change-plan/`, `cancel/`                             |
| Confirm async payment    | **Webhooks**      | Register `POST /shop/api/admin/webhooks/endpoints/`; verify `Fikashop-Signature`           |

### Tokens

| Context                     | Token                                                                | Use                                            |
| --------------------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| **Client app** (any platform) | User OIDC `access_token` from `https://oidc.fikachu.com`             | Wallet, invoice pay, subscribe, feature bill   |
| **Server** (backend jobs)   | `FIKASHOP_ADMIN_ACCESS_TOKEN` (a staff user's token, dashboard **Settings → API keys**) | Register webhook endpoints, admin partner/catalog APIs |

**Never** ship the admin token in client bundles (`EXPO_PUBLIC_*`, mobile storage).

### Partner (`X-Partner-Id`)

```http
GET /shop/api/admin/partners/
Authorization: Bearer {access_token}
```

Returns businesses the signed-in staff user may administer (`results[]`). Use each row's **`code`** or **`id`** as `X-Partner-Id`. Then:

```ts
client.configurePartner("https://api.fikashop.app", partnerCode);
```

Partner context is **optional on most routes**: without it, wallet calls use the global wallet and the catalog shows platform plans only. It is **required** for `GET …/user-balance/` (`400` if absent) and `wallet-debit/`. Public invoice routes need neither auth nor partner — the invoice carries its own partner. Send the same partner on subscribe, balance, deposit, feature bill, and transactions so billing stays in one wallet.

## Client essentials

**Methods** — always from API, never hardcoded:

- Top-up: `GET …/subscriptions/balance/` → exclude `wallet` method; read `balances[]` when the user can hold more than the default currency
- Invoice: `GET …/public/{uuid}/` → respect `public_pay_blocked`
- Country: append `?country={ISO_CODE}` (e.g. `?country=TZ`) to only list methods available in the payer's country; each method carries `countries[]` (empty = worldwide)

**input_fields** — from selected method only:

- Submit keyed by `field.code` (not `label`/`name`)
- Field `type` drives the control: text-like types (`string`, `phone_number`) → string input; `boolean` → boolean; numeric/date types → submit a matching string/number value. If you use the reference SDKs, their field helpers (`getInputFieldsForMethod`, `validateFieldValues`, `defaultFieldValues`) do this mapping; otherwise map the types yourself.
- Reset form when method changes
- Invoice pay: submit `input_fields` on **capture** (`POST /payments/process/{ref}/`), not on `/pay/`

**Checkout A (top-up):** balance → `POST …/wallet-deposit/` with `variant` + `input_fields`

**Checkout B (invoice):** public GET → `POST …/pay/` → `payment_reference` → `POST …/payments/process/{ref}/` with `action: capture`

- `/payments/` is **root-mounted** — do not prefix with `/shop/api/`
- Pay response includes `process_url` as well as `payment_reference`
- Or hand off to the hosted page `/invoices/{uuid}` with optional `success_url` / `cancel_url` / `failure_url` return URLs (HTTPS; `{INVOICE_UUID}`, `{INVOICE_NUMBER}`, `{PAYMENT_REFERENCE}`, `{STATUS}` placeholders supported)

### Response envelope

Payment capture (`POST /payments/process/{ref}/`) and wallet deposit go through the same provider-response helper. Bodies are **not** perfectly uniform across providers — handle each `status`:

| `status` value | Meaning                                      | Next action                    |
| -------------- | -------------------------------------------- | ------------------------------ |
| `"waiting"`    | Async provider accepted (STK push sent) — the usual non-redirect capture outcome | Wait for webhook or poll       |
| `"redirect"`   | User must visit `redirect_url`               | Open URL in browser            |
| `"error"`      | Validation or provider error                 | Show `detail` to user          |
| `"confirmed"`  | Sync-confirmed raw payment status (wallet-deposit fallback path) | Done — poll invoice or balance |

Error bodies carry `detail` and usually a `meta` object; a `code` field may also be present but can differ from the HTTP status (and may be `null`). Wallet-deposit **validation** errors are plain field errors / `{"detail": …}` with no envelope. Do not assume `meta` is absent on errors.

```json
{
  "status": "error",
  "code": 400,
  "detail": "Missing billing_phone for PayInTZ collection",
  "meta": { "invoice_uuid": "a1b2c3d4-e5f6-7890-abcd-ef1234567890" }
}
```

Do not confuse this semantic `status` with the raw django-payments status in webhooks (`confirmed`, `error`, etc.). Canonical status mapping: [status-map.json](contracts/status-map.json)

## Subscriptions

Full detail: [SUBSCRIPTIONS.md](contracts/SUBSCRIPTIONS.md) — endpoints, fixtures, recovery, feature API, errors.

Base path: `/subscriptions/api/subscriptions/`.

### Dashboard + catalog

1. `GET …/subscriptions/` — paginated subscriptions + wallet `balance`, `currency`, `balances[]` (`?page=`/`?size=`, `?tags=` AND, `?point=`); filter on `active`, `cancelled`, `unpaid_invoices`
2. `GET …/balance/` — caller's wallet: `wallet_id`, `balance` (default currency), `currency`, `balances[]`, deposit-eligible `payment_methods`
3. `GET …/user-balance/` — another user's partner-scoped balance. Send **at least one** of `?user_id=` / `?phone=` / `?email=`; several identifiers are accepted when they resolve to the same user (mismatch → `400`). Partner context **required** (`400` if absent, `404` if unknown); allowed for self, `is_staff`/`is_superuser`, or partner staff reading a user linked to that partner (`403` otherwise). An email shared by two users is a `400`. SDK: `getUserBalance(client, { userId | phone | email })`
4. `GET …/plans/` — read-only catalog; `?tags=` (AND), `?point=lng,lat` (geofence), `?includes=subscribed_plan_cost_id`; subscribe with `costs[].slug`
5. `GET …/plans/{plan_id}/` — single plan (same scope rules)
6. `GET …/usage-by-plan/{plan_id}/` or `…/usage-by-id/{subscription_id}/` — subscription + `feature_usage`
7. `GET …/plan-options/?for_subscription={uuid}` — same-plan billing options for change-plan UI

**Multi-currency:** `balance` is always the **default currency** (`TZS`); `currency` names it and `balances[]` lists every currency the wallet holds — default currency first, then alphabetical. A wallet is one ledger account per `(user, partner)`, so the same user can hold different currencies _and_ different totals per partner. Amounts are signed (a wallet can go negative) and are JSON **numbers** on balance/list/transactions responses (`exchange_rate` stays a string). Never add `balances[]` amounts together — no FX conversion is applied. Fixtures: [balance-with-methods.json](contracts/fixtures/balance-with-methods.json), [user-balance.json](contracts/fixtures/user-balance.json).

### Subscribe

`POST …/` with `{ "plan_cost_slug": "pro-monthly" }` — immediate wallet charge.

**Billing vs subscribed partner:** wallet debits use `X-Partner-Id` / `?partner=` (stored in `meta.partner_id`). Shop-specific entitlements use optional body `subscribed_partner` (returned as `subscribed_partner_id` / `subscribed_partner_code`).

| Result                                      | Meaning               | Next step                                                                    |
| ------------------------------------------- | --------------------- | ---------------------------------------------------------------------------- |
| `201`, `active: true`                       | Funded                | Gate features                                                                |
| `200`, `active: true`                       | Already subscribed (idempotent re-subscribe) | Gate features                                            |
| `402`, `active: false`, `unpaid_invoices[]` | Underfunded / dunning | Path A (top-up) or Path B (pay invoice uuid) — see SUBSCRIPTIONS.md recovery |

### Feature gate → bill

1. `GET …/features/{code}/access/` — read `allowed` before each gated action
2. If allowed, perform action, then `POST …/features/{code}/bill/` with `{ "quantity": 1 }`
3. Pass `?subscription_id=` when user has multiple active subscriptions; `?subscribed_partner=` when entitlements are shop-specific; `?point=` to require a covering plan fence
4. Handle `402` (insufficient wallet → top up), `429` (quota exceeded, no overage)
5. Pass **`Idempotency-Key`** on bill for safe retries (only 2xx responses are cached for 24h; a concurrent same-key request gets `425`)

### Change / cancel / history

- Change: `POST …/change-plan/` — `immediate` (prorate credit + charge new + restart dates; `402` if underfunded) or `next_cycle` (schedule `pending_plan_cost_*` until renewal)
- Cancel: `POST …/cancel/` with `subscription_id`
- History: `GET …/transactions/?page=&size=`

### Recovery (underfunded / failed renewal)

- **Path A:** `wallet-deposit` → wait for `wallet.deposit_succeeded` or poll balance → system retries billing ~1 min
- **Path B:** pay `unpaid_invoices[].uuid` via Checkout B → `invoice.payment_succeeded` restores subscription **without second wallet debit**
- Watch `billing_retry_exhausted: true` — auto-billing paused until payment succeeds

If `status` is `'redirect'` on deposit, open `redirect_url`. If `'waiting'`, wait for webhook (STK push or async PSP). If `'confirmed'`, the deposit settled synchronously — refresh the balance.

## Webhooks (server)

Client apps **never** receive webhooks. Your server registers an endpoint, then fikashop delivers event envelopes to it as `POST` requests.

### 1. Register your endpoint

Requires the **server admin token** (`FIKASHOP_ADMIN_ACCESS_TOKEN`). Send your receiver URL and a secret — fikashop signs every delivery with that secret:

```http
POST /shop/api/admin/webhooks/endpoints/
Authorization: Bearer {admin_token}
X-Partner-Id: {partner_code}
Content-Type: application/json

{
  "url": "https://your-app.example/webhooks/fikashop",
  "secret": "whsec_your_shared_secret",
  "enabled": true,
  "is_default": true,
  "subscribed_events": []
}
```

- `subscribed_events: []` (empty) = receive **all** event types. To limit, list event names (e.g. `["payment.succeeded", "subscription.updated"]`).
- `secret` is **write-only** — never returned in responses; keep it server-side. Always set one: a blank secret registers successfully but deliveries are then **unsigned**.
- Partner scope is optional: `X-Partner-Id` header, `?partner=`, session, or body `"partner": <int>`; omit all and the endpoint is global (receives events for every partner). `is_default` only orders fan-out — every enabled, subscribed endpoint still receives matching events.
- Returns `201` with the created endpoint (`id`, `uuid`, `url`, `enabled`, `is_default`, `subscribed_events`, `partner`, `created_at`).

Ready-to-run: [server-webhook-setup.ts](docs/examples/server-webhook-setup.ts) (TS) · [server-webhook-setup.py](docs/examples/server-webhook-setup.py) (Python)

### 2. Receive and verify events

- **`Fikashop-Signature`** = HMAC-SHA256 over `{timestamp}.{raw_body}`
- Verify **raw request bytes** — do not re-serialize JSON
- Dedupe on envelope **`id`** (stable event id)
- Route events with whatever stack you run your receiver in. With the reference SDKs: `createWebhookRouter` / `processUnifiedWebhook` (TS) or `create_webhook_router` / `process_unified_webhook` (Python)

Acknowledge promptly with `200`; fikashop retries failed deliveries.

### 3. Handle event types

| Type                                   | When                                                 |
| -------------------------------------- | ---------------------------------------------------- |
| `payment.created`                      | Gateway payment session opened                       |
| `payment.processing`                   | Payment waiting / in flight                          |
| `payment.succeeded`                    | Gateway payment confirmed                            |
| `payment.failed` / `payment.cancelled` | Payment error or cancelled                           |
| `payment.refunded`                     | Refund posted                                        |
| `checkout.session.created`             | Hosted checkout session created                      |
| `checkout.session.completed`           | Hosted checkout completed; a delayed payment may still be pending |
| `checkout.session.async_payment_succeeded` | Delayed payment for a completed hosted checkout succeeded |
| `checkout.session.async_payment_failed` | Delayed payment for a completed hosted checkout failed |
| `checkout.session.expired`             | Hosted checkout session expired before completion    |
| `invoice.created` / `invoice.updated` / `invoice.cancelled` / `invoice.deleted` | Invoice lifecycle                  |
| `invoice.payment_succeeded`            | Invoice paid or partially paid                       |
| `invoice.settlement_posted` / `invoice.settlement_failed` | Ledger settlement          |
| `invoice.fiscal.submitted` / `invoice.fiscal.accepted` / `invoice.fiscal.rejected` | Fiscal (tax authority) submission state |
| `wallet.deposit_succeeded`             | Wallet top-up credited                               |
| `wallet.transfer_succeeded`            | Peer-to-peer wallet transfer credited                |
| `subscription.created`                 | User subscribed via API                              |
| `subscription.updated`                 | Activation, renewal, dunning recovery, billing state, scheduled cancel / reactivate |
| `subscription.cancelled`               | Subscription cancelled                               |
| `subscription.past_due`                | Dunning invoice or failed renewal                    |

Full flow (register → receive → handle): [server-webhook-setup.ts](docs/examples/server-webhook-setup.ts) (register, TS) · [server-webhook-setup.py](docs/examples/server-webhook-setup.py) (register, Python) · [express_webhook.ts](docs/examples/express_webhook.ts) (receive) · [webhook-host-handler.ts](docs/examples/webhook-host-handler.ts) (process) · [fastapi_webhook.py](docs/examples/fastapi_webhook.py) (receive, Python) · [django_reference.md](docs/examples/django_reference.md) (receive, Django)

## Reference SDKs (optional)

The HTTP contract above is canonical — implement it directly in any language. The SDKs below are reference implementations (`packages/ts`, `packages/python`) provided for convenience; you do not need them to integrate.

| Layer                  | Key symbols (`packages/ts` unless noted)                                                                                                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client setup           | `createFikashopClient`, `client.configurePartner(...)`, `listUserPartners`, `parsePartnerList`                                                                                                                                                                                                                                  |
| Methods                | `getDepositPaymentMethods`, `getInputFieldsForMethod`, `validateFieldValues`, `defaultFieldValues`                                                                                                                                                                                                                  |
| Checkout A             | `walletDeposit` (`idempotencyKey`), `buildDepositPayload`                                                                                                                                                                                                                                                           |
| Checkout B             | `getPublicInvoice`, `initiatePublicPay`, `capturePayment`, `buildCapturePayload`, `waitForInvoicePaid`                                                                                                                                                                                                              |
| Subscriptions          | `listSubscriptions`, `getSubscriptionBalance`, `getUserBalance`, `getSubscriptionPlans` (`tags`, `point`, `includes`) / `getSubscriptionPlan` (`point`, `includes`), `getUsageByPlan` / `getUsageById`, `subscribeToPlan` (`subscribedPartner`, `clientReference`, `metadata`, `idempotencyKey`), `changePlan`, `cancelSubscription`, `getPlanOptions`, `getSubscriptionTransactions` |
| Admin catalog (server) | `listAdminSubscriptionPlans`, `createAdminSubscriptionPlan`, `updateAdminSubscriptionPlan`, `deleteAdminSubscriptionPlan`, `createAdminPlanCost`, `updateAdminPlanCost`, `deleteAdminPlanCost`, `createAdminPlanFeature`, `updateAdminPlanFeature`, `deleteAdminPlanFeature` — [ADMIN-SUBSCRIPTIONS.md](contracts/ADMIN-SUBSCRIPTIONS.md)         |
| Recovery polls         | `pollSubscriptionActive`, `waitForWalletCredit`                                                                                                                                                                                                                                                                     |
| Features               | `checkFeatureAccess`, `billFeatureUsage` (`idempotencyKey`, `subscriptionId`, `subscribedPartner`, `point`)                                                                                                                                                                                                                  |
| Errors                 | `formatWalletFailure`, `formatSubscriptionFailure`, `formatGatewayFailure`, `describeGatewayFailure`                                                                                                                                                                                                                |
| Lower-level helpers    | `getSubscriptionPaymentMethods`, `listInvoices`, `parseInvoiceList`, `filterDepositMethods`, `normalizeStatus`, `normalizeWebhookStatus` (TS); `normalize_payment_status`, `parse_unified_webhook`, `derive_event_id`, `extract_invoice_reference`, `compute_unified_fikashop_signature` (Python) |
| Webhooks               | `verifyUnifiedFikashopSignature`, `parseUnifiedWebhookEnvelope`, `processUnifiedWebhook`, `createWebhookRouter`, `InMemoryUnifiedWebhookHandler` (TS); `verify_unified_fikashop_signature`, `process_unified_webhook`, `create_webhook_router`, `InMemoryUnifiedWebhookHandler` (Python — note: Python `process_unified_webhook` takes a handler, not a `router` argument; wrap the router in your handler)                                                                                                  |

Runbooks: [PRODUCTION.md](contracts/PRODUCTION.md) · Stripe mapping: [STRIPE-MIGRATION.md](contracts/STRIPE-MIGRATION.md)

Examples: [checkout-invoice.ts](docs/examples/checkout-invoice.ts) · [subscribe-and-topup.ts](docs/examples/subscribe-and-topup.ts) · [plans-by-tag.ts](docs/examples/plans-by-tag.ts) · [admin-subscription-catalog.ts](docs/examples/admin-subscription-catalog.ts) · [feature-gating-and-bill.ts](docs/examples/feature-gating-and-bill.ts) · [dunning-recovery.ts](docs/examples/dunning-recovery.ts) · [express_webhook.ts](docs/examples/express_webhook.ts)

## Hosts and tools

This pack intentionally contains **no demo credentials, demo partner, or local-dev host**. Use the API host and `{PARTNER_ID}` supplied for your integration; examples default to the reference host `https://api.fikashop.app`. Live OpenAPI: Swagger UI at `{API_BASE}/docs/`, machine-readable spec at `{API_BASE}/docs/schema/` (JSON) or `{API_BASE}/docs/openapi.yaml` (YAML); the pinned payments subset is [contracts/openapi-payments.yaml](contracts/openapi-payments.yaml).

## Pitfalls

Wrong submit keys · JSON re-serialize before HMAC · webhooks on mobile · missing invoice correlation · `/shop/api` prefix on `/payments/process/` · subscribing before wallet has funds (underfunded subscribe is `402`) · ignoring `public_pay_blocked` · treating `201` as the only subscribe outcome · **`402` on feature bill** · omitting `subscription_id` for multi-sub users · omitting `subscribed_partner` on feature access/bill when entitlements are shop-specific · reusing an `Idempotency-Key` after a failed request (only 2xx responses replay) · paying dunning invoice then expecting a second wallet debit on restore · admin token in client bundles · registering a webhook with a blank `secret` (deliveries are then unsigned) · confusing capture `status: "waiting"` (async — wait for webhook) with raw webhook `confirmed` status
