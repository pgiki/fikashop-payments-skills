# Webhook event matrix

Generated from `contracts/webhook-event-matrix.json` by `scripts/generate-webhook-matrix.mjs`.

> Repo-side source of truth for webhook event docs. Target state: generate from fikashop-api emitter schemas.
> Status `fixture` = dedicated fixture exists. `example-shape` = fields are documented but fixture is shared/representative; confirm against live payloads before strict typing.

| Event type | Coverage | Fixture | Key `data.object` fields |
|---|---|---|---|
| `payment.created` | example-shape | [webhook-payment-succeeded.json](fixtures/webhook-payment-succeeded.json) | `payment_reference`, `provider_transaction_id`, `status`, `variant`, `amount`, `captured_amount`, `currency`, `invoice_uuid`, `external_invoice_reference`, `partner_id`, `gateway_payment_id` |
| `payment.processing` | example-shape | [webhook-payment-succeeded.json](fixtures/webhook-payment-succeeded.json) | `payment_reference`, `status`, `variant`, `amount`, `currency` |
| `payment.succeeded` | fixture | [webhook-payment-succeeded.json](fixtures/webhook-payment-succeeded.json) | `payment_reference`, `provider_transaction_id`, `status`, `variant`, `amount`, `captured_amount`, `currency`, `invoice_uuid`, `external_invoice_reference`, `partner_id`, `gateway_payment_id`, `created_at`, `confirmed_at` |
| `payment.failed` | fixture | [webhook-payment-failed.json](fixtures/webhook-payment-failed.json) | `payment_reference`, `status`, `variant`, `amount`, `currency`, `failure_message`, `failure_code`, `partner_id`, `gateway_payment_id` |
| `payment.cancelled` | example-shape | [webhook-payment-failed.json](fixtures/webhook-payment-failed.json) | `payment_reference`, `status`, `failure_message`, `failure_code` |
| `payment.refunded` | fixture | [webhook-payment-refunded.json](fixtures/webhook-payment-refunded.json) | `payment_reference`, `status`, `refunded_amount`, `refund_id`, `provider_transaction_id` |
| `checkout.session.completed` | fixture | [webhook-checkout-session-completed.json](fixtures/webhook-checkout-session-completed.json) | `id`, `status`, `payment_status`, `expires_at`, `amount_total`, `currency`, `client_reference_id`, `metadata`, `basket_id`, `order_id`, `order_number`, `partner_id`, `customer_details` |
| `checkout.session.created` | example-shape | [webhook-checkout-session-completed.json](fixtures/webhook-checkout-session-completed.json) | `id`, `status`, `payment_status`, `amount_total`, `currency` |
| `checkout.session.async_payment_succeeded` | example-shape | [webhook-checkout-session-completed.json](fixtures/webhook-checkout-session-completed.json) | `id`, `payment_reference`, `status`, `payment_status` |
| `checkout.session.async_payment_failed` | example-shape | [webhook-checkout-session-completed.json](fixtures/webhook-checkout-session-completed.json) | `id`, `status`, `payment_status`, `failure_message` |
| `checkout.session.expired` | example-shape | [webhook-checkout-session-completed.json](fixtures/webhook-checkout-session-completed.json) | `id`, `status`, `expires_at` |
| `invoice.payment_succeeded` | fixture | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `external_invoice_reference`, `number`, `status`, `total`, `balance`, `amount_paid`, `currency`, `payment_reference`, `payment_amount`, `invoice_payment_uuid` |
| `invoice.created` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `number`, `status`, `total`, `balance`, `currency` |
| `invoice.updated` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `number`, `status`, `total`, `balance`, `currency` |
| `invoice.cancelled` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `status` |
| `invoice.deleted` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid` |
| `invoice.settlement_posted` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `status` |
| `invoice.settlement_failed` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `error_code`, `error_message` |
| `invoice.fiscal.submitted` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `invoice_id`, `fiscal_document_id`, `provider`, `status` |
| `invoice.fiscal.accepted` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `invoice_id`, `fiscal_document_id`, `provider`, `status`, `verification_code` |
| `invoice.fiscal.rejected` | example-shape | [webhook-invoice-payment-succeeded-dunning.json](fixtures/webhook-invoice-payment-succeeded-dunning.json) | `invoice_uuid`, `invoice_id`, `fiscal_document_id`, `provider`, `status`, `error_code`, `error_message` |
| `wallet.deposit_succeeded` | fixture | [webhook-wallet-deposit-succeeded.json](fixtures/webhook-wallet-deposit-succeeded.json) | `payment_reference`, `status`, `variant`, `amount`, `currency`, `intent`, `partner_id`, `gateway_payment_id` |
| `wallet.transfer_succeeded` | example-shape | [webhook-wallet-deposit-succeeded.json](fixtures/webhook-wallet-deposit-succeeded.json) | `payment_reference`, `amount`, `currency`, `partner_id` |
| `subscription.created` | fixture | [webhook-subscription-created.json](fixtures/webhook-subscription-created.json) | `subscription_id`, `user_id`, `partner_id`, `active`, `cancelled`, `cancel_at_period_end`, `plan_cost_slug`, `client_reference`, `metadata`, `unpaid_invoices`, `billing_retry_exhausted` |
| `subscription.updated` | fixture | [webhook-subscription-updated.json](fixtures/webhook-subscription-updated.json) | `subscription_id`, `user_id`, `partner_id`, `active`, `cancelled`, `cancel_at_period_end`, `plan_cost_slug`, `client_reference`, `metadata`, `unpaid_invoices`, `billing_retry_exhausted`, `date_billing_next`, `updated_at` |
| `subscription.cancelled` | fixture | [webhook-subscription-cancelled.json](fixtures/webhook-subscription-cancelled.json) | `subscription_id`, `user_id`, `partner_id`, `active`, `cancelled`, `cancel_at_period_end`, `canceled_at`, `plan_cost_slug` |
| `subscription.past_due` | fixture | [webhook-subscription-past-due.json](fixtures/webhook-subscription-past-due.json) | `subscription_id`, `user_id`, `partner_id`, `active`, `cancelled`, `plan_cost_slug`, `unpaid_invoices`, `billing_retry_exhausted` |

## Compatibility rules

- Treat unknown event types and unknown fields as additive.
- Dedupe by `event.id`.
- Verify `Fikashop-Signature` against raw request body bytes.
