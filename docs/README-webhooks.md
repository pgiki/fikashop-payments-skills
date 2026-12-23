<!-- synced from fikashop-api/docs/README-webhooks.md @ 1489c67236ffa2ee4398ab280dbd8f07805ca992 — run scripts/sync-guides.sh to refresh -->

# Fikashop outbound webhooks

Unified, Stripe-style outbound events for payment, invoice, and settlement integrations.

## Overview

Register a **webhook endpoint** per partner via admin API. fikashop-api emits typed events with:

- Stable `event.id` (idempotent per logical occurrence)
- Celery delivery with retries
- `Fikashop-Signature` header (HMAC-SHA256 over `{timestamp}.{body}`)
- Delivery log and replay API

## Admin API

Partner scope is optional (`X-Partner-Id` header, `?partner=`, session, or body `"partner": <int>`); omit all three for a **global** endpoint that receives every partner's events. `is_default` only orders fan-out — every enabled, subscribed endpoint still receives matching events:

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/shop/api/admin/webhooks/endpoints/` | Manage endpoints |
| GET/PATCH/DELETE | `/shop/api/admin/webhooks/endpoints/{id}/` | Update endpoint |
| GET | `/shop/api/admin/webhooks/events/` | Delivery log |
| POST | `/shop/api/admin/webhooks/events/{event_id}/replay/` | Re-deliver event |

### Create endpoint

```json
POST /shop/api/admin/webhooks/endpoints/
{
  "url": "https://your-app.example/webhooks/fikashop",
  "secret": "whsec_...",
  "enabled": true,
  "is_default": true,
  "subscribed_events": []
}
```

Empty `subscribed_events` receives all event types. Always set `secret`: a blank secret registers successfully but deliveries are then **unsigned** (no `Fikashop-Signature`). `livemode` is `false` only when the API runs in debug mode.

## Event envelope

Every delivery uses this shape:

```json
{
  "id": "evt_a1b2c3...",
  "type": "payment.succeeded",
  "api_version": "2026-06-12",
  "created": 1718195525,
  "livemode": true,
  "data": {
    "object": { }
  }
}
```

HTTP headers: `Fikashop-Event-Id`, `Fikashop-Event-Type`, `Fikashop-Delivery-Id`, `Fikashop-Signature`.

## Event catalog (v1)

| Type | When |
|------|------|
| `payment.created` | Gateway payment session opened (`GatewayPayment` created) |
| `payment.processing` | Gateway payment waiting / processing |
| `payment.succeeded` | Gateway payment confirmed |
| `payment.failed` | Gateway payment error |
| `payment.cancelled` | Gateway payment rejected / cancelled |
| `payment.refunded` | Gateway payment refunded |
| `checkout.session.created` | Hosted checkout session created |
| `checkout.session.completed` | Hosted checkout completed; a delayed payment may still be pending |
| `checkout.session.async_payment_succeeded` | Delayed payment for a completed hosted checkout succeeded |
| `checkout.session.async_payment_failed` | Delayed payment for a completed hosted checkout failed |
| `checkout.session.expired` | Hosted checkout session expired before completion |
| `invoice.created` | Invoice created |
| `invoice.updated` | Invoice fields or line items changed |
| `invoice.cancelled` | Invoice status → cancelled |
| `invoice.deleted` | Invoice deleted |
| `invoice.payment_succeeded` | Invoice paid or partially paid |
| `invoice.settlement_posted` | Ledger posting succeeded |
| `invoice.settlement_failed` | Ledger posting failed |
| `invoice.fiscal.submitted` | Fiscal document submitted to tax authority |
| `invoice.fiscal.accepted` | Fiscal document accepted (IVC / TRA confirmed) |
| `invoice.fiscal.rejected` | Fiscal submit rejected or provider error |
| `wallet.deposit_succeeded` | Wallet top-up confirmed and credited |
| `wallet.transfer_succeeded` | Peer-to-peer wallet transfer credited |
| `subscription.created` | User subscribed via `POST …/subscriptions/` |
| `subscription.updated` | Activation, renewal, plan change, dunning recovery, `billing_retry_exhausted`, scheduled cancel (`cancel_at_period_end: true`), or reactivate |
| `subscription.cancelled` | Final cancellation at period end (or immediate) |
| `subscription.past_due` | Dunning invoice created or renewal wallet debit failed |

### Hosted checkout session events (`checkout.session.*`)

The `data.object` is a Stripe-style `checkout.session` snapshot containing the
session id, status, payment status, expiry, total, currency, client reference,
metadata, basket/order/partner identifiers, and safe customer details when
available. Asynchronous outcome events may also include `payment_reference` or
`failure_message`. Signed browser capabilities, partner API secrets, payment
inputs, and success/cancel/failure URLs are never included.

### Fiscal `data.object` fields

| Field | Description |
|-------|-------------|
| `invoice_uuid` | Invoice UUID |
| `invoice_id` | Invoice PK |
| `fiscal_document_id` | Cached fiscal document PK |
| `provider` | Adapter code (e.g. `mojatax`) |
| `status` | `submitted` / `accepted` / `rejected` |
| `verification_code` | TRA verification / IVC when present |
| `error_code` / `error_message` | Present on rejection |

See also `tax_authority/INTEGRATION.md` (self-onboard + fiscal events).

### Subscription `data.object` fields

| Field | Description |
|-------|-------------|
| `subscription_id` | `UserSubscription` UUID |
| `user_id` | Owner user PK |
| `partner_id` | Billing partner PK (from subscription meta) |
| `active` | Whether subscription is active |
| `cancelled` | Cancellation flag (terminal) |
| `cancel_at_period_end` | Scheduled cancel — access kept until period end |
| `canceled_at` | When cancellation was requested |
| `plan_cost_slug` | Current billing option slug |
| `client_reference` | Integrator correlation id (optional) |
| `metadata` | Integrator JSON object (optional) |
| `unpaid_invoices` | Pending dunning invoices summary |
| `billing_retry_exhausted` | Auto-retry cap reached |

## Recommended handler flow

```text
1. Verify Fikashop-Signature (reject if timestamp > 5 minutes old)
2. Dedupe on event.id
3. Switch on event.type:
   - payment.created          → store payment_reference, show pay UI
   - payment.processing       → show in-flight state
   - payment.succeeded        → mark checkout session paid
   - payment.failed/cancelled → unblock UI, offer retry
   - payment.refunded         → reverse payment in your system
   - invoice.created/updated  → sync invoice record
   - invoice.payment_succeeded→ mark invoice paid/partial in your billing system
   - invoice.settlement_*     → post ride payout / notify mobility platform
   - wallet.deposit_succeeded → credit subscription wallet view
4. Return 2xx quickly; process async
```

## Delivery & signature semantics

- **Signature header:** `Fikashop-Signature: t=<unix_seconds>,v1=<hex_hmac_sha256>`.
- **Signed payload:** HMAC-SHA256 of `"<t>.<raw-body-bytes>"` using the endpoint `secret`. Verify against the exact raw request body (do not re-serialize JSON).
- **Freshness:** SDK verifiers default to a 300-second timestamp tolerance (`t` vs current time). Reject stale/malformed signatures.
- **Secret:** set a non-empty secret on the endpoint. Blank secret means deliveries are unsigned.
- **Delivery model:** asynchronous, at-least-once; duplicates/retries are possible. Dedupe by `event.id` and make handlers idempotent. Return `2xx` after accepting the event; process side effects async. Exact retry/backoff/attempt limits are deployment-configured (confirm with FikaShop ops).
- **Observability/replay:** use `GET /shop/api/admin/webhooks/events/` and `POST /shop/api/admin/webhooks/events/{event_id}/replay/`.

## `data.object` quick map (minimum fields to rely on)

| Event family | Key fields (see fixtures/examples for full shape) |
| --- | --- |
| `payment.*`, `wallet.deposit_succeeded` | `payment_reference`, `status`, `variant`, `amount`, `captured_amount`, `currency`, `partner_id`, `gateway_payment_id`, `created_at`; plus `confirmed_at` on success, `failure_*` on failure/cancel, `refunded_amount`/`refund_id` on refund |
| `invoice.*` | `invoice_uuid`, `external_invoice_reference`, `number`, `status`, `total`, `balance`, `amount_paid`, `currency`, `due_date`, `partner_id`; `invoice.payment_succeeded` also includes `payment_reference`, `payment_amount`, `invoice_payment_uuid` |
| `checkout.session.*` | Stripe-style session snapshot: `id`, `status`, `payment_status`, `expires_at`, `amount_total`, `currency`, `client_reference_id`, `metadata`, `basket_id`, `order_id`, `order_number`, `partner_id`, safe `customer_details`; async events may include `payment_reference`/`failure_message` |
| `subscription.*` | `subscription_id`, `user_id`, `partner_id`, `active`, `cancelled`, `cancel_at_period_end`, `canceled_at`, `plan_cost_slug`, `client_reference`, `metadata`, `unpaid_invoices`, `billing_retry_exhausted` (+ `date_billing_next`/`updated_at` when present) |
| `wallet.transfer_succeeded` | wallet transfer object (see emitted payload in your environment; treat unknown fields as additive) |

Full per-event matrix (fixtures + key fields): [../contracts/WEBHOOK-EVENTS.md](../contracts/WEBHOOK-EVENTS.md).

Always handle unknown event types/fields additively (ignore what you don't recognize).

See also README-invoice-api-integration.md.

## Payload reference

### Payment events (`payment.*`, `wallet.deposit_succeeded`)

Shared gateway payment object fields:

| Field | Description |
|-------|-------------|
| `payment_reference` | Fikashop token — use as idempotency key for your checkout session |
| `provider_transaction_id` | PSP reference (`GatewayPayment.transaction_id`) |
| `status` | `preauth`, `waiting`, `confirmed`, `error`, `rejected`, `refunded`, … |
| `variant` | Payment method code (e.g. `mpesa`, `snippe`) |
| `amount` | Payment total requested |
| `captured_amount` | Amount captured so far (supports partial capture) |
| `currency` | ISO currency code |
| `invoice_uuid` | Linked invoice when paying an invoice |
| `external_invoice_reference` | Your invoice reference from payment metadata |
| `intent` | e.g. `wallet-deposit` for top-ups |
| `partner_id` | Oscar partner id |
| `gateway_payment_id` | Internal payment row id |
| `created_at` | ISO timestamp when session was created |
| `confirmed_at` | ISO timestamp when confirmed (on `payment.succeeded`) |
| `failure_message` | Human-readable error (on `payment.failed` / `payment.cancelled`) |
| `failure_code` | PSP error code when available |
| `refunded_amount` | Amount refunded (on `payment.refunded`) |
| `refund_id` | PSP refund reference (on `payment.refunded`) |

**Example `payment.succeeded`:**

```json
{
  "id": "evt_…",
  "type": "payment.succeeded",
  "api_version": "2026-06-12",
  "created": 1718195600,
  "livemode": true,
  "data": {
    "object": {
      "payment_reference": "9f86d081…",
      "provider_transaction_id": "PAYABCDEF123456",
      "status": "confirmed",
      "variant": "mpesa",
      "amount": "15000.00",
      "captured_amount": "15000.00",
      "currency": "TZS",
      "invoice_uuid": "a1b2c3d4-…",
      "external_invoice_reference": "ext-inv-rider-8842",
      "intent": "",
      "partner_id": 42,
      "gateway_payment_id": 991,
      "created_at": "2026-06-04T10:00:00+00:00",
      "confirmed_at": "2026-06-04T10:05:00+00:00",
      "failure_message": "",
      "failure_code": "",
      "refunded_amount": "",
      "refund_id": ""
    }
  }
}
```

**Example `payment.refunded`:**

```json
{
  "type": "payment.refunded",
  "data": {
    "object": {
      "payment_reference": "9f86d081…",
      "status": "refunded",
      "refunded_amount": "15000.00",
      "refund_id": "RF-999",
      "provider_transaction_id": "PAYABCDEF123456"
    }
  }
}
```

### Invoice events (`invoice.created`, `invoice.updated`, `invoice.cancelled`)

| Field | Description |
|-------|-------------|
| `invoice_uuid` | Fikashop invoice UUID |
| `external_invoice_reference` | Your canonical invoice reference |
| `number` | Fikashop invoice number |
| `status` | `pending`, `partially_paid`, `paid`, `cancelled`, … |
| `total` | Invoice total |
| `balance` | Remaining balance |
| `amount_paid` | Cumulative amount paid |
| `currency` | ISO currency code |
| `due_date` | ISO due date or empty |
| `partner_id` | Resolved partner id |

Note: `invoice.created` may arrive before line items are saved; listen for `invoice.updated` when totals change.

### `invoice.payment_succeeded`

| Field | Description |
|-------|-------------|
| `amount_paid` | Cumulative paid on invoice (refreshed from DB) |
| `balance` | Remaining balance after this payment |
| `payment_amount` | Amount from the triggering payment event |
| `payment_reference` | Gateway payment token for this payment |
| `invoice_payment_uuid` | Fikashop `InvoicePayment` UUID |
| `amount` | Alias of `amount_paid` (backward compatible) |

**Example:**

```json
{
  "type": "invoice.payment_succeeded",
  "data": {
    "object": {
      "invoice_uuid": "a1b2c3d4-…",
      "external_invoice_reference": "ext-inv-rider-8842",
      "number": "INV-2026-0042",
      "status": "partially_paid",
      "amount_paid": "5000.00",
      "balance": "10000.00",
      "currency": "TZS",
      "payment_reference": "9f86d081…",
      "payment_amount": "5000.00",
      "invoice_payment_uuid": "b2c3d4e5-…",
      "amount": "5000.00"
    }
  }
}
```

### Settlement events (`invoice.settlement_posted`, `invoice.settlement_failed`)

Rich mobility/settlement object — includes `ride_id`, `settlement_idempotency_key`, `hordak_transaction_id`, settlement rules hashes, etc. See `webhooks/payloads.settlement_object`.

### `wallet.deposit_succeeded`

All gateway payment fields plus:

| Field | Description |
|-------|-------------|
| `intent` | Always `wallet-deposit` |
| `user_id` | User whose wallet was credited |
| `wallet_id` | Hordak wallet account UUID |
| `balance_after` | Wallet balance after credit |

## Verify signatures

Header: `Fikashop-Signature: t={unix},v1={hex}`

Signed payload: `{unix}.` + raw JSON body bytes.

Python helper: `webhooks.services.signing.verify_signature_header`

## Idempotency

- Use `event.id` as dedup key (stable for the same logical event)
- Each HTTP attempt has `Fikashop-Delivery-Id` (unique per retry)

## Per-resource endpoint override

Set `fields.webhook_endpoint_id` on the related domain object (e.g. an invoice) to
route events for that resource to a specific registered endpoint. Internally,
`WebhookEvent` stores an optional GenericForeignKey (`related_object_type` /
`related_object_id`) for admin filtering and replay — not as part of the
consumer envelope.

See also README-invoice-api-integration.md.
