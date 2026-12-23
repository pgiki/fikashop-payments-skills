# Integrating with fikashop — reference

One-page contract for integrating fikashop payments, subscriptions, and webhooks into your app.

**Model:** your client starts checkout; your server receives webhooks for final payment status (especially after redirect payments).

```mermaid
flowchart LR
  Client[Your Client] -->|Bearer + X-Partner-Id| API[fikashop API]
  Client -->|profile| Server[Your Server]
  API -->|POST webhook| Server
```

Fixtures: [fixtures/](fixtures/) — see [fixtures/README.md](fixtures/README.md) for the full index.

---

## 1. Auth and partner context

### Server vs client tokens

| Context                     | Token                                                                         | Use                                            |
| --------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------- |
| **Client** (React, RN, web) | End-user OIDC `access_token` from `https://oidc.fikachu.com`                  | Subscribe, wallet, invoice pay, feature bill   |
| **Server** (backend jobs)   | `FIKASHOP_ADMIN_ACCESS_TOKEN` (a staff user's token from fikashop dashboard **Settings → API keys**) | Register webhook endpoints, admin partner/catalog APIs |

Subscription routes remain **user-scoped** (`IsAuthenticated`). The admin token is the business admin identity — not arbitrary customer impersonation.

**Security:** never embed `FIKASHOP_ADMIN_ACCESS_TOKEN` in `EXPO_PUBLIC_*` or mobile storage. Example: [docs/examples/server-webhook-setup.ts](../docs/examples/server-webhook-setup.ts).

Client checkout examples ([subscribe-and-topup.ts](../docs/examples/subscribe-and-topup.ts), [checkout-invoice.ts](../docs/examples/checkout-invoice.ts)) are **user-token only**.

### OIDC

The fikashop API authenticates via the **FikaChu IdP** at **`https://oidc.fikachu.com`**. It validates `Authorization: Bearer` tokens (OAuth2 introspection).

If your app already signs users in through `oidc.fikachu.com`, reuse the **same access token** — no separate login needed.

| Item      | Value                                                           |
| --------- | --------------------------------------------------------------- |
| Issuer    | `https://oidc.fikachu.com`                                      |
| Discovery | `GET https://oidc.fikachu.com/.well-known/openid-configuration` |
| Token     | `POST https://oidc.fikachu.com/token/`                          |

### Request headers

| Header          | Value                                         |
| --------------- | --------------------------------------------- |
| `Authorization` | `Bearer {access_token}` from oidc.fikachu.com |
| `X-Partner-Id`  | Partner `code` or numeric `id` (see below)    |
| `Content-Type`  | `application/json`                            |

Default API base: `FIKASHOP_API_URL` / `EXPO_PUBLIC_FIKASHOP_API_URL` → `https://api.fikashop.app`

### Resolve `X-Partner-Id`

**Option A — List businesses for the signed-in staff user**

```http
GET /shop/api/admin/partners/
Authorization: Bearer {access_token}
```

This admin route requires a staff token with the relevant model permissions. Returns paginated businesses the user may administer (`results[]`, plus `page`/`is_paginated`/`total_pages`). Use each row's **`code`** (preferred) or **`id`** as `X-Partner-Id`. Let the user pick a business, then:

```ts
client.configurePartner("https://api.fikashop.app", selectedPartner.code);
```

Fixture: [fixtures/partners-list.json](fixtures/partners-list.json)

**Option B — Supplied integration values**

If the organisation providing your integration gives you the API base URL and partner identifier directly, use those values:

```ts
client.configurePartner(profile.billing_partner_base_url, xPartnerId);
```

`xPartnerId` is the supplied partner `code` or `id`, sent as the **`X-Partner-Id`** header.

**Partner context is optional on most routes.** Without it, wallet calls fall back to the user's global wallet and the catalog returns platform plans only. It is **required** only for `GET …/user-balance/` and `wallet-debit/` (`400` when absent, `404` when the ref matches nothing). Public invoice routes (`/invoices/api/public/…`) need neither auth nor partner headers — the partner is derived from the invoice. Send the same partner on subscribe, balance, deposit, feature bill, and transactions so billing stays in one wallet.

---

## 2. Payment methods

Methods are **server-driven** — never hardcode lists.

| Use case    | GET endpoint                                | Notes                                              |
| ----------- | ------------------------------------------- | -------------------------------------------------- |
| Top-up      | `/subscriptions/api/subscriptions/balance/` | Use `payment_methods`; exclude `code === 'wallet'` |
| Pay invoice | `/invoices/api/public/{uuid}/`              | Respect `public_pay_blocked`                       |

Each method: `code`, `name`, `method_type`, optional `description`, optional `image_url`, optional `input_fields[]`, `countries[]` (ISO 3166-1 alpha-2 codes; empty means available worldwide), and `supported_currencies` on real provider methods. The synthetic **`wallet`** method is the exception: it is appended by the balance endpoint with `meta.balance`, `meta.wallet_id`, empty `input_fields`, and **no** `countries`/`supported_currencies`. Exclude `code === 'wallet'` for deposit method pickers.

**Country filtering:** pass `?country={ISO_CODE}` (e.g. `?country=TZ`) on method-listing endpoints to only receive methods available in the payer's country. Supported on: `GET …/balance/`, `GET …/payment-methods/`, `GET …/public/{uuid}/`, `GET …/public/{uuid}/payment-methods/`, `GET /shop/api/checkout/payment-methods/available/`. Send the shipping/billing address country; omit the param to receive all methods.

Synthetic **`wallet`** method (when balance > 0): not a DB row — appended by the balance endpoint with `meta.balance`, `meta.wallet_id`, empty `input_fields`. Exclude `code === 'wallet'` for deposit method pickers.

**Money wire types:** balance, plan-cost, transaction, and public-invoice amounts are JSON **numbers** (`exchange_rate` is a string); subscription-object nested `cost`, feature-bill `amount_charged`, public-pay `amount`, and webhook amounts are **strings**. Coerce with `Number(...)` before formatting where a string is documented.

Fixture: [fixtures/balance-with-methods.json](fixtures/balance-with-methods.json)

**Multi-currency balances:** `balance` is always the default currency (`settings.DEFAULT_CURRENCY`, e.g. `TZS`), the accompanying `currency` names it, and `balances[]` lists every currency the wallet holds — default currency first, then alphabetical. A wallet is one ledger account per `(user, partner)`, so the same user can hold different currencies and different totals per partner. Amounts are signed, so a wallet balance may be negative.

Per-user lookup (partner context required): `GET /subscriptions/api/subscriptions/user-balance/` with **at least one** of `?user_id=`, `?phone=` or `?email=` → [fixtures/user-balance.json](fixtures/user-balance.json). Several identifiers are accepted when they resolve to the same user; identifiers that match nobody are ignored, and identifiers resolving to different users are a `400`. `phone` takes E.164 or local form (region `TZ`); `email` is case-insensitive and must resolve to a single user, since `User.email` is not unique. A missing partner is `400`, an unknown partner ref `404`, none/mismatched identifiers `400` (`detail` carries the reason), and an unauthorised subject `403`. Callers may read their own balance, `is_staff`/`is_superuser` may read anyone's, and partner staff may read users linked to that partner.

### input_fields

`input_fields[]` is server-driven. Render it for the **selected** method only, reset values when the method changes, and submit values keyed by `code`.

**Field object (wire shape):**

| Property | Type | Required in response | Notes |
| --- | --- | --- | --- |
| `code` | string | yes | Stable form key **and** submit key. (Legacy payloads may use `name`; SDK normalizes via `getInputFieldsForMethod`.) |
| `label` | string | yes | Human label to display. |
| `type` | string enum | yes | See type table below. |
| `is_required` | boolean | no (treat missing as `false`) | When `true`, the user must supply a value before submit. |
| `help_text` | string \| null | no | Optional hint/placeholder copy. |
| `default_value` | any \| null | no | Pre-fill value. Type matches the field type (e.g. boolean default for `boolean`). `secret` fields never expose a default. |
| `schema` | object \| null | no | Free-form validation hints (see below). |

**Field `type` (authoritative enum):** `string`, `phone_number`, `integer`, `float`, `decimal`, `date`, `time`, `datetime`, `boolean`, `secret`, `schema`.

| `type` | Render as | Submit value as | Notes |
| --- | --- | --- | --- |
| `string`, `phone_number` | text input (use tel/phone affordance for `phone_number`) | JSON string | Most common (e.g. mobile-money number). |
| `integer` | numeric input (`step=1`) | JSON number (or numeric string) | Prefer a number. |
| `float`, `decimal` | numeric input | JSON number (or numeric string for `decimal` precision) | Prefer a number; use a string when you must preserve exact decimal formatting. |
| `date` | date picker | JSON string (`YYYY-MM-DD`) | ISO date. |
| `time` | time picker | JSON string (`HH:MM` / `HH:MM:SS`) | ISO time. |
| `datetime` | datetime picker | JSON string (ISO 8601 datetime) | |
| `boolean` | checkbox/toggle | JSON boolean (`true`/`false`) | The TS SDK also accepts `checkbox` as a type alias when normalizing. |
| `secret` | password input | JSON string | Sensitive value; never pre-filled. |
| `schema` | provider-defined structured input | JSON value matching the field | Rare; inspect `schema`/`default_value` and treat as an advanced case. |

> The TS SDK helpers (`defaultFieldValues` / `validateFieldValues` / `PaymentFormValues`) model values as `string | boolean` (booleans for `boolean`/`checkbox`, strings otherwise) and validate `pattern` on the string value. This matches real-world method fields (e.g. phone numbers); for numeric/date types, the raw API accepts JSON numbers/strings as shown above.

**`schema` validation hints (`object | null`):** free-form JSON defined per field. Known key handled by the SDK:
- `pattern` (string): ECMAScript regular-expression string; validate the string value against it (e.g. `^\\+255[0-9]{9}$`).

Other keys may appear depending on field configuration (for example min/max or length constraints) and should be treated as informational unless your integration knows the producer. Do not assume a closed schema.

**Submission rules:**
- Build the form from the selected method's `input_fields` only; clear values on method change.
- Send `{ [field.code]: value }` as `input_fields`. Omit/empty object is fine when there are no input fields.
- Wallet deposit: `POST /subscriptions/api/subscriptions/wallet-deposit/` with top-level `input_fields` (see [wallet-deposit-request-tigo.json](fixtures/wallet-deposit-request-tigo.json)).
- Invoice capture (Checkout B): `POST /payments/process/{payment_reference}/` with body `{ "action": "capture", "input_fields": { ... } }` — **not** on `/pay/` (see [capture-request.json](fixtures/capture-request.json), [capture-request-payintz.json](fixtures/capture-request-payintz.json)).

Example (method declares a phone field + a required terms checkbox):

```json
"input_fields": [
  { "code": "billing_phone", "label": "M-Pesa phone number", "type": "phone_number", "is_required": true, "help_text": "e.g. +255712345678", "default_value": null, "schema": { "pattern": "^\\+255[0-9]{9}$" } },
  { "code": "accept_terms", "label": "I accept the terms", "type": "boolean", "is_required": true, "help_text": null, "default_value": false, "schema": null }
]
```

Submit as:

```json
{ "action": "capture", "input_fields": { "billing_phone": "+255712345678", "accept_terms": true } }
```

TS helpers: `getInputFieldsForMethod`, `defaultFieldValues`, `validateFieldValues`, `buildDepositPayload`, `buildCapturePayload`.

---

## 3. Subscriptions (partner-scoped wallet billing)

**Full detail:** [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md) — every endpoint, feature API, recovery playbook, error matrix, and fixture links. Use that doc for subscription integration; this section is a summary only.

Subscriptions bill from the user's **partner-scoped wallet**. Base path: **`/subscriptions/api/subscriptions/`**

**Billing vs subscribed partner:** `X-Partner-Id` / `?partner=` selects the wallet (stored as `meta.partner_id`). Optional subscribe body `subscribed_partner` and feature query `?subscribed_partner=` select the subscription row for entitlements (`subscribed_partner_id` / `subscribed_partner_code` on responses).

- **Catalog:** `GET …/plans/` → subscribe with `costs[].slug` (not plan slug). Optional `?tags=` (AND), `?point=lng,lat` (geofence; null `service_area` excluded), `?includes=subscribed_plan_cost_id` (active PlanCost UUID or null). Detail: `GET …/plans/{plan_id}/`. Usage: `GET …/usage-by-plan/{plan_id}/`, `GET …/usage-by-id/{subscription_id}/`.
- **Subscribe:** `POST …/` → `201` + `active: true` if funded; `200` when an active subscription already exists for the slug; **`402`** + `active: false` + `unpaid_invoices[]` when underfunded; optional body `subscribed_partner`
- **Features:** `GET …/features/{code}/access/` then `POST …/features/{code}/bill/` after each gated action; optional `?subscription_id=`, `?subscribed_partner=`, `?point=`
- **Manage:** `change-plan/`, `cancel/`, `transactions/`
- **Recovery:** wallet top-up (Path A) or pay dunning invoice uuid via Checkout B (Path B) — see [SUBSCRIPTIONS.md § Recovery](SUBSCRIPTIONS.md#recovery-playbook-underfunded-subscribe--failed-renewal)

Key fixtures: [subscriptions-list.json](fixtures/subscriptions-list.json), [subscription-plans.json](fixtures/subscription-plans.json), [subscribe-response.json](fixtures/subscribe-response.json), [subscribe-response-inactive-dunning.json](fixtures/subscribe-response-inactive-dunning.json), [feature-access-allowed.json](fixtures/feature-access-allowed.json), [feature-bill-response.json](fixtures/feature-bill-response.json)

---

## 4. Checkout flows

### A — Wallet top-up (one POST)

1. `GET /subscriptions/api/subscriptions/balance/` → balance + methods
2. User picks method, fills `input_fields`
3. `POST /subscriptions/api/subscriptions/wallet-deposit/`

```json
{
  "total": "10000.00",
  "variant": "mpesa",
  "currency": "TZS",
  "description": "Wallet top up",
  "input_fields": { "billing_phone": "+255712345678" }
}
```

4. If `status` is `redirect` → open `redirect_url` (fixture: [fixtures/wallet-deposit-redirect.json](fixtures/wallet-deposit-redirect.json))

### B — Shared invoice (two steps)

1. `GET /invoices/api/public/{uuid}/`
2. User picks method (`wallet` → redirect to top-up with invoice balance)
3. `POST /invoices/api/public/{uuid}/pay/` → `{ "payment_method_code": "mpesa" }`
4. Response: `payment_reference`, `process_url`, `payment_method_code`, `invoice_uuid`, `amount` (string), `currency` (fixture: [fixtures/public-pay-init.json](fixtures/public-pay-init.json)). Blocked invoices reject here with `400 { "detail": …, "code": "public_pay_not_allowed" }`
5. Render selected method's `input_fields` — **submit on capture, not on `/pay/`**
6. `POST /payments/process/{payment_reference}/` (no `/shop/api` prefix)

```json
{ "action": "capture", "input_fields": { "billing_phone": "+255..." } }
```

7. `GET /invoices/api/public/{uuid}/` to refresh
8. Same redirect handling as top-up

**Currency** for display comes from the host profile, not the balance endpoint.

**Example:** [docs/examples/checkout-invoice.ts](../docs/examples/checkout-invoice.ts)

**Hosted invoice page (optional).** Instead of rendering the invoice yourself, send the payer to FikaShop's hosted pay page:

```
https://fikashop.app/invoices/{uuid}
```

The page is partner-branded from the public invoice's optional `partner` block (`name`, `logo`, `theme_seed`) and handles method selection, capture, pending/STK states, the paid receipt, and the failure/cancel states. Add return URLs to bring the payer back:

| Query param | Used when |
| --- | --- |
| `success_url` (or `return_url`) | The invoice is paid |
| `failure_url` | The payment fails |
| `cancel_url` | The payer cancels; also the failure fallback |

Return URLs must be HTTPS (same-origin relative paths also work) and are validated before any redirect. Templates may use `{INVOICE_UUID}`, `{INVOICE_NUMBER}`, `{PAYMENT_REFERENCE}` and `{STATUS}`; without a placeholder the outcome is appended as `invoice_uuid`, `status`, `invoice_number` and `payment_reference`. The page names the destination host before the payer leaves.

```
https://fikashop.app/invoices/a1b2c3d4-...?success_url=https%3A%2F%2Fapp.example%2Fbilling%2Fdone%3Finvoice%3D{INVOICE_UUID}&failure_url=https%3A%2F%2Fapp.example%2Fbilling%2Ffailed
```

### Response shapes

| Step                            | Key fields                                                                                     | Fixture                                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Balance + methods               | `wallet_id`, `balance`, `currency`, `balances[]`, `payment_methods[]`, synthetic `wallet.meta` | [balance-with-methods.json](fixtures/balance-with-methods.json)                                                                                                   |
| Top-up confirmed                | Raw payment `status: confirmed` (sync fallback path; capture-style providers may instead return `waiting`/`redirect`) | [wallet-deposit-confirmed.json](fixtures/wallet-deposit-confirmed.json)                                                                                           |
| Top-up redirect                 | `status: redirect`, `redirect_url`, `meta.intent`                                              | [wallet-deposit-redirect.json](fixtures/wallet-deposit-redirect.json)                                                                                             |
| Invoice detail                  | items, totals, `external_invoice_reference`, optional `partner` branding (`name`/`logo`/`theme_seed`; `null` when no partner) | [public-invoice-with-methods.json](fixtures/public-invoice-with-methods.json)                                                                                     |
| Invoice blocked                 | `public_pay_blocked: true`, empty methods                                                      | [public-invoice-blocked.json](fixtures/public-invoice-blocked.json)                                                                                               |
| Pay init (201)                  | `payment_reference`, `process_url`, `amount`, `currency`                                       | [public-pay-init.json](fixtures/public-pay-init.json)                                                                                                             |
| Capture waiting                 | `status: waiting`, provider STK initiated                                                      | [capture-success.json](fixtures/capture-success.json)                                                                                                             |
| Capture redirect                | `status: redirect`, `redirect_url`                                                             | [capture-redirect.json](fixtures/capture-redirect.json)                                                                                                           |
| Capture error                   | `status: error`, `detail`                                                                      | [capture-error.json](fixtures/capture-error.json)                                                                                                                 |
| Webhook payment succeeded / failed | Unified envelope `data.object` (`payment_reference`, `status`, amounts as strings) | [webhook-payment-succeeded.json](fixtures/webhook-payment-succeeded.json), [webhook-payment-failed.json](fixtures/webhook-payment-failed.json) |

### Standardized response envelope

Payment capture and wallet deposit go through the same provider-response helper, but bodies are not perfectly uniform across providers:

```json
{
  "status": "<semantic>",
  "detail": "<human-readable>",
  "meta": { ... }
}
```

| `status`     | Meaning                                              | Client action                  |
| ------------ | ---------------------------------------------------- | ------------------------------ |
| `"waiting"`  | Async accepted (STK push, provider callback pending) — the usual non-redirect capture outcome | Wait for webhook               |
| `"redirect"` | Must open `redirect_url` in browser                  | Open URL                       |
| `"error"`    | Validation or provider failure                       | Show `detail`                  |
| `"confirmed"` | Sync-confirmed raw payment status (wallet-deposit fallback path) | Done — poll invoice or balance |

Error bodies carry `detail` and usually `meta`; a `code` field may be present but can differ from the HTTP status and may be `null` (some providers omit `meta`/`detail`, and generic failures return `500` with neither `code` nor `meta`). Wallet-deposit validation errors are plain field errors or `{"detail": …}` with no envelope — surface `detail`/field messages either way. Webhook acknowledgement responses (from your receiver) use `{ "received": true }` semantics — see §7.

**Do not confuse** `status` (semantic API outcome) with raw django-payments status in webhook `data.object.status` (`confirmed`, `error`, etc.). Map webhook statuses via [status-map.json](status-map.json).

### Response statuses

- **Redirect:** `status === 'redirect'` + `redirect_url`
- **Success:** webhook `paid`, `confirmed`, `settled`, `completed`, `succeeded` (capture itself does not return a sync `success` status)
- **Pending:** `status === 'waiting'` (async) or webhook `pending`, `processing`, `preauth`

Canonical status lists: [status-map.json](status-map.json)

---

## 5. Endpoints (quick table)

| Method | Path                                                              | Purpose                                                                                                                                    |
| ------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/shop/api/admin/partners/`                                       | Businesses linked to user → `X-Partner-Id`                                                                                                 |
| GET    | `/subscriptions/api/subscriptions/`                               | List subscriptions + wallet balance (`?page=`/`?size=`, `?tags=`, `?point=`) — [subscriptions-list.json](fixtures/subscriptions-list.json) |
| GET    | `/subscriptions/api/subscriptions/{id}/`                          | Single subscription (same shape as a list row)                                                                                              |
| GET    | `/subscriptions/api/subscriptions/plans/`                         | Plan catalog — `?tags=`, `?point=`, `?includes=subscribed_plan_cost_id` — [subscription-plans.json](fixtures/subscription-plans.json)      |
| GET    | `/subscriptions/api/subscriptions/plans/{plan_id}/`               | Plan detail — [subscription-plan-detail.json](fixtures/subscription-plan-detail.json)                                                      |
| GET    | `/subscriptions/api/subscriptions/usage-by-plan/{plan_id}/`       | Usage for plan — [usage-by-plan-response.json](fixtures/usage-by-plan-response.json)                                                       |
| GET    | `/subscriptions/api/subscriptions/usage-by-id/{subscription_id}/` | Usage by subscription id                                                                                                                   |
| GET    | `/subscriptions/api/subscriptions/features/{code}/access/`        | Feature access — [feature-access-allowed.json](fixtures/feature-access-allowed.json)                                                       |
| POST   | `/subscriptions/api/subscriptions/features/{code}/bill/`          | Bill usage — [feature-bill-response.json](fixtures/feature-bill-response.json)                                                             |
| GET    | `/subscriptions/api/subscriptions/plan-options/`                  | Alternate costs — [plan-options-all.json](fixtures/plan-options-all.json)                                                                  |
| POST   | `/subscriptions/api/subscriptions/`                               | Subscribe — [subscribe-response.json](fixtures/subscribe-response.json)                                                                    |
| POST   | `/subscriptions/api/subscriptions/change-plan/`                   | Change plan — [change-plan-response.json](fixtures/change-plan-response.json)                                                              |
| POST   | `/subscriptions/api/subscriptions/cancel/`                        | Cancel (`at_period_end` keeps access; `immediate` revokes) — [cancel-response.json](fixtures/cancel-response.json) |
| POST   | `/subscriptions/api/subscriptions/reactivate/`                    | Undo scheduled cancel — [reactivate-response.json](fixtures/reactivate-response.json) |
| GET    | `/subscriptions/api/subscriptions/transactions/`                  | History — [subscription-transactions-page1.json](fixtures/subscription-transactions-page1.json)                                            |
| GET    | `/subscriptions/api/subscriptions/balance/`                       | Balance + methods — [balance-with-methods.json](fixtures/balance-with-methods.json)                                                        |
| GET    | `/subscriptions/api/subscriptions/user-balance/`                  | Balance by `?user_id=` / `?phone=` / `?email=` (partner required) — [user-balance.json](fixtures/user-balance.json)                        |
| POST   | `/subscriptions/api/subscriptions/wallet-deposit/`                | Top-up — [wallet-deposit-request.json](fixtures/wallet-deposit-request.json)                                                               |
| GET | `/invoices/api/public/{uuid}/` | Invoice + pay methods |
| POST | `/invoices/api/public/{uuid}/pay/` | Start pay → `payment_reference` |
| POST | `/payments/process/{ref}/` | Submit details (`action: capture`) — **root path, not under `/shop/api/`** |
| POST | `/shop/api/admin/webhooks/endpoints/` | Register outbound webhook endpoint (preferred) |
| GET | `/shop/api/admin/webhooks/events/` | Delivery log |
| POST | `/shop/api/admin/webhooks/events/{event_id}/replay/` | Replay event |
| GET | `/shop/api/admin/subscription-plans/` | List subscription plans (staff) — [ADMIN-SUBSCRIPTIONS.md](ADMIN-SUBSCRIPTIONS.md) |
| POST | `/shop/api/admin/subscription-plans/` | Create plan + nested costs/features |
| PATCH | `/shop/api/admin/subscription-plans/{id}/` | Update plan; upsert nested arrays |
| DELETE | `/shop/api/admin/subscription-plans/{id}/` | Delete plan (409 if subscribers) |
| PATCH | `/shop/api/admin/plan-costs/{id}/` | Update plan cost |
| DELETE | `/shop/api/admin/plan-costs/{id}/` | Delete plan cost (409 if in use) |
| PATCH | `/shop/api/admin/plan-features/{id}/` | Update plan feature link |
| DELETE | `/shop/api/admin/plan-features/{id}/` | Delete plan feature (409 if usage) |

**Idempotency:** send header `Idempotency-Key` (or `X-Idempotency-Key`) on `POST …/subscriptions/`, `POST …/wallet-deposit/`, and `POST …/features/{code}/bill/`. Only **2xx** responses are cached (24h) and replayed for the same key+user+partner+route; failures release the key so a retry re-executes, and a concurrent same-key request receives `425`. `change-plan/` does **not** honour the header despite it appearing in the live schema. SDK: `subscribeToPlan`, `walletDeposit`, and `billFeatureUsage` accept `idempotencyKey`.

### Optional / alternate endpoints

| Method | Path                                                | Notes                                  |
| ------ | --------------------------------------------------- | -------------------------------------- |
| GET    | `/invoices/api/public/{uuid}/payment-methods/`      | Methods only (mobile apps)             |
| GET    | `/subscriptions/api/subscriptions/payment-methods/` | Deposit methods with `?exclude_codes=` |
| GET    | `/shop/api/checkout/payment-methods/available/`     | Storefront checkout methods            |

---

## 6. Operational contract (gotchas to handle up front)

### Capture / async reconciliation

| Flow | Start | Immediate result | Final source of truth |
| --- | --- | --- | --- |
| Wallet top-up (Checkout A) | `POST /subscriptions/api/subscriptions/wallet-deposit/` | `confirmed` (sync fallback) **or** `waiting` **or** `redirect` + `redirect_url` | Webhook (`wallet.deposit_succeeded` / payment events) then confirm by polling `GET …/balance/` or `GET …/transactions/` |
| Invoice pay (Checkout B) | `POST /invoices/api/public/{uuid}/pay/` → `POST {process_url}` with `action=capture` | capture returns `waiting` **or** `redirect` **or** `error` (no sync success status) | Webhook (`payment.succeeded` / `invoice.payment_succeeded`) then confirm by polling `GET /invoices/api/public/{uuid}/` |
| Subscription activation after underfunded subscribe (`402`) | `POST /subscriptions/api/subscriptions/` | `active:false` + `unpaid_invoices[]`/`recovery` | Webhook (`subscription.updated`/`invoice.payment_succeeded`/`wallet.deposit_succeeded`) or poll `GET /subscriptions/api/subscriptions/` |

**Rules:** treat webhooks as signals and polling as reconciliation; never assume redirect return means paid. When a capture/deposit returns `waiting`, show a pending state and reconcile by polling the resource above (backoff, e.g. 2s→5s→10s, until terminal). Use `Idempotency-Key` on writes so retries are safe.

### Error handling (defensive parsing required)

Error bodies are **not fully uniform** across endpoints/providers. Handle these shapes:

Target canonical envelope (server rollout; SDK already normalizes this shape): `{"error":{"code":"...","type":"...","detail":"...","field_errors":{...},"meta":{...},"request_id":"..."}}`. Until all endpoints emit it, handle the legacy shapes below too.

| Shape | When you may see it | Client action |
| --- | --- | --- |
| `{ "status": "error", "detail": "...", "meta": {...}, "code"?: ... }` | Capture/provider failures (some providers omit `meta`/`detail`; `code` may be null or differ from HTTP status) | Show `detail`; log `meta`/`code` |
| `{ "detail": "..." }` | Common DRF/auth/not-found/validation errors | Show `detail` |
| `{ "<field>": ["..."] }` or field-error map | Serializer validation (e.g. wallet deposit) | Map field errors to form |
| Raw provider redirect/waiting payloads | Capture/deposit success-path responses | Branch on `status`/`redirect_url` |
| HTTP 402 + subscription body | Underfunded subscribe / insufficient funds (also `change-plan` immediate) | Read `recovery` / `unpaid_invoices` / `detail` |
| HTTP 425 | Concurrent same `Idempotency-Key` in flight | Retry after short delay with same key |
| HTTP 409 | Admin delete blocked (plan/cost/feature in use) | Show conflict; do not retry blindly |
| HTTP 500 with minimal body | Generic provider/server failure | Show generic error; retry only idempotent reads/replayed idempotent writes |

Always branch on HTTP status first, then on body `status`/`code` when present.

### Money / type gotchas

| Field / context | Wire type | Notes |
| --- | --- | --- |
| `balance.balance`, `balances[].amount` | JSON number | Signed; may be negative. |
| plan `cost`, subscription nested `cost`, feature-bill `amount_charged`, public-pay `amount`, webhook amounts | JSON string | Decimal string; format with `Number(...)`/decimal lib as appropriate. |
| `wallet-deposit.total` request | number (OpenAPI) / decimal string accepted in examples | Send a decimal string (e.g. `"10000.00"`) for precision. |
| `capture` request `action` | string | Use `"capture"`. |
| `Idempotency-Key` | header string | UUID per user action; reuse only for the same logical action. |

Full field map: [MONEY.md](MONEY.md).

### Partner resolution & routing

| Topic | Contract |
| --- | --- |
| Partner selector | `X-Partner-Id` header (code or numeric id) or `?partner=` on supported routes; body `partner` on admin webhook endpoint create. |
| Default | Absent partner => global wallet / platform-only catalog (except endpoints that require partner: `user-balance/`, `wallet-debit/` => `400`). |
| Public invoice routes | No auth and no partner header; partner is derived from the invoice. |
| Capture URL | Use the returned `process_url` as-is (same API host, **not** under `/shop/api/`). |
| Currency selection | Send a method/currency supported by the selected method and context; mismatch/unsupported values return validation errors. |

### Idempotency (summary)

| Endpoint | `Idempotency-Key` | Behavior |
| --- | --- | --- |
| `POST /subscriptions/api/subscriptions/` | supported | 2xx cached 24h (same key+user+partner+route); failures release key; concurrent same key => `425`. |
| `POST /subscriptions/api/subscriptions/wallet-deposit/` | supported | Same as above. |
| `POST /subscriptions/api/subscriptions/features/{code}/bill/` | supported | Same as above; never reuse a key with a different `quantity`. |
| `POST /subscriptions/api/subscriptions/change-plan/` | not honored | Do not rely on header for dedupe; handle retries carefully. |

### Forward compatibility

- Treat unknown JSON fields, unknown `input_fields[].type` values, unknown webhook event types, and unknown enum/status values as additive; do not crash on them.
- Use `event.id` for webhook dedupe and `api_version` for routing/diagnostics.
- For money, follow the per-field type table above; do not assume all amounts are the same JSON type.

## 7. Webhooks (server)

Mobile clients **never** receive webhooks.

### Register an endpoint

Partner scope is **optional**: send `X-Partner-Id` (or `?partner=`, or body `"partner": <int>`) to scope the endpoint to one partner, or omit all three for a global endpoint receiving every partner's events. Registration uses the **server admin token**:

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

| Field               | Type                | Notes                                                       |
| ------------------- | ------------------- | ----------------------------------------------------------- |
| `url`               | string (required)   | Your HTTPS receiver endpoint                                |
| `secret`            | string (write-only) | Signs `Fikashop-Signature`; never returned in responses. **Always set one** — blank registers successfully but deliveries are unsigned |
| `enabled`           | boolean             | Default `true`                                              |
| `is_default`        | boolean             | Default `false`; only orders fan-out — every enabled, subscribed endpoint still receives matching events |
| `partner`           | int (optional body) | Partner scope alternative to the header/query               |
| `subscribed_events` | array of strings    | Empty `[]` = all event types; otherwise allowed types below |

Returns `201` with `{ id, uuid, url, enabled, is_default, subscribed_events, partner, description, created_at, updated_at }` (no `secret`).

List/update/delete: `GET/PATCH/DELETE /shop/api/admin/webhooks/endpoints/{id}/`. Delivery log and replay (returns `202` with per-attempt results): `GET /shop/api/admin/webhooks/events/`, `POST /shop/api/admin/webhooks/events/{event_id}/replay/`.

Examples: [server-webhook-setup.ts](../docs/examples/server-webhook-setup.ts) (TS) · [server-webhook-setup.py](../docs/examples/server-webhook-setup.py) (Python)

### Delivered envelope

Fikashop delivers Stripe-style envelopes:

```json
{
  "id": "evt_a1b2c3...",
  "type": "payment.succeeded",
  "api_version": "2026-06-12",
  "created": 1718195525,
  "livemode": true,
  "data": {
    "object": {
      "payment_reference": "9f86d081...",
      "external_invoice_reference": "ext-inv-rider-8842",
      "status": "confirmed",
      "amount": "15000.00",
      "currency": "TZS"
    }
  }
}
```

Fixture: [fixtures/webhook-event-envelope.json](fixtures/webhook-event-envelope.json)

**Verify:** header `Fikashop-Signature: t={unix},v1={hex}` over `{unix}.` + raw body. TS: `verifyUnifiedFikashopSignature`; Python: `verify_unified_fikashop_signature`.

**Event types (v1):**

| Type                                                        | When                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------- |
| `payment.created`                                           | Gateway payment session opened                       |
| `payment.processing`                                        | Payment waiting / in flight                          |
| `payment.succeeded`                                         | Gateway payment confirmed                            |
| `payment.failed` / `payment.cancelled`                      | Payment error or cancelled                           |
| `payment.refunded`                                          | Refund posted                                        |
| `checkout.session.created`                                  | Hosted checkout session created                      |
| `checkout.session.completed`                                | Hosted checkout completed; a delayed payment may still be pending |
| `checkout.session.async_payment_succeeded`                  | Delayed payment for a completed hosted checkout succeeded |
| `checkout.session.async_payment_failed`                     | Delayed payment for a completed hosted checkout failed |
| `checkout.session.expired`                                  | Hosted checkout session expired before completion    |
| `invoice.created` / `invoice.updated` / `invoice.cancelled` / `invoice.deleted` | Invoice lifecycle                                    |
| `invoice.payment_succeeded`                                 | Invoice paid or partially paid                       |
| `invoice.settlement_posted` / `invoice.settlement_failed`   | Ledger settlement                                    |
| `invoice.fiscal.submitted` / `invoice.fiscal.accepted` / `invoice.fiscal.rejected` | Fiscal (tax authority) submission state |
| `wallet.deposit_succeeded`                                  | Wallet top-up credited                               |
| `wallet.transfer_succeeded`                                 | Peer-to-peer wallet transfer credited                |
| `subscription.created`                                      | User subscribed via API                              |
| `subscription.updated`                                      | Activation, renewal, dunning recovery, billing state, scheduled cancel / reactivate |
| `subscription.cancelled`                                    | Final cancel at period end (or immediate) |
| `subscription.past_due`                                     | Dunning invoice or failed renewal                    |

**Hosted checkout session events (`checkout.session.*`):** `data.object` is a Stripe-style `checkout.session` snapshot with `id`, `status`, `payment_status`, `expires_at` (epoch), `amount_total`, `currency`, `client_reference_id`, `metadata`, `basket_id`, `order_id`, `order_number`, `partner_id`, and safe `customer_details` when available. Async outcome events may also carry `payment_reference` (`async_payment_succeeded`) or `failure_message` (`async_payment_failed`). Signed browser capabilities, partner API secrets, payment inputs, and success/cancel/failure URLs are never included. Fixture: [fixtures/webhook-checkout-session-completed.json](fixtures/webhook-checkout-session-completed.json).

Correlate invoice pay via `data.object.external_invoice_reference` or `invoice_uuid`. Wallet top-ups use `intent: wallet-deposit`. Subscriptions expose `client_reference` and `recovery` hints on API responses.

**Handler libraries:** TS — `processUnifiedWebhook`, `createWebhookRouter`; Python — `process_unified_webhook`, `create_webhook_router`. Examples: [express_webhook.ts](../docs/examples/express_webhook.ts), [fastapi_webhook.py](../docs/examples/fastapi_webhook.py), [django_reference.md](../docs/examples/django_reference.md).

### Inbound provider callbacks

Provider callbacks (e.g. M-Pesa, ClickPesa) hit `/payments/webhook/{variant}/` on fikashop's server. You do not implement these — subscribe to unified outbound events instead.

### Handler steps

1. Verify `Fikashop-Signature` over `{timestamp}.{raw_body}` → `403` if invalid (skip only when the endpoint was registered with a blank secret — deliveries are then unsigned)
2. Parse JSON; use envelope `id` as `event_id`
3. Duplicate `event_id` → `200 { "received": true, "duplicate": true }`
4. Route by `type` → `200 { "received": true }`

**Libraries:** TS — `processUnifiedWebhook` (accepts a `router`), `createWebhookRouter`, `verifyUnifiedFikashopSignature`. Python — `process_unified_webhook` (takes a **handler**, no `router` argument — wrap `create_webhook_router` in your handler), `verify_unified_fikashop_signature`. Examples: [express_webhook.ts](../docs/examples/express_webhook.ts), [fastapi_webhook.py](../docs/examples/fastapi_webhook.py), [django_reference.md](../docs/examples/django_reference.md).

### Local test

Use the signed envelope fixture ([webhook-signed-request.txt](fixtures/webhook-signed-request.txt)) and `verify_unified_fikashop_signature` / `verifyUnifiedFikashopSignature` against its `Fikashop-Signature` header.

---

## 7. Pitfalls

- Submit `input_fields` keyed by `code`, not `label`
- Re-serializing JSON before HMAC breaks signatures
- Registering webhooks with a blank `secret` (deliveries are unsigned) or assuming `X-Partner-Id` is mandatory before calling wallet APIs (it is optional except on `user-balance/`/`wallet-debit/`; absent = global wallet)
- Relying only on client refresh after redirect — use webhooks for final state
- Prefixing `/payments/process/` with `/shop/api/` (wrong — `/payments/` is root-mounted)
- Subscribing before wallet has sufficient balance — top up first (Checkout A) or handle inactive subscription retry
- Confusing `status: "success"` (sync confirm) with `status: "waiting"` (async — wait for webhook) with raw webhook `confirmed` status
