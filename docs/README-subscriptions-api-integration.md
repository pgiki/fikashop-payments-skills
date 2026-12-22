<!-- synced from fikashop-api/docs/README-subscriptions-api-integration.md @ 1489c67236ffa2ee4398ab280dbd8f07805ca992 — run scripts/sync-guides.sh to refresh -->

# Subscriptions API Integration Guide (Third-Party)

This guide is for third-party developers integrating with the Fikashop **Subscriptions API** (`/subscriptions/api/`).

**Base URL:** `https://api.fikashop.app/subscriptions/api/subscriptions/` (or your deployment host).

Every endpoint below includes a **sample request** and **sample response** so you can integrate without guessing payload shapes.

## Short Answer

Subscriptions bill from the user's **partner-scoped wallet**. Users subscribe to a **plan cost** slug (e.g. `pro-monthly`) from the plan catalog. On subscribe, the wallet is charged immediately: sufficient funds → `active: true`; otherwise `active: false` and `unpaid_invoices[]` may list amounts to collect.

Plans and features in the **catalog** are read-only for typical integrators — use slugs from `GET …/plans/`. The subscribe API can create plans when `plan_cost_slug` is unknown (requires a `plan` block); that path is for platform bootstrap only, not normal third-party flows.

Metered capabilities use the generic **feature API**: check with `GET …/features/{code}/access/`, record usage with `POST …/features/{code}/bill/`.

---

## Integration Flow

```text
Authenticate (Bearer) + X-Partner-Id
  -> GET …/plans/          pick costs[].slug
  -> (optional) GET …/balance/
  -> POST …/                subscribe
  -> GET …/features/{code}/access/   gate UI / API
  -> POST …/features/{code}/bill/    record usage (+ wallet if overage/usage)
  -> (optional) POST …/change-plan/ or …/cancel/
```

---

## Authentication

| Header / query                         | Purpose                                               |
| -------------------------------------- | ----------------------------------------------------- |
| `Authorization: Bearer {access_token}` | Required — OIDC token from `https://oidc.fikachu.com` |
| `X-Partner-Id: {partner_code_or_id}`   | Scopes wallet and subscription billing                |
| `?partner=`                            | Alternative to `X-Partner-Id`                         |

Partner context is **required** for `POST …/wallet-debit/` and `GET …/user-balance/`, and **recommended** for subscribe, balance, deposit, and feature billing (wallet debits).

`GET …/balance/` falls back to the **global** wallet (`partner=None`) when no partner is supplied. `GET …/user-balance/` deliberately does not — a missing partner there is a `400` so a caller can never read the wrong scope by accident.

---

## Canonical URL

All subscription endpoints live under `**/subscriptions/api/subscriptions/`\*\* only.

---

## Partner scoping and wallets

Each user has a **separate wallet per partner**. Omitting partner context uses a **global** wallet (`partner_id: null` in subscription `meta`).

### Resolving partner (precedence)

1. Query `?partner={id_or_code}`
2. Header `X-Partner-Id: {id_or_code}`
3. Session `partner_id` (browser sessions only)

Numeric values match partner **primary key**; non-numeric values match partner **code** (e.g. `acme-mobility`).

### Obtaining partner id/code

Partner-scoped admin API: `GET /shop/api/admin/partners/` (Bearer + user linked to partner). See fixture [partners-list.json](../contracts/fixtures/partners-list.json).

### Subscription `meta` (billing provenance)

Persisted on subscribe and used for renewals when HTTP partner context is absent:

```json
{
  "partner_id": 42,
  "partner_code": "acme-mobility",
  "source": "api_subscribe",
  "plan_cost_slug": "pro-monthly",
  "created_at": "2026-06-14T10:00:00Z"
}
```

| Key                          | Meaning                                          |
| ---------------------------- | ------------------------------------------------ |
| `partner_id`                 | Billing partner PK; `null` = global wallet       |
| `partner_code`               | Denormalized partner code                        |
| `source`                     | e.g. `api_subscribe`, `order_checkout`           |
| `plan_cost_slug`             | Slug at creation time                            |
| `dunning_paid_invoice_uuids` | Invoice UUIDs already applied to restore billing |

Send the **same** `X-Partner-Id` on subscribe, balance, deposit, feature bill, and transactions for consistent wallet scoping.

### Subscribed partner vs billing partner

Two distinct partner fields apply on subscribe and feature access:

| Scope                  | Source                                                       | Stored / returned as                                                                         |
| ---------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| **Billing partner**    | `?partner=` / `X-Partner-Id`                                 | `meta.partner_id` / `meta.partner_code` — wallet debits and renewals                         |
| **Subscribed partner** | JSON body `subscribed_partner` (int PK or code) on subscribe | Top-level `subscribed_partner_id` / `subscribed_partner_code` — business the plan applies to |

Feature access and bill endpoints filter by **`?subscribed_partner=`** when the user has multiple active subscriptions for different shops. Billing partner context does **not** select which subscription row is evaluated.

---

## Authentication (detail)

All subscription endpoints require an **end-user** Bearer token (`IsAuthenticated` — the subscription owner).

| Topic             | Guidance                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Token source      | OIDC at `https://oidc.fikachu.com` (authorization code or your IdP integration)                                                                                                             |
| Refresh           | Use your OIDC client's refresh flow before `401`                                                                                                                                            |
| Server (backend)  | Partner admin Bearer from dashboard (**Settings → API keys**) → env `FIKASHOP_ADMIN_ACCESS_TOKEN` for admin/webhook setup APIs — **not** for impersonating end users on subscription routes |
| Client (React/RN) | End-user OIDC `access_token` only — **never** ship admin token in client bundles (`EXPO_PUBLIC_*`, mobile storage)                                                                          |
| User scope        | Subscription routes remain **user-scoped** (`IsAuthenticated`); the admin token identifies the business admin, not arbitrary customer delegation                                            |

---

## Endpoint Summary

| Method | Path                                                       | Purpose                                        |
| ------ | ---------------------------------------------------------- | ---------------------------------------------- |
| GET    | `/subscriptions/api/subscriptions/`                        | List subscriptions + wallet balances           |
| POST   | `/subscriptions/api/subscriptions/`                        | Subscribe (`plan_cost_slug`)                   |
| GET    | `/subscriptions/api/subscriptions/plans/`                  | Plan catalog (`costs[]`, `features[]`)         |
| GET    | `/subscriptions/api/subscriptions/features/{code}/access/` | Check feature access (`?subscription_id=`)     |
| POST   | `/subscriptions/api/subscriptions/features/{code}/bill/`   | Bill feature usage (`?subscription_id=`)       |
| GET    | `/subscriptions/api/subscriptions/plan-options/`           | Alternate costs (`?for_subscription=`)         |
| POST   | `/subscriptions/api/subscriptions/change-plan/`            | Change billing option                          |
| POST   | `/subscriptions/api/subscriptions/cancel/`                 | Cancel subscription (`at_period_end` keeps access; `immediate` revokes) |
| POST   | `/subscriptions/api/subscriptions/reactivate/`             | Undo a scheduled cancellation                  |
| GET    | `/subscriptions/api/subscriptions/balance/`                | Wallet balance + methods                       |
| GET    | `/subscriptions/api/subscriptions/user-balance/`           | Balance by `?user_id=` / `?phone=` / `?email=` |
| GET    | `/subscriptions/api/subscriptions/payment-methods/`        | Methods (`?exclude_codes=cash,wallet`)         |
| GET    | `/subscriptions/api/subscriptions/transactions/`           | Wallet history (`?page=`, `?size=`)            |
| POST   | `/subscriptions/api/subscriptions/wallet-deposit/`         | Top-up wallet                                  |
| POST   | `/subscriptions/api/subscriptions/wallet-debit/`           | Withdrawal hold (partner required)             |
| POST   | `/subscriptions/api/subscriptions/wallet-transfer/`        | P2P transfer (same clearing house)             |

OpenAPI: `/docs/` and `/docs/schema/` (tag: subscriptions).

---

## Key Concepts

| Concept        | Source                           | Use                                                                             |
| -------------- | -------------------------------- | ------------------------------------------------------------------------------- |
| Plan cost      | `plans[].costs[].slug`           | Value for `plan_cost_slug` on subscribe                                         |
| Subscription   | `GET …/`                         | Billing state, `feature_usage[]`                                                |
| Feature        | `features[]` / `feature_usage[]` | Quotas and entitlements                                                         |
| Feature code   | `feature_code` on plan features  | Path segment for access/bill                                                    |
| Unpaid invoice | `unpaid_invoices[]`              | Pending renewal charges — pay via public invoice API or top up wallet           |
| Billing retry  | `billing_retry_exhausted`        | When `true`, Celery auto-billing skips this subscription until payment succeeds |

Subscribe with `**plan_cost_slug`\*\* (from `costs[].slug`), not the plan slug.

`GET …/` returns **all** subscriptions for the user (active, inactive, and cancelled). Filter client-side on `active`, `cancelled`, and `unpaid_invoices`. A scheduled cancellation (`cancel_at_period_end: true`, `cancelled: false`) stays active with access until `effective_period_end` (`date_billing_end` or `date_billing_next`).

---

## API Reference

### 1. List subscriptions

**Request**

```http
GET /subscriptions/api/subscriptions/
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
```

**Response `200`**

```json
{
  "balance": "25000.0000",
  "currency": "TZS",
  "balances": [
    {
      "currency": "TZS",
      "amount": "25000.0000"
    }
  ],
  "subscriptions": [
    {
      "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      "active": true,
      "cancelled": false,
      "billing_retry_exhausted": false,
      "payment_failure_notify_count": 0,
      "date_billing_start": "2026-05-01T00:00:00Z",
      "date_billing_end": null,
      "date_billing_last": "2026-05-01T00:00:00Z",
      "date_billing_next": "2026-07-01T00:00:00Z",
      "meta": {
        "partner_id": 42,
        "partner_code": "acme-mobility",
        "source": "api_subscribe",
        "plan_cost_slug": "pro-monthly"
      },
      "subscription": {
        "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        "slug": "pro-monthly",
        "cost": "15000.0000",
        "currency": "TZS",
        "recurrence_period": 1,
        "recurrence_unit": "month",
        "plan": {
          "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
          "slug": "pro",
          "plan_name": "Pro",
          "plan_description": "Full access",
          "grace_period": 3
        }
      },
      "unpaid_invoices": [],
      "feature_usage": [
        {
          "feature_code": "sms_outbound",
          "feature_name": "SMS outbound",
          "feature_type": "quota",
          "pricing_model": "flat",
          "unit": "sms",
          "enabled": true,
          "quota": 100,
          "rate_limit": null,
          "overage_rate": "0.0500",
          "pricing_tiers": [],
          "used": 12,
          "remaining": 88
        }
      ],
      "links": {
        "invoices": "/invoices/api/invoices/",
        "wallet_transactions": "/subscriptions/api/subscriptions/transactions/",
        "wallet_balance": "/subscriptions/api/subscriptions/balance/"
      }
    }
  ]
}
```

---

### 2. Subscribe

**Request**

```http
POST /subscriptions/api/subscriptions/
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
Content-Type: application/json

{
  "plan_cost_slug": "pro-monthly"
}
```

**Response `201` — wallet funded (active)**

```json
{
  "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "active": true,
  "cancelled": false,
  "billing_retry_exhausted": false,
  "payment_failure_notify_count": 0,
  "date_billing_start": "2026-06-14T10:00:00Z",
  "date_billing_end": null,
  "date_billing_last": "2026-06-14T10:00:00Z",
  "date_billing_next": "2026-07-14T10:00:00Z",
  "meta": {},
  "subscription": {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "slug": "pro-monthly",
    "cost": "15000.0000",
    "currency": "TZS",
    "recurrence_period": 1,
    "recurrence_unit": "month",
    "plan": {
      "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
      "slug": "pro",
      "plan_name": "Pro",
      "plan_description": "Full access",
      "grace_period": 3
    }
  },
  "unpaid_invoices": [],
  "feature_usage": [],
  "links": {
    "invoices": "/invoices/api/invoices/",
    "wallet_transactions": "/subscriptions/api/subscriptions/transactions/",
    "wallet_balance": "/subscriptions/api/subscriptions/balance/"
  }
}
```

**Response `402` — underfunded wallet (inactive + dunning)** (body is the subscription plus `detail`)

```json
{
  "id": "c3d4e5f6-a7b8-9012-cdef-123456789012",
  "active": false,
  "cancelled": false,
  "billing_retry_exhausted": false,
  "payment_failure_notify_count": 1,
  "date_billing_start": "2026-06-14T10:00:00Z",
  "date_billing_end": null,
  "date_billing_last": null,
  "date_billing_next": "2026-07-14T10:00:00Z",
  "meta": {},
  "subscription": {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "slug": "pro-monthly",
    "cost": "15000.0000",
    "currency": "TZS",
    "recurrence_period": 1,
    "recurrence_unit": "month",
    "plan": {
      "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
      "slug": "pro",
      "plan_name": "Pro",
      "plan_description": "Full access",
      "grace_period": 3
    }
  },
  "unpaid_invoices": [
    {
      "uuid": "d4e5f6a7-b8c9-0123-def0-234567890123",
      "number": "INV-2026-0042",
      "currency": "TZS",
      "status": "pending",
      "date": "2026-06-14",
      "due_date": "2026-06-21",
      "payment_terms": "Pay here: https://pay.fikashop.app/invoices/d4e5f6a7-b8c9-0123-def0-234567890123",
      "total": "15000.0000",
      "balance": "15000.0000"
    }
  ],
  "feature_usage": [],
  "links": {
    "invoices": "/invoices/api/invoices/",
    "wallet_transactions": "/subscriptions/api/subscriptions/transactions/",
    "wallet_balance": "/subscriptions/api/subscriptions/balance/"
  }
}
```

**Error `400` — unknown slug (no `plan` block to create one)**

```json
{
  "plan": ["This field is required when plan_cost_slug is new."]
}
```

---

### 3. Plan catalog

**Request**

```http
GET /subscriptions/api/subscriptions/plans/
Authorization: Bearer {access_token}
```

Optional filter — plans with **all** listed tags (AND):

```http
GET /subscriptions/api/subscriptions/plans/?tags=enterprise
GET /subscriptions/api/subscriptions/plans/?tags=enterprise,featured
```

Tags are assigned in Django admin (`PlanTag` on `SubscriptionPlan`); integrators read and filter only.

**Response `200`**

```json
[
  {
    "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
    "slug": "pro",
    "plan_name": "Pro",
    "plan_description": "Full access",
    "grace_period": 3,
    "tags": ["featured", "pro"],
    "costs": [
      {
        "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        "slug": "pro-monthly",
        "recurrence_period": 1,
        "recurrence_unit": "month",
        "cost": "15000.0000",
        "currency": "TZS"
      },
      {
        "id": "e5f6a7b8-c9d0-1234-ef01-345678901234",
        "slug": "pro-yearly",
        "recurrence_period": 1,
        "recurrence_unit": "year",
        "cost": "150000.0000",
        "currency": "TZS"
      }
    ],
    "features": [
      {
        "feature_code": "sms_outbound",
        "feature_name": "SMS outbound",
        "feature_type": "quota",
        "pricing_model": "flat",
        "unit": "sms",
        "enabled": true,
        "quota": 100,
        "rate_limit": null,
        "overage_rate": "0.0500",
        "pricing_tiers": []
      },
      {
        "feature_code": "partner_site_ai_credits",
        "feature_name": "Partner site AI credits",
        "feature_type": "quota",
        "pricing_model": "tiered",
        "unit": "credit",
        "enabled": true,
        "quota": 100,
        "rate_limit": null,
        "overage_rate": "0.1000",
        "pricing_tiers": [
          {
            "start_quantity": 1,
            "end_quantity": 50,
            "unit_price": "0.0000"
          },
          {
            "start_quantity": 51,
            "end_quantity": null,
            "unit_price": "0.1000"
          }
        ]
      }
    ]
  }
]
```

---

### 4. Plan options (change-plan picker)

**Request — all costs**

```http
GET /subscriptions/api/subscriptions/plan-options/
Authorization: Bearer {access_token}
```

**Response `200`**

```json
[
  {
    "id": "f6a7b8c9-d0e1-2345-f012-456789012345",
    "slug": "starter-plan-monthly",
    "plan_name": "Starter",
    "plan_description": "Basic tier",
    "recurrence_period": 1,
    "recurrence_unit": "month",
    "cost": "5000.0000",
    "currency": "TZS"
  },
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "slug": "pro-monthly",
    "plan_name": "Pro",
    "plan_description": "Full access",
    "recurrence_period": 1,
    "recurrence_unit": "month",
    "cost": "15000.0000",
    "currency": "TZS"
  }
]
```

**Request — same plan only (for change-plan UI)**

```http
GET /subscriptions/api/subscriptions/plan-options/?for_subscription=f47ac10b-58cc-4372-a567-0e02b2c3d479
Authorization: Bearer {access_token}
```

**Response `200`** — excludes the subscription's current cost; only other billing options on the same plan:

```json
[
  {
    "id": "e5f6a7b8-c9d0-1234-ef01-345678901234",
    "slug": "pro-yearly",
    "plan_name": "Pro",
    "plan_description": "Full access",
    "recurrence_period": 1,
    "recurrence_unit": "year",
    "cost": "150000.0000",
    "currency": "TZS"
  }
]
```

---

### 5. Change plan

**Request**

```http
POST /subscriptions/api/subscriptions/change-plan/
Authorization: Bearer {access_token}
Content-Type: application/json

{
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "target_plan_cost_slug": "pro-yearly",
  "effective_mode": "immediate"
}
```

`effective_mode` defaults to `"immediate"`. `"next_cycle"` is **not implemented** (`400`).

**Response `200`**

```json
{
  "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "active": true,
  "cancelled": false,
  "date_billing_start": "2026-05-01T00:00:00Z",
  "date_billing_end": null,
  "date_billing_last": "2026-06-14T11:30:00Z",
  "date_billing_next": "2027-06-14T11:30:00Z",
  "meta": {},
  "subscription": {
    "id": "e5f6a7b8-c9d0-1234-ef01-345678901234",
    "slug": "pro-yearly",
    "cost": "150000.0000",
    "currency": "TZS",
    "recurrence_period": 1,
    "recurrence_unit": "year",
    "plan": {
      "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
      "slug": "pro",
      "plan_name": "Pro",
      "plan_description": "Full access",
      "grace_period": 3
    }
  },
  "unpaid_invoices": [],
  "feature_usage": [],
  "links": {
    "invoices": "/invoices/api/invoices/",
    "wallet_transactions": "/subscriptions/api/subscriptions/transactions/",
    "wallet_balance": "/subscriptions/api/subscriptions/balance/"
  }
}
```

**Error `400` — next_cycle not supported**

```json
{
  "detail": "effective_mode=next_cycle is not supported yet. Use immediate or wait for a deferred plan-change implementation."
}
```

---

### 6. Cancel subscription

Default `mode: "at_period_end"` (Stripe-style): the subscription stays
`active: true, cancelled: false` with `cancel_at_period_end: true` — the user
keeps access until `effective_period_end`, future renewals stop, open
renewal/dunning invoices are voided, and email/VPS suspend+cancel is deferred
to period end. No prorated refund. `mode: "immediate"` revokes access now
(staff/abuse path; suspend+cancel provisioned services immediately).
Idempotent in both modes.

**Request**

```http
POST /subscriptions/api/subscriptions/cancel/
Authorization: Bearer {access_token}
Content-Type: application/json

{
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "mode": "at_period_end"
}
```

**Response `200` (scheduled)**

```json
{
  "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "active": true,
  "cancelled": false,
  "cancel_at_period_end": true,
  "canceled_at": "2026-06-14T11:30:00Z",
  "cancel_reason": "user_requested",
  "effective_period_end": "2026-07-01T00:00:00Z",
  "date_billing_start": "2026-05-01T00:00:00Z",
  "date_billing_end": null,
  "date_billing_last": "2026-06-14T11:30:00Z",
  "date_billing_next": "2026-07-01T00:00:00Z",
  "meta": {},
  "subscription": {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "slug": "pro-monthly",
    "cost": "15000.0000",
    "currency": "TZS",
    "recurrence_period": 1,
    "recurrence_unit": "month",
    "plan": {
      "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
      "slug": "pro",
      "plan_name": "Pro",
      "plan_description": "Full access",
      "grace_period": 3
    }
  },
  "unpaid_invoices": [],
  "feature_usage": [],
  "links": {
    "invoices": "/invoices/api/invoices/",
    "wallet_transactions": "/subscriptions/api/subscriptions/transactions/",
    "wallet_balance": "/subscriptions/api/subscriptions/balance/"
  }
}
```

Pending dunning invoices linked to the subscription are voided on cancel.

### 6b. Undo a scheduled cancellation

Before the period ends, `POST …/reactivate/` clears `cancel_at_period_end`
and renewals resume — access continues uninterrupted. Idempotent (no-op
unless a schedule is pending). Changing plan while scheduled returns `400`
(reactivate first).

**Request**

```http
POST /subscriptions/api/subscriptions/reactivate/
Authorization: Bearer {access_token}
Content-Type: application/json

{
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479"
}
```

---

### 7. Feature access (read-only)

**Request**

```http
GET /subscriptions/api/subscriptions/features/sms_outbound/access/
Authorization: Bearer {access_token}
```

Optional query: `?subscription_id=f47ac10b-58cc-4372-a567-0e02b2c3d479` when the user has multiple active subscriptions.

**Response `200` — allowed**

```json
{
  "feature_code": "sms_outbound",
  "feature_name": "SMS outbound",
  "feature_type": "quota",
  "pricing_model": "flat",
  "unit": "sms",
  "enabled": true,
  "quota": 100,
  "rate_limit": null,
  "overage_rate": "0.0500",
  "pricing_tiers": [],
  "allowed": true,
  "used": 12,
  "remaining": 88,
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "period_start": "2026-05-01T00:00:00Z",
  "period_end": "2026-07-01T00:00:00Z"
}
```

**Response `200` — quota exhausted**

```json
{
  "feature_code": "sms_outbound",
  "feature_name": "SMS outbound",
  "feature_type": "quota",
  "allowed": false,
  "error": "Quota exceeded",
  "used": 100,
  "remaining": 0,
  "quota": 100,
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "period_start": "2026-05-01T00:00:00Z",
  "period_end": "2026-07-01T00:00:00Z"
}
```

| Status | Meaning                                          |
| ------ | ------------------------------------------------ |
| `200`  | Check done — read `allowed`                      |
| `403`  | No active subscription or billing window invalid |
| `404`  | Unknown `feature_code`                           |

**Response `403` — no active subscription**

```json
{
  "feature_code": "sms_outbound",
  "allowed": false,
  "detail": "No active subscription."
}
```

**Response `200` — feature not on current plan**

```json
{
  "feature_code": "premium_export",
  "feature_name": "Premium export",
  "allowed": false,
  "error": "Feature not available in current plan",
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479"
}
```

---

### 8. Feature bill (write)

**Request**

```http
POST /subscriptions/api/subscriptions/features/partner_site_ai_credits/bill/
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
Content-Type: application/json

{
  "quantity": 1
}
```

Optional query: `?subscription_id=f47ac10b-58cc-4372-a567-0e02b2c3d479`. `quantity` defaults to `1`, max `100`.

**Response `200` — within quota (no charge)**

```json
{
  "feature_code": "partner_site_ai_credits",
  "feature_name": "Partner site AI credits",
  "feature_type": "quota",
  "allowed": true,
  "used": 13,
  "remaining": 87,
  "quota": 100,
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "status": "billed",
  "billed_quantity": 1,
  "amount_charged": "0.0000",
  "currency": "TZS"
}
```

**Response `200` — quota overage or usage feature (wallet debited)**

```json
{
  "feature_code": "sms_outbound",
  "feature_name": "SMS outbound",
  "feature_type": "quota",
  "allowed": true,
  "used": 101,
  "remaining": -1,
  "quota": 100,
  "subscription_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "status": "billed",
  "billed_quantity": 1,
  "amount_charged": "0.1000",
  "currency": "TZS"
}
```

**Error `402` — insufficient wallet**

```json
{
  "detail": "Insufficient funds in wallet",
  "feature_code": "sms_outbound",
  "amount_charged": "0.1000",
  "currency": "TZS",
  "allowed": false,
  "used": 100,
  "remaining": 0,
  "quota": 100
}
```

**Error `429` — quota exceeded, no overage configured**

```json
{
  "feature_code": "sms_outbound",
  "detail": "Quota exceeded",
  "remaining": 0
}
```

| Status | Meaning                                                             |
| ------ | ------------------------------------------------------------------- |
| `200`  | Usage recorded — read updated `used` / `remaining`                  |
| `400`  | Feature not on plan, disabled, or not billable (e.g. `boolean`)     |
| `402`  | Wallet debit failed (insufficient balance for overage/usage charge) |
| `403`  | No active subscription or billing window invalid                    |
| `404`  | Unknown `feature_code`                                              |
| `429`  | Quota or rate limit exceeded (no overage configured)                |

**Billing rules by `feature_type`:**

| Type      | Bill behavior                                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `boolean` | Not billable (`400`)                                                                                                   |
| `quota`   | Increments usage; within quota → no charge; over quota with `overage_rate` → wallet debited for marginal overage units |
| `rate`    | Increments usage within rate window; no wallet charge                                                                  |
| `usage`   | Always increments; wallet debited per `overage_rate` / pricing tiers                                                   |

---

### 9. Wallet balance

**Request**

```http
GET /subscriptions/api/subscriptions/balance/
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
```

**Response `200`**

```json
{
  "wallet_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "balance": "45250.0000",
  "currency": "TZS",
  "balances": [
    {
      "currency": "TZS",
      "amount": "45250.0000"
    },
    {
      "currency": "USD",
      "amount": "18.5000"
    }
  ],
  "payment_methods": [
    {
      "code": "wallet",
      "name": "Wallet",
      "method_type": "wallet",
      "description": "Balance: 45250.0000",
      "image_url": null,
      "input_fields": [],
      "meta": {
        "balance": "45250.0000",
        "wallet_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        "partner": 42
      }
    },
    {
      "code": "mpesa",
      "name": "M-Pesa",
      "method_type": "mobile_money",
      "description": "Vodacom M-Pesa mobile money",
      "image_url": "https://cdn.fikashop.app/payment-methods/mpesa.png",
      "input_fields": [
        {
          "code": "billing_phone",
          "label": "M-Pesa phone number",
          "type": "phone_number",
          "is_required": true,
          "help_text": "Enter the number that will receive the STK push (e.g. +255712345678)",
          "default_value": null,
          "schema": {
            "pattern": "^\\+255[0-9]{9}$"
          }
        }
      ]
    }
  ]
}
```

Exclude `wallet` from deposit method pickers when building top-up UI.

**Multi-currency:** `balance` is always the **default currency** (`TZS`); `currency` names it and `balances[]` lists every currency the wallet holds — default currency first, then alphabetical. A wallet is one ledger account per `(user, partner)`, so the same user can hold different currencies _and_ different totals per partner. Amounts are signed and may be negative.

Do **not** add `balances[]` amounts together — there is no FX conversion in the payload. Use `balance` for a single comparable number.

---

### 10. Payment methods

**Request**

```http
GET /subscriptions/api/subscriptions/payment-methods/?exclude_codes=cash,wallet
Authorization: Bearer {access_token}
```

**Response `200`**

```json
[
  {
    "code": "mpesa",
    "name": "M-Pesa",
    "method_type": "mobile_money",
    "description": "Vodacom M-Pesa mobile money",
    "image_url": "https://cdn.fikashop.app/payment-methods/mpesa.png",
    "input_fields": [
      {
        "code": "billing_phone",
        "label": "M-Pesa phone number",
        "type": "phone_number",
        "is_required": true,
        "help_text": "Enter the number that will receive the STK push (e.g. +255712345678)",
        "default_value": null,
        "schema": {
          "pattern": "^\\+255[0-9]{9}$"
        }
      }
    ]
  },
  {
    "code": "card",
    "name": "Debit / credit card",
    "method_type": "card",
    "description": "Pay by card via hosted checkout",
    "image_url": "https://cdn.fikashop.app/payment-methods/card.png",
    "input_fields": [
      {
        "code": "billing_email",
        "label": "Receipt email",
        "type": "string",
        "is_required": false,
        "help_text": "Optional — receipt will be sent here",
        "default_value": null,
        "schema": null
      }
    ]
  }
]
```

`wallet` appears in the list only when the user has a positive balance.

---

### 11. Wallet transactions

**Request**

```http
GET /subscriptions/api/subscriptions/transactions/?page=1&size=20
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
```

**Response `200`**

```json
{
  "count": 42,
  "page": 1,
  "next": "https://api.fikashop.app/subscriptions/api/subscriptions/transactions/?page=2&size=20",
  "previous": null,
  "results": [
    {
      "id": "8f14e45f-ceea-467a-9a5f-8c5a5c5c5c5c",
      "amount": 15000.0,
      "transaction_type": "subscription",
      "status": "success",
      "balance_after": 30250.0,
      "description": "Subscription renewal — Pro monthly",
      "created_at": "2026-06-14T10:00:00Z"
    },
    {
      "id": "7e13d34e-bdda-3569-8a4e-7b4b4b4b4b4b",
      "amount": 10000.0,
      "transaction_type": "deposit",
      "status": "success",
      "balance_after": 45250.0,
      "description": "Wallet top up",
      "created_at": "2026-06-13T15:22:00Z"
    }
  ]
}
```

Results are ordered newest first. Pagination: default `size=15`, max `size=10000`; omitting `page` defaults to `1`.

**`transaction_type` values** (from wallet ledger): `deposit`, `subscription`, `purchase`, `refund`, `cancellation`, `transfer_out`, `transfer_in`, and related wallet kinds.

---

### 12. Wallet transfer (P2P)

Instant peer-to-peer transfer from the caller's partner-scoped wallet to another user's wallet in the **same clearing house** (same `partner` scope as `GET …/balance/`). Use the same `?partner=` or `X-Partner-Id` header as other wallet endpoints.

**Request**

```http
POST /subscriptions/api/subscriptions/wallet-transfer/
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
Idempotency-Key: {unique_key}
Content-Type: application/json

{
  "amount": "1000.00",
  "recipient_user_id": 42,
  "description": "Thanks"
}
```

Provide **exactly one** recipient identifier: `recipient_user_id`, `recipient_phone` (E.164), or `recipient_email`.

**Response `200`**

```json
{
  "success": true,
  "transfer_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "amount": "1000.00",
  "balance_after": "4000.00",
  "recipient_user_id": 42,
  "description": "Thanks"
}
```

**Errors `400`**: insufficient funds, self-transfer, unknown/ambiguous recipient, cross-clearing-house mismatch.

Webhook: `wallet.transfer_succeeded` (see webhooks catalog).

---

### 13. Wallet deposit (top-up)

**Request**

```http
POST /subscriptions/api/subscriptions/wallet-deposit/
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
Content-Type: application/json

{
  "total": "10000.00",
  "variant": "mpesa",
  "currency": "TZS",
  "description": "Wallet top up",
  "input_fields": {
    "billing_phone": "+255712345678"
  }
}
```

Use `variant` = payment method `code` from `GET …/balance/` (`payment_methods[].code`). Pass required keys from `input_fields[]` inside `input_fields`.

**Response `200` — STK push / async confirmation**

```json
{
  "status": "confirmed",
  "detail": "Payment confirmed",
  "transaction_id": "emu-tigo-20260311-001",
  "meta": {
    "intent": "wallet-deposit",
    "input_fields": {
      "billing_phone": "+255712345678"
    }
  }
}
```

**Response `200` — redirect checkout (card, etc.)**

```json
{
  "status": "redirect",
  "redirect_url": "https://checkout.example.com/session/ch_3NxKp2Lk8vQm9sTf0wY1zAbC",
  "detail": "You will be redirected to a checkout page to complete your payment",
  "meta": {
    "intent": "wallet-deposit",
    "input_fields": {
      "billing_email": "user@example.com"
    }
  }
}
```

On redirect payments, wait for wallet credit (poll `GET …/balance/` or `GET …/transactions/`) before retrying subscribe.

---

### 14. Wallet debit (withdrawal hold)

Partner context is **required** (`X-Partner-Id` or `?partner=`).

**Request**

```http
POST /subscriptions/api/subscriptions/wallet-debit/?partner=42
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
Content-Type: application/json

{
  "total": "300.00",
  "description": "Payout to driver"
}
```

`description` is optional (defaults to `"Wallet withdrawal"`).

**Response `200`**

```json
{
  "detail": "Withdrawal invoice created; amount held pending payment.",
  "success": true,
  "invoice_uuid": "e5f6a7b8-c9d0-1234-ef01-345678901234"
}
```

The held amount is deducted from available balance until the withdrawal invoice is paid or cancelled.

**Error `400` — missing partner**

```json
{
  "detail": "Partner context is required for a withdrawal invoice.",
  "success": false
}
```

**Error `400` — invalid amount**

```json
{
  "detail": "Amount must be positive",
  "success": false
}
```

---

### 15. User balance lookup

Read the wallet balance, per currency, for a **specific user** — the partner-scoped dashboard and support case.

The subject user is selected by **at least one** of `user_id`, `phone`, or `email`. Several identifiers are accepted when they resolve to the same user; identifiers matching nobody are ignored. Sending none is a `400` (`"Provide at least one of user_id, phone, or email."`), and identifiers resolving to different users are a `400` (`"Identifiers resolve to different users."`).

- `phone` accepts E.164 (`+255712345678`) or local form (`0712345678`, default region `TZ`).
- `email` is matched case-insensitively. Because `User.email` is not unique, an email matching several users is a `400` rather than an arbitrary pick.

Partner context is **required** (`X-Partner-Id` or `?partner=`). Unlike `…/balance/`, which falls back to the global wallet when no partner is sent, this endpoint returns `400` rather than guessing a scope.

**Request**

```http
GET /subscriptions/api/subscriptions/user-balance/?user_id=1187
GET /subscriptions/api/subscriptions/user-balance/?phone=0712345678
GET /subscriptions/api/subscriptions/user-balance/?email=customer@example.com
Authorization: Bearer {access_token}
X-Partner-Id: {partner_code}
```

**Response `200`** (amounts are JSON numbers)

```json
{
  "user_id": 1187,
  "partner_id": 42,
  "partner_code": "acme-mobility",
  "currency": "TZS",
  "balance": 45250.0,
  "balances": [
    {
      "currency": "TZS",
      "amount": 45250.0
    },
    {
      "currency": "USD",
      "amount": 18.5
    }
  ]
}
```

**Authorization** — a caller may read:

| Caller                                                                                                                | May read                                    |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Any authenticated user                                                                                                | Their **own** balance                       |
| `is_staff` / `is_superuser`                                                                                           | **Any** user                                |
| Partner staff — a member of the resolved partner's users, or holding the guardian `partner.change_partner` permission | **Any user linked to the resolved partner** |

Anything else is `403`. Note that a partner-linked caller may read **any** user linked to that partner, not only themselves; a caller _not_ linked to the partner may read only their own balance. Resolution is global and then authorised, so `phone`/`email` cannot widen access beyond `user_id`.

**Error `400` — no identifier, or identifiers resolving to different users**

```json
{
  "detail": "Provide at least one of user_id, phone, or email."
}
```

**Error `400` — invalid identifier**

```json
{
  "user_id": "Invalid user id."
}
```

```json
{
  "phone": "Enter a valid phone number."
}
```

```json
{
  "email": "Enter a valid email address."
}
```

**Error `400` — unknown user**

```json
{
  "user_id": "User not found."
}
```

**Error `400` — email matches several users** (`User.email` is not unique)

```json
{
  "email": "Multiple users match this email."
}
```

**Error `400` — missing partner context**

```json
{
  "partner": "Partner context is required (partner query, X-Partner-Id, or session)."
}
```

**Error `403` — not permitted**

```json
{
  "detail": "You do not have access to this user's balance for this partner."
}
```

**Error `404`** — a partner ref was supplied but matches no partner row.

Errors are **field-keyed** on `user_id`, `phone`, `email` and `partner` — each value is a plain string, so a UI can map it straight to the offending input. A `detail` key means no single input was at fault.

---

## Recovery playbook (underfunded subscribe / failed renewal)

When wallet debit fails at subscribe or renewal, the API creates a **pending dunning invoice** linked via `Invoice.subject` → `UserSubscription`. The invoice appears under `unpaid_invoices[]`.

### Path A — Wallet top-up (wallet-funded billing)

1. `POST …/wallet-deposit/` with sufficient `total`
2. Wait for credit:

- **Webhook (preferred):** `wallet.deposit_succeeded` — see [README-webhooks.md](README-webhooks.md)
- **Poll:** `GET …/balance/` or `GET …/transactions/`

3. Celery tasks (`process_new_subscriptions` / `process_due_subscriptions`) retry wallet debit on a **~1 minute** schedule
4. Confirm `active: true` via `GET …/subscriptions/`

### Path B — Pay dunning invoice (card / mobile money)

1. Use `unpaid_invoices[].uuid` (do not parse `payment_terms` unless needed for display)
2. Public invoice flow — see README-invoice-api-integration.md:

- `GET /invoices/api/public/{uuid}/`
- `GET /invoices/api/public/{uuid}/payment-methods/`
- `POST /invoices/api/public/{uuid}/pay/` with `{ "payment_method_code": "mpesa" }`
- Complete gateway capture / redirect
- Or open the hosted page `/invoices/{uuid}` with `success_url` / `cancel_url` / `failure_url` to let FikaShop run the payment UI and return the payer to you

3. When the invoice becomes **paid**, the API **restores the subscription** (activates billing, advances dates) **without a second wallet debit**
4. Confirm via:

- **Webhook:** `invoice.payment_succeeded`
- **Poll:** `GET …/subscriptions/` → `active: true`, `unpaid_invoices: []`

### Grace period

Plan catalog `grace_period` (days) affects dunning invoice `due_date` and copy in `payment_terms`. During extended grace (plan grace > platform default), a failed renewal may keep `active: true` while dunning runs.

### When auto-retry stops

If `billing_retry_exhausted` is `true`, Celery skips automatic billing until payment succeeds (wallet top-up or dunning invoice paid). `payment_failure_notify_count` tracks dunning notifications sent for the current cycle.

---

## Webhooks (server-side sync)

Mobile and browser clients should **poll**; backend integrators should register webhooks — [README-webhooks.md](README-webhooks.md).

| Event                                  | When to use                                            |
| -------------------------------------- | ------------------------------------------------------ |
| `wallet.deposit_succeeded`             | Wallet top-up confirmed — refresh balance UI           |
| `invoice.payment_succeeded`            | Dunning invoice paid — refresh subscription state      |
| `payment.succeeded` / `payment.failed` | Gateway session lifecycle during deposit or public pay |

There are **no** partner webhooks for `SUBSCRIPTION_ACTIVATED` / `SUBSCRIPTION_CANCELLED` today — those are end-user email/SMS notifications only. Poll `GET …/subscriptions/` or use invoice/wallet events above.

Register endpoints: `POST /shop/api/admin/webhooks/endpoints/` with `X-Partner-Id`.

---

## Feature API cookbook

Always use feature codes from `GET …/plans/` or `feature_usage[]` — do not hardcode product-specific codes.

### HTTP status matrix

| Situation                           | Access (`GET …/access/`)             | Bill (`POST …/bill/`)     |
| ----------------------------------- | ------------------------------------ | ------------------------- |
| Allowed / billed                    | `200`, `allowed: true`               | `200`, `status: "billed"` |
| Feature not on plan                 | `200`, `allowed: false`, `error` set | `400`                     |
| Quota / rate exhausted (no overage) | `200`, `allowed: false`              | `429`                     |
| No active subscription              | `403`, `detail`                      | `403`, `detail`           |
| Unknown feature code                | `404`                                | `404`                     |
| Insufficient wallet (overage/usage) | —                                    | `402`                     |
| Boolean feature                     | `200` (gate only)                    | `400` (not billable)      |

### Multi-subscription users

Without `?subscription_id=`, access/bill uses the **most recently started** active subscription. Pass `?subscription_id={uuid}` from `GET …/` when the user has multiple active rows.

### Feature types

| `feature_type` | Access                       | Bill                                                            |
| -------------- | ---------------------------- | --------------------------------------------------------------- |
| `boolean`      | `allowed` true/false         | Not billable                                                    |
| `quota`        | `used`, `remaining`, `quota` | Increments usage; overage debits wallet when `overage_rate` set |
| `rate`         | Windowed `remaining`         | Increments within window; no wallet charge                      |
| `usage`        | Usage counters               | Always debits wallet per `overage_rate` / tiers                 |

### Concurrency

There is **no idempotency key** on bill. Use `POST …/bill/` immediately after a successful action, or accept that a concurrent check-then-bill may return `402` / `429` if another request consumed quota first.

After quota **overage** with wallet debit, `remaining` in the bill response may be **negative** (over-limit units).

### Rate window reset

For `rate` features, `feature_usage[]` on list may zero `used` when the rate window elapsed (`last_reset`). Use `GET …/access/` for authoritative gating before each action.

---

## Change plan (behavior)

`POST …/change-plan/` with `effective_mode: "immediate"` (default):

- Switches `subscription` to the target `PlanCost`
- Updates `date_billing_last` and `date_billing_next`
- **Does not charge the wallet** and does not prorate
- Accepts **any** valid `target_plan_cost_slug` (not limited to `plan-options?for_subscription=` same-plan list)
- `effective_mode: "next_cycle"` returns **400** (not implemented)

---

## Example Feature Codes (partner site builder)

| Capability     | Feature code                  | Typical use            |
| -------------- | ----------------------------- | ---------------------- |
| AI credits     | `partner_site_ai_credits`     | access + bill          |
| Max sites      | `partner_site_max_sites`      | access (display quota) |
| Max pages      | `partner_site_max_pages`      | access                 |
| Custom domains | `partner_site_custom_domains` | access (`boolean`)     |

---

## Client Flows

**Subscribe (funded):** `GET …/plans/` → `POST …/` → confirm `active: true`.

**Subscribe (underfunded):** Path A (wallet deposit + Celery retry) or Path B (pay `unpaid_invoices[].uuid` via public invoice pay) — see [Recovery playbook](#recovery-playbook-underfunded-subscribe--failed-renewal).

**Metered feature:** `GET …/features/{code}/access/` → if allowed, perform action → `POST …/features/{code}/bill/`.

**Change / cancel:** `GET …/plan-options/?for_subscription=` → `POST …/change-plan/` or `POST …/cancel/` (default keeps access until period end; undo via `POST …/reactivate/`).

---

## Billing Behavior

- **Subscribe:** immediate wallet charge; failure → inactive + possible dunning invoice.
- **Renewals:** wallet charged each cycle; failure → `unpaid_invoices[]`.
- **Feature bill:** immediate wallet debit for `usage` features and quota **overage** when configured.
- **Grace:** `grace_period` (days) on each plan in the catalog.

---

## Errors (quick reference)

| Condition                           | Status                          | Action                                     |
| ----------------------------------- | ------------------------------- | ------------------------------------------ |
| Not authenticated                   | `401`                           | Re-authenticate                            |
| Bad / missing `plan_cost_slug`      | `400`                           | Use slug from `GET …/plans/`               |
| `next_cycle` change plan            | `200`                           | Pending applied on renewal (`pending_plan_cost_*`) |
| Change plan while scheduled cancel| `400`                           | `POST …/reactivate/` first                         |
| Feature not billable                | `400`                           | Use access only or different feature       |
| No active subscription              | `403`                           | Subscribe first                            |
| Unknown feature code                | `404`                           | Use codes from catalog / `feature_usage`   |
| Insufficient wallet on subscribe    | `402`, `active: false`          | Wallet top-up or pay dunning invoice       |
| Auto-billing stopped                | `billing_retry_exhausted: true` | Pay dunning or top up wallet               |
| Insufficient wallet on feature bill | `402`                           | Top up wallet                              |
| Quota / rate limit exceeded         | `429`                           | Upgrade, wait for reset, or enable overage |
| Wallet debit without partner        | `400`                           | Send `X-Partner-Id`                        |

---

## Checklist

- Set `X-Partner-Id` before wallet/subscribe calls
- Use `plan_cost_slug` from `GET …/plans/`
- Gate paid features with `GET …/features/{code}/access/`
- Record usage with `POST …/features/{code}/bill/` after successful actions
- Handle `unpaid_invoices[]` when `active` is false
- Use wallet deposit/debit endpoints only for balance changes

---

## Admin catalog API (staff)

Server-only REST under `/shop/api/admin/` for subscription **catalog** management (plans, costs, features). Requires staff user + Django model permissions (`APIAdminPermission`) and `FIKASHOP_ADMIN_ACCESS_TOKEN` — same auth model as webhook admin.

**Skills contract:** [fikashop-payments-skills/contracts/ADMIN-SUBSCRIPTIONS.md](../contracts/ADMIN-SUBSCRIPTIONS.md)

| Method           | Path                                                | Purpose                                                 |
| ---------------- | --------------------------------------------------- | ------------------------------------------------------- |
| GET/POST         | `/shop/api/admin/subscription-plans/`               | List / create (optional nested `costs[]`, `features[]`) |
| GET/PATCH/DELETE | `/shop/api/admin/subscription-plans/{id}/`          | Retrieve / update / delete plan                         |
| GET/POST         | `/shop/api/admin/subscription-plans/{id}/costs/`    | List / add cost                                         |
| GET/POST         | `/shop/api/admin/subscription-plans/{id}/features/` | List / add feature                                      |
| PATCH/DELETE     | `/shop/api/admin/plan-costs/{id}/`                  | Update / delete cost (409 if subscribed)                |
| PATCH/DELETE     | `/shop/api/admin/plan-features/{id}/`               | Update / delete feature (409 if usage)                  |

**Partner scoping:** `SubscriptionPlan.partner` (nullable FK). Platform templates (`partner=null`) appear for all partners on public `GET …/plans/`. Partner plans require matching `X-Partner-Id` on admin and user routes. Admin POST defaults `partner` from header.

**Out of scope:** UserSubscription staff management (list/cancel customer subs for a partner).

---

## Related

- Full guide: README-invoice-api-integration.md (public invoice pay)
- Webhooks: [README-webhooks.md](README-webhooks.md)
- **Client contract (self-contained):** [fikashop-payments-skills/contracts/SUBSCRIPTIONS.md](../contracts/SUBSCRIPTIONS.md) — endpoints, feature API, recovery playbook, errors, SDK examples
- **Fixtures index:** [fikashop-payments-skills/contracts/fixtures/README.md](../contracts/fixtures/README.md) — all subscription + payment JSON payloads
- Payments + webhooks overview: [fikashop-payments-skills/contracts/REFERENCE.md](../contracts/REFERENCE.md)

This document is the server-side / OpenAPI companion. Third-party integrators should start with **SUBSCRIPTIONS.md** and fixtures above — no need to read this file for client integration.
