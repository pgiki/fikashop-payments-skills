# Payments endpoints — quick reference

The paths below are relative to `{API_BASE}`. Subscription and wallet routes live under `/subscriptions/api/subscriptions/`; public invoice pay under `/invoices/api/public/`; payment capture is root-mounted under `/payments/` (never prefix it with `/shop/api/`); administration (partners, webhook registration, subscription catalog) lives under `/shop/api/admin/`.

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/shop/api/admin/partners/` | **Required** | Businesses for the signed-in user — resolve the `X-Partner-Id` (`code` or `id`) used everywhere below |
| GET | `/subscriptions/api/subscriptions/` | **Required** | List subscriptions + wallet `balance`/`balances[]` (`?page=`/`?size=`, `?tags=`, `?point=`) |
| POST | `/subscriptions/api/subscriptions/` | **Required** | Subscribe with `plan_cost_slug` (from `costs[].slug`); `Idempotency-Key` recommended |
| GET | `/subscriptions/api/subscriptions/{id}/` | **Required** | Single subscription (same shape as a list row) |
| GET | `/subscriptions/api/subscriptions/plans/` | **Required** | Plan catalog (`?tags=` AND, `?point=lng,lat`, `?includes=subscribed_plan_cost_id`) |
| GET | `/subscriptions/api/subscriptions/plans/{plan_id}/` | **Required** | Single plan, same scope rules |
| GET | `/subscriptions/api/subscriptions/usage-by-plan/{plan_id}/` | **Required** | Caller subscription for a plan + `feature_usage[]` |
| GET | `/subscriptions/api/subscriptions/usage-by-id/{subscription_id}/` | **Required** | Caller subscription by id |
| GET | `/subscriptions/api/subscriptions/plan-options/` | **Required** | Change-plan picker (`?for_subscription={uuid}`, `?point=`) |
| POST | `/subscriptions/api/subscriptions/change-plan/` | **Required** | `immediate` (prorate + charge; `402` if underfunded) or `next_cycle` (pending until renewal) |
| POST | `/subscriptions/api/subscriptions/cancel/` | **Required** | `at_period_end` (default, keeps access) or `immediate` |
| POST | `/subscriptions/api/subscriptions/reactivate/` | **Required** | Undo a scheduled cancellation |
| GET | `/subscriptions/api/subscriptions/transactions/` | **Required** | Wallet history (`?page=`/`?size=`) |
| GET | `/subscriptions/api/subscriptions/balance/` | **Required** | Own wallet: `balance`, `balances[]`, deposit-eligible `payment_methods` (`?country=`) |
| GET | `/subscriptions/api/subscriptions/user-balance/` | **Required** | Another user's balance by at least one of `?user_id=` / `?phone=` / `?email=`; partner context required |
| GET | `/subscriptions/api/subscriptions/payment-methods/` | **Required** | Deposit methods only (`?exclude_codes=`, `?country=`) |
| POST | `/subscriptions/api/subscriptions/wallet-deposit/` | **Required** | Checkout A — top up wallet; `Idempotency-Key` recommended |
| GET | `/subscriptions/api/subscriptions/features/{code}/access/` | **Required** | Gate before each paid action (`?subscription_id=`, `?subscribed_partner=`, `?point=`) |
| POST | `/subscriptions/api/subscriptions/features/{code}/bill/` | **Required** | Record usage after the action (`402`/`429` handling; `Idempotency-Key` recommended) |
| GET | `/invoices/api/public/{uuid}/` | Public (uuid) | Invoice detail + pay methods + optional `partner` branding; respect `public_pay_blocked` |
| GET | `/invoices/api/public/{uuid}/payment-methods/` | Public (uuid) | Pay methods only |
| POST | `/invoices/api/public/{uuid}/pay/` | Public (uuid) | Start pay → `payment_reference` + `process_url` |
| POST | `/payments/process/{token}/` | Usually not required | Checkout B capture — submit `action: capture` + `input_fields` here, not on `/pay/` |
| GET | `/shop/api/checkout/payment-methods/available/` | Optional | Storefront checkout methods (alternate listing; `?country=`) |
| POST | `/shop/api/admin/webhooks/endpoints/` | **Admin token** | Register webhook receiver (`subscribed_events: []` = all) |
| GET | `/shop/api/admin/webhooks/endpoints/` | **Admin token** | List webhook endpoints |
| GET | `/shop/api/admin/webhooks/endpoints/{id}/` | **Admin token** | One webhook endpoint |
| PATCH | `/shop/api/admin/webhooks/endpoints/{id}/` | **Admin token** | Update endpoint |
| DELETE | `/shop/api/admin/webhooks/endpoints/{id}/` | **Admin token** | Delete endpoint |
| GET | `/shop/api/admin/webhooks/events/` | **Admin token** | Delivery log |
| POST | `/shop/api/admin/webhooks/events/{event_id}/replay/` | **Admin token** | Replay a delivery |
| GET | `/shop/api/admin/subscription-plans/` | **Admin token** | Admin catalog — list plans (partner-scoped) |
| POST | `/shop/api/admin/subscription-plans/` | **Admin token** | Create plan, optional nested `costs[]`/`features[]` |
| GET | `/shop/api/admin/subscription-plans/{id}/` | **Admin token** | Retrieve plan |
| PATCH | `/shop/api/admin/subscription-plans/{id}/` | **Admin token** | Partial update; upsert nested arrays by slug/code |
| DELETE | `/shop/api/admin/subscription-plans/{id}/` | **Admin token** | Delete plan (`409` if subscribers) |
| GET | `/shop/api/admin/subscription-plans/{id}/costs/` | **Admin token** | List costs on a plan |
| POST | `/shop/api/admin/subscription-plans/{id}/costs/` | **Admin token** | Add cost (same slug reuses existing cost `201`; duplicate cadence `400`) |
| GET | `/shop/api/admin/subscription-plans/{id}/features/` | **Admin token** | List features on a plan |
| POST | `/shop/api/admin/subscription-plans/{id}/features/` | **Admin token** | Add/upsert feature on a plan |
| GET | `/shop/api/admin/plan-costs/{id}/` | **Admin token** | Retrieve plan cost |
| PATCH | `/shop/api/admin/plan-costs/{id}/` | **Admin token** | Update plan cost |
| DELETE | `/shop/api/admin/plan-costs/{id}/` | **Admin token** | Delete plan cost (`409` if referenced) |
| GET | `/shop/api/admin/plan-features/{id}/` | **Admin token** | Retrieve feature link |
| PATCH | `/shop/api/admin/plan-features/{id}/` | **Admin token** | Update feature link |
| DELETE | `/shop/api/admin/plan-features/{id}/` | **Admin token** | Delete feature link (`409` if usage exists) |

Public invoice JSON also carries an optional `partner: { name, logo, theme_seed }` branding block (`null` when no partner is derivable). When linking to the hosted pay page `/invoices/{uuid}`, pass `success_url` (or `return_url`), `cancel_url`, and/or `failure_url` to return the payer after the outcome; see [REFERENCE.md §4 Checkout B](REFERENCE.md#b--shared-invoice-two-steps).

`X-Partner-Id` selects the billing partner on subscription/wallet routes (or `?partner=`). It is optional there — absent means the global wallet / platform catalog — except `user-balance/` and `wallet-debit/`, where it is required. Public invoice routes need no auth or partner headers. Webhook registration and the admin catalog additionally require the server admin token — see [REFERENCE.md](REFERENCE.md) and [ADMIN-SUBSCRIPTIONS.md](ADMIN-SUBSCRIPTIONS.md). Full payloads: [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md). OpenAPI snapshot: [openapi-payments.yaml](openapi-payments.yaml).
