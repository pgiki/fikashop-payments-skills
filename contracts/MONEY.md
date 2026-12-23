# Money & amount wire types

Canonical reference for amount/currency fields. When integrating, **preserve decimal precision** (do not round-trip money through binary floats).

> Status: this documents the current observed contract. Where the API currently emits numbers vs strings inconsistently, treat both as accepted input but prefer **decimal strings** for money values you send.

## Rules

- **Currency**: ISO 4217 code string (e.g. `"TZS"`, `"USD"`).
- **Money amount**: prefer JSON string decimal (`"10000.00"`). Some read endpoints currently return JSON numbers; handle both.
- **Rates**: decimal string.
- **Counts/quantities**: integer/number as documented.

## Field map (common)

| Surface | Field | Direction | Type (current) | Notes |
|---|---|---:|---|---|
| `GET /subscriptions/api/subscriptions/balance/` | `balance` | response | number | Default-currency signed amount. |
| same | `balances[].amount` | response | number | Signed per-currency amount. |
| same | `currency` | response | string | Default currency code. |
| `POST /subscriptions/api/subscriptions/wallet-deposit/` | `total` | request | decimal string preferred (number accepted by schema) | Send `"10000.00"` for precision. |
| same | `currency` | request | string | |
| `POST /invoices/api/public/{uuid}/pay/` | `amount` | response | string | Decimal string. |
| same | `currency` | response | string | |
| Public invoice detail | `total`, `balance`, `amount_paid` | response | number/string (coerce safely) | Display with currency from invoice. |
| Subscription `plan.cost` / plan option cost | `cost` | response | string/number by endpoint | Treat as decimal money. |
| Feature bill | `amount_charged` | response | string | Decimal string. |
| Webhook `data.object` (payment/invoice) | `amount`, `captured_amount`, `total`, `balance`, `amount_paid`, `payment_amount`, `refunded_amount` | event | string | Decimal strings; may be empty/absent depending on event. |
| `exchange_rate` | `exchange_rate` | response | string | Decimal string rate. |

## SDK guidance

- TS: treat wire amounts as `string | number` at the boundary; format with a decimal library for arithmetic/display. Do not use JS float math for money.
- Python: use `Decimal(str(value))`.
- When sending money, prefer decimal strings.

## Migration target (API-side)

Target contract: all money amounts emitted/accepted as decimal strings with explicit currency; schema/fixtures/tests enforce it. Until then, clients must accept both number and decimal-string representations.
