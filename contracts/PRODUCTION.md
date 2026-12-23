# Production integration guide

Operational patterns for shipping fikashop payments and subscriptions in production.

See also [STRIPE-MIGRATION.md](STRIPE-MIGRATION.md) for concept mapping from Stripe.

---

## Auth tokens

| Context | Token | Storage |
|---------|-------|---------|
| **Server** (webhook registration, admin APIs) | `FIKASHOP_ADMIN_ACCESS_TOKEN` (staff user's token, dashboard **Settings → API keys**) | Server env / secrets manager only |
| **Client** (React, React Native, web checkout) | End-user OIDC `access_token` from `https://oidc.fikachu.com` | Secure session storage — **never** admin token |

Subscription routes are **user-scoped**. The admin token configures webhooks and **subscription catalog** (`/shop/api/admin/subscription-plans/`); it does not substitute for customer login on subscribe or feature routes.

---

## Async subscription state machine

Wallet-first subscribe is synchronous when the wallet is funded; otherwise:

1. `POST …/subscriptions/` → `402` with `active: false`, optional `unpaid_invoices[]`, `recovery.recommended_action`
2. Celery `PlanManager` retries billing about **every minute**
3. Integrators recover via **webhook-first** (`subscription.past_due`, `wallet.deposit_succeeded`, `subscription.updated`) or poll helpers (`pollSubscriptionActive`)

Do **not** call subscribe again to “retry” — poll or wait for webhooks.

---

## Idempotency

Send `Idempotency-Key` (or `X-Idempotency-Key`) on:

- `POST …/subscriptions/`
- `POST …/wallet-deposit/`
- `POST …/features/{code}/bill/`

Same key + same user + partner + route returns the cached response for **24 hours** — but only **2xx** responses are cached. Failures (`402`/`400`/…) release the key and a retry re-executes; a concurrent same-key request receives **`425`** after a short wait. Use a UUID per user action (subscribe tap, deposit confirm, bill click), and never reuse a bill key with a different `quantity` (feature bill keeps an additional per-subscription cache keyed by your key). `change-plan/` does **not** honour the header.

---

## Redirect payments

When deposit or invoice pay returns `status: redirect`:

1. Send the user to `redirect_url`
2. On return, **refresh the OIDC access token** if the session may have expired
3. Confirm via webhook (`payment.succeeded`, `wallet.deposit_succeeded`, `invoice.payment_succeeded`) — do not assume success from the redirect alone

---

## Webhook recovery (recommended)

Register endpoints with the server admin token — see [server-webhook-setup.ts](../docs/examples/server-webhook-setup.ts) (TS) or [server-webhook-setup.py](../docs/examples/server-webhook-setup.py) (Python). Send your receiver URL and a shared secret; empty `subscribed_events` receives all event types.

**Subscription catalog admin** (plans, costs, features) uses the same admin token with `X-Partner-Id` — see [ADMIN-SUBSCRIPTIONS.md](ADMIN-SUBSCRIPTIONS.md) and [docs/examples/admin-subscription-catalog.ts](../docs/examples/admin-subscription-catalog.ts). Keep catalog management on your backend; customers still use user tokens for `GET …/plans/` and subscribe.

| Event | Action |
|-------|--------|
| `subscription.past_due` | Show pay dunning or top-up UI |
| `wallet.deposit_succeeded` | Poll subscription or refresh dashboard |
| `subscription.updated` with `active: true` | Unlock features |
| `invoice.payment_succeeded` (dunning) | Same as `subscription.updated` after dunning pay |

Use `createWebhookRouter()` from the SDK to dispatch by `type`. Node backends can use `processUnifiedWebhook()` (TS parity with Python).

**Poll helpers:** `pollSubscriptionActive`, `waitForWalletCredit`, `waitForInvoicePaid` (Checkout B / dunning Path B).

### Delivery & signature semantics (what to code for)

- **At-least-once delivery.** Deliveries are asynchronous and may be retried; duplicates can occur. Dedupe by `event.id` before side effects. (Exact retry schedule/attempt cap is deployment-configured; confirm with FikaShop ops if you need an SLA.)
- **Acknowledge fast.** Return a `2xx` once the event is accepted/stored; process asynchronously. Non-2xx responses may be retried.
- **Verify signature against the raw body bytes.** Header: `Fikashop-Signature: t=<unix_seconds>,v1=<hex_hmac_sha256>`. Signature is HMAC-SHA256 of `"<t>.<rawBody>"` using your endpoint secret.
- **Replay protection.** The TS/Python SDK verifiers default to a 300-second tolerance on `t` (configurable). Reject malformed headers, missing secrets, bad signatures, or stale timestamps.
- **Never re-serialize JSON before verify.** Use the exact request body bytes.
- **Secret hygiene.** Always set a secret (blank secret means unsigned deliveries). Rotate by updating the endpoint secret in admin; keep verification tolerant only during a controlled rotation window.

See [README-webhooks.md](../docs/README-webhooks.md) for the envelope and event catalog.

---

## Recovery hints (`recovery` on subscription JSON)

| `recommended_action` | Meaning |
|----------------------|---------|
| `none` | No action required |
| `wallet_topup` | Fund wallet; Celery will retry billing |
| `pay_dunning_invoice` | Pay `recovery.dunning_invoice_uuid` via Checkout B |

Fixture: [fixtures/subscribe-response-inactive-dunning.json](fixtures/subscribe-response-inactive-dunning.json)

---

## Sandbox / livemode

Webhook envelopes include `livemode: true|false` (`false` only when the API runs in debug mode). Treat test webhooks as non-settlement events in your ledger.

---

## Reconciliation (missed webhook / redirect return)

- **Redirect is not confirmation.** After `status:"redirect"`, open `redirect_url`, then reconcile by webhook + poll (do not trust the return URL alone).
- **Wallet top-up:** `waiting/redirect` → wait for `wallet.deposit_succeeded` (or payment event) and poll `GET /subscriptions/api/subscriptions/balance/` / `.../transactions/` until credited.
- **Invoice pay (Checkout B):** capture `waiting/redirect` → wait for `payment.succeeded`/`invoice.payment_succeeded` and poll `GET /invoices/api/public/{uuid}/` until `status`/`balance` is settled.
- **Subscription activation:** underfunded subscribe returns `402` with `recovery` — do not re-subscribe blindly; top up (Path A) or pay the dunning invoice (Path B), then wait for `subscription.updated`/poll `GET /subscriptions/api/subscriptions/`.
- **Idempotent retries:** reuse the same `Idempotency-Key` for the same logical write when retrying after timeouts/network errors.

## Pitfalls

- **Prorated `change-plan`:** `immediate` credits unused time and charges the full new plan (restart billing window); `next_cycle` schedules `pending_plan_cost` until renewal. Insufficient wallet → HTTP 402. `change-plan` does not honor `Idempotency-Key`.
- **Same `X-Partner-Id`** on subscribe, balance, deposit, feature bill, and transactions.
- **Money types vary by field** (numbers vs decimal strings) — follow [REFERENCE.md §6](REFERENCE.md#6-operational-contract-gotchas-to-handle-up-front) and coerce safely.
- **Never** put `FIKASHOP_ADMIN_ACCESS_TOKEN` in `EXPO_PUBLIC_*` or client bundles.
