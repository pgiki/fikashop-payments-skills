# Changelog

## Unreleased

### Added — hosted invoice pay page return URLs

- Documented the FikaShop-hosted invoice page (`/invoices/{uuid}`): optional `success_url` (or `return_url`), `cancel_url`, and `failure_url` query params with HTTPS validation, `{INVOICE_UUID}` / `{INVOICE_NUMBER}` / `{PAYMENT_REFERENCE}` / `{STATUS}` placeholders, and outcome params appended when no placeholder is used.
- Documented the public invoice detail response's optional `partner: { name, logo, theme_seed }` branding block (`null` when no partner is derivable); the hosted page uses it to brand the invoice.

### Fixed — hosted checkout webhook events

- Synced the vendored webhook guide (`docs/README-webhooks.md`): the API now emits five hosted-checkout lifecycle events — `checkout.session.created`, `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` (27-event v1 catalog).
- Added the five events to `WEBHOOK_EVENT_TYPES` in both reference SDKs (TS `packages/ts`, Python `packages/python`), the SKILL.md and REFERENCE.md event tables, and a new `webhook-checkout-session-completed.json` fixture. Catalog tests updated (22 → 27 types).

### Changed — agent- and stack-neutral skill

- The skill is no longer framed as Cursor-only: `SKILL.md`, README, and CONTRIBUTING now describe the open Agent Skills format with install instructions for Claude Code, Cursor, Codex, Gemini CLI, OpenCode, and other compatible agents (user- and project-level skills directories).
- Stack-neutral framing: the HTTP/JSON contract is canonical; the TypeScript/Python SDKs and examples are labelled as optional reference implementations. "SDK" section renamed to "Reference SDKs (optional)".

### Docs + contract revamp (external-integrator review)

- Corrected the subscription contract against the live API:
  - Underfunded subscribe is **`402`** (not `201`); already-active re-subscribe returns `200`.
  - `user-balance/` accepts **at least one** of `user_id`/`phone`/`email` (several allowed when they resolve to the same user; mismatch is `400`).
  - `X-Partner-Id` is optional on most routes (absent = global wallet / platform catalog); required only for `user-balance/` and `wallet-debit/`. Public invoice routes need neither auth nor partner.
  - Idempotency caches **2xx only** for 24h; failures re-execute and concurrent same-key requests get `425`. `change-plan` does not honour the header.
  - Feature bill: `usage` features without a rate return `400`; the `402` body may carry the dunning `invoice_uuid`; unknown-feature `404` is shadowed by the no-subscription `403`.
- Corrected the payment response envelope: capture returns `waiting` (no sync `success`); error bodies usually include `meta` and `code` may differ from the HTTP status; wallet-deposit validation errors are plain field/`detail` bodies; sync-confirmed deposits report the raw `confirmed` status.
- Corrected money wire types in contracts and fixtures: balance/list/transactions amounts, plan `cost`, and public-invoice totals are JSON **numbers** (`exchange_rate` stays a string); nested subscription `cost`, feature-bill `amount_charged`, public-pay `amount`, and webhook amounts remain strings. Rebuilt `partners-list.json` to the actual admin list serializer (no `email`/`phone_number`/`wallet_id`; `page`/`is_paginated`/`total_pages` envelope) and `webhook-wallet-deposit-succeeded.json` to the flat source object (`intent`, `wallet_id`, `user_id`, `balance_after`). Removed the legacy flat `webhook-payment-paid/pending.json` fixtures (no longer emitted).
- Completed the webhook contract: full 22-type event catalog (added `invoice.deleted`, `invoice.fiscal.*`, `wallet.transfer_succeeded`); blank endpoint `secret` means **unsigned** deliveries; partner scope is optional (`?partner=`/body `partner` also work, absent = global); `is_default` only orders fan-out; registration response includes `partner`; replay returns `202`. Fixed the stale "no partner webhooks for subscription activated/cancelled" claim — `subscription.*` events are emitted.
- Corrected admin catalog details: `POST …/costs/` reuses an existing slug (`201`) instead of `409` (duplicate cadence is `400`); `X-Partner-Id` wins over a `"partner": null` body field. Admin routes (partners list, webhook registration, catalog) require a staff token with model permissions — the "admin token" is a staff user's token.
- Corrected `input_fields`: real field types are provider-config types (`string`, `phone_number`, `integer`, `decimal`, `date`, `boolean`, …), not `text`/`checkbox`; methods also carry `supported_currencies` (the synthetic `wallet` method carries neither `countries` nor `supported_currencies`).
- Fixed public-invoice details: items have no `total` field, anonymous `supports_online_payment` is `false`, blocked-pay `POST /pay/` returns `400 {"code": "public_pay_not_allowed"}`, and pay-init includes `payment_method_code`/`invoice_uuid`.
- Added [contracts/ENDPOINTS.md](contracts/ENDPOINTS.md), [contracts/GLOSSARY.md](contracts/GLOSSARY.md), the payments OpenAPI allowlist/snapshot ([contracts/payments-allowlist.json](contracts/payments-allowlist.json), [contracts/openapi-payments.yaml](contracts/openapi-payments.yaml)), vendored canonical guides under `docs/` with sync/marker checks, a markdown link/anchor checker, and a private-repo link policy test — all wired into CI.
- Removed maintainer-only values from the pack (local-dev host `127.0.0.1:8076`, ngrok instructions, private GitHub/monorepo links, internal API-source paths) and replaced them with supplied-values/`{API_BASE}` guidance, matching the storefront skills pack.
- Fixed examples and SDK drift found by typechecking the examples: Django webhook example no longer passes a nonexistent `router=` argument to the Python processor; wallet webhook handlers read real object fields; webhook registration examples fail fast without a secret instead of defaulting to a known one; `processUnifiedWebhook` examples pass the handlers map; TS `PaymentMethod`/`PublicInvoice` types gained documented fields; Python `derive_event_id` fallback now matches TS; `WEBHOOK_EVENT_TYPES` (TS + Python) covers all 22 v1 types.
- Fixed the same stale claims in the API-side canonical guides (`user-balance/` at-least-one semantics, subscribe `402`, transaction amounts as numbers, complete webhook catalog, optional partner scope / blank-secret warning) and re-synced the vendored copies.
- Fixed OpenAPI schema inaccuracies in fikashop-api: `display_cost`/`exchange_rate` typed number/string across plan-cost serializers, feature-bill `amount_charged` typed string, nested subscription `cost` rendered (and typed) as string, and admin plan-cost/feature list+create responses typed from their read serializers. Regenerated `openapi.yaml` and both skills snapshots.
- Hardened examples and tests: every TS example (including Express) typechecks in CI; Python examples compile and declare their dependencies; added TS tests for wallet deposit, subscribe, change-plan, Checkout B, poll helpers, feature-bill idempotency, and admin catalog CRUD (68 TS tests), plus Python tests for duplicate delivery, invalid/missing signatures, unsigned deliveries, and event-id derivation parity (12 Python tests).
