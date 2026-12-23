# Payments glossary

| API term | Plain-language meaning |
|-----------|------------------------|
| Partner | The business whose wallet, plans, and invoices this integration reads/writes. Send its `code` or numeric `id` as `X-Partner-Id`. |
| Billing partner | The partner whose wallet is charged. Selected by `X-Partner-Id` / `?partner=` and stored as `meta.partner_id` on the subscription. |
| Subscribed partner | Optional second scope selecting which subscription row/entitlements apply (body `subscribed_partner` on subscribe, `?subscribed_partner=` on feature calls). Omit when entitlements are not shop-specific. |
| Plan | A named bundle of features (`GET …/plans/`). Plans themselves are not subscribed to directly. |
| Plan cost | One billing option of a plan (price, currency, recurrence). Customers subscribe with `costs[].slug` as `plan_cost_slug` — never the plan slug. |
| Feature | A metered capability on a plan (`feature_code`), gated with `…/access/` and recorded with `…/bill/`. Types: `boolean`, `quota`, `rate`, `usage`. |
| Wallet | The user's prepaid ledger account per `(user, partner)`. Subscriptions and overage debit it; top-ups credit it. Amounts are signed and may go negative. |
| `balance` / `balances[]` | `balance` is always the default currency amount; `balances[]` lists every currency held (default first, then alphabetical). Never sum across currencies — no FX conversion is applied. |
| Dunning invoice | The unpaid invoice created when a wallet debit fails at subscribe/renewal. Pay it (Checkout B) or top up the wallet (Checkout A) to recover. |
| Grace period | Days after a failed renewal during which access may continue while dunning runs. |
| Payment method | A provider option returned by the API (`code`, `name`, `method_type`, `input_fields`, `countries[]`). Never hardcode the list. |
| `input_fields` | Provider-specific form fields for the selected method. Submit values keyed by `field.code`; reset the form when the method changes. |
| `variant` | The payment method `code` submitted on wallet deposit (e.g. `mpesa`). |
| Payment reference | The gateway session id returned by `POST …/public/{uuid}/pay/`; submit capture details to `POST /payments/process/{payment_reference}/`. |
| `process_url` | Path returned by pay init for the capture step (`/payments/process/{reference}/`). Append it to the API host as-is; do not prefix with `/shop/api/`. |
| Capture | The client-side submit step for Checkout B: `POST {process_url}` with `{ "action": "capture", "input_fields": { ... } }`. |
| Reconciliation | Confirming final outcome from a source-of-truth API (invoice/balance/subscription) after a redirect, `waiting` response, or webhook signal. Webhooks are signals; polling the resource is reconciliation. |
| Response `status` | Semantic outcome on payment responses: `confirmed` (sync), `waiting` (async accepted), `redirect` (open `redirect_url`), `error` (show `detail`). Not the raw webhook payment status. |
| Unified webhook | Stripe-style event envelope delivered to your server (`id`, `type`, `api_version`, `created`, `livemode`, `data.object`). Clients never receive webhooks. At-least-once; dedupe by `event.id`. |
| `Fikashop-Signature` | HMAC-SHA256 signature over `{timestamp}.{raw_body}` using your endpoint secret. Verify against the raw bytes — never re-serialized JSON. |
| `livemode` | `false` on test/dev deliveries. Treat non-livemode events as non-settlement in your ledger. |
| Idempotency-Key | Client-generated key (UUID per user action) sent on subscribe, wallet deposit, and feature bill. Reusing it within 24h replays the cached response. |
| Admin token | Server-only `FIKASHOP_ADMIN_ACCESS_TOKEN` (dashboard Settings → API keys) for webhook registration and catalog administration. Never ship it in client bundles; it does not impersonate end users. |

Use the literal API field and endpoint names in requests. These definitions are only to make the concepts easier to understand.
