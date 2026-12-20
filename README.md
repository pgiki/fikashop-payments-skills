# fikashop-payments-skills

Integrate **fikashop-api** for **payments** (wallet top-up, invoice pay), **subscriptions** (plans, subscribe, features, dunning recovery, change/cancel), and **host webhooks** (async confirmation). This pack is an Agent Skill in the open Agent Skills format (`SKILL.md`), so it works in any compatible coding agent — Claude Code, Cursor, Codex, Gemini CLI, OpenCode, and others. The contract is plain HTTP + JSON and can be implemented in any language or framework; the TypeScript/Python SDKs and examples are reference implementations, not requirements.

Auth is via **[oidc.fikachu.com](https://oidc.fikachu.com)** — reuse the same access token if your app already uses that IdP. `X-Partner-Id` (`code` or `id`) selects the billing partner; list businesses with `GET /shop/api/admin/partners/` (staff token) to obtain one. Partner context is optional on most routes (absent = global wallet/platform catalog) but required for `user-balance/`.

| Path                                                           | What                                                 |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| [SKILL.md](SKILL.md)                                           | Agent skill definition — invoke as `fikashop-payments-skills` |
| [contracts/SUBSCRIPTIONS.md](contracts/SUBSCRIPTIONS.md)       | **Subscriptions integration guide** (self-contained) |
| [contracts/PRODUCTION.md](contracts/PRODUCTION.md)             | Production ops — idempotency, webhooks, tokens       |
| [contracts/STRIPE-MIGRATION.md](contracts/STRIPE-MIGRATION.md) | Stripe concept mapping                               |
| [contracts/REFERENCE.md](contracts/REFERENCE.md)               | Payments + webhooks contract                         |
| [contracts/ENDPOINTS.md](contracts/ENDPOINTS.md)               | Endpoint quick reference                             |
| [contracts/GLOSSARY.md](contracts/GLOSSARY.md)                 | API terms in plain language                          |
| [contracts/openapi-payments.yaml](contracts/openapi-payments.yaml) | Pinned OpenAPI subset checked against the endpoint allowlist |
| [packages/ts](packages/ts)                                     | Client SDK                                           |
| [packages/python](packages/python)                             | Webhook verify + handlers                            |
| [PUBLISHING.md](PUBLISHING.md)                                 | npm/PyPI publish + delegation notes                  |
| [contracts/fixtures](contracts/fixtures)                       | Example JSON payloads                                |
| [contracts/status-map.json](contracts/status-map.json)         | Canonical status normalization                       |

## Integration map

| Use case                      | Flow                | SDK helpers                                                    |
| ----------------------------- | ------------------- | -------------------------------------------------------------- |
| Wallet balance (own)          | Subscriptions       | `getSubscriptionBalance`                                       |
| Wallet balance (another user) | Subscriptions       | `getUserBalance(client, { userId \| phone \| email })`         |
| Wallet top-up                 | Checkout A          | `getDepositPaymentMethods`, `walletDeposit`                    |
| Pay shared invoice            | Checkout B          | `getPublicInvoice`, `initiatePublicPay`, `capturePayment`      |
| Subscribe to plan             | Subscriptions       | `getSubscriptionPlans`, `subscribeToPlan`, `listSubscriptions` |
| Feature gating + usage        | Subscriptions       | `checkFeatureAccess`, `billFeatureUsage`                       |
| Dunning recovery              | Sub A or Checkout B | `walletDeposit` or `getPublicInvoice` + pay                    |
| Change / cancel plan          | Subscriptions       | `getPlanOptions`, `changePlan`, `cancelSubscription`           |
| Async confirmation            | Webhooks            | `verifyUnifiedFikashopSignature`, `process_unified_webhook`    |

## Install in your coding agent

This pack follows the open Agent Skills format: a folder containing `SKILL.md`. Clone the repository URL you were given, then link (or copy) the folder into your agent's skills directory:

| Agent | User-level skills dir | Project-level skills dir |
|-------|-----------------------|--------------------------|
| Claude Code | `~/.claude/skills/` | `.claude/skills/` |
| Cursor | `~/.cursor/skills/` | `.cursor/skills/` |
| Codex, Gemini CLI, OpenCode, other Agent Skills-compatible agents | `~/.agents/skills/` | `.agents/skills/` |

```bash
git clone <payments-skills-repo-url> fikashop-payments-skills
cd fikashop-payments-skills
# Claude Code (user-level example — swap in your agent's directory from the table):
ln -sf "$(pwd)" ~/.claude/skills/fikashop-payments-skills
```

Or link it into any project that should use it (adjust the target directory per the table):

```bash
ln -sf /path/to/fikashop-payments-skills .claude/skills/fikashop-payments-skills
```

Then invoke the `fikashop-payments-skills` skill in your agent (e.g. Claude Code `/fikashop-payments-skills`, Cursor `@fikashop-payments-skills`).

## Quick start

The contract is plain HTTP/JSON — implement it in any language. The snippets below use the reference SDKs shipped in this repo.

**Client (TypeScript reference SDK)**

```bash
cd packages/ts && npm install && npm test
```

```ts
import {
  createFikashopClient,
  listUserPartners,
  parsePartnerList,
  getSubscriptionBalance,
  getUserBalance,
  getDepositPaymentMethods,
  getSubscriptionPlans,
  subscribeToPlan,
  checkFeatureAccess,
  billFeatureUsage,
  walletDeposit,
} from "@fikashop/payment-gateway-client";

const client = createFikashopClient({
  baseUrl: "https://api.fikashop.app",
  getAccessToken: async () => token, // same token from oidc.fikachu.com
});

const partnersResp = await listUserPartners(client);
const partners = parsePartnerList(partnersResp.data);
client.configurePartner("https://api.fikashop.app", partners[0].code);

// Subscribe (requires sufficient wallet balance)
const plansResp = await getSubscriptionPlans(client);
const slug = plansResp.data?.[0]?.costs?.[0]?.slug;
if (slug) await subscribeToPlan(client, slug);

// Feature gate → bill
const access = await checkFeatureAccess(client, "sms_outbound");
if (access.data?.allowed) {
  await billFeatureUsage(client, "sms_outbound", { quantity: 1 });
}

// Wallet balance — `balance` is the default currency; `balances[]` is the per-currency breakdown
const wallet = await getSubscriptionBalance(client);
const perCurrency = wallet.data?.balances ?? [];

// Another user's partner-scoped balance — pass at least one identifier.
// Partner context is required, so configurePartner above must run first.
const other = await getUserBalance(client, { phone: "0712345678" });
const byEmail = await getUserBalance(client, { email: "customer@example.com" });

// Wallet top-up — fund the currency the user actually holds
const { methods } = await getDepositPaymentMethods(client);
await walletDeposit(client, {
  total: "10000.00",
  variant: methods[0].code,
  currency: wallet.data?.currency ?? "TZS",
});
```

**Webhooks (Python reference SDK — unified events, preferred)**

```bash
pip install -e packages/python[dev] && pytest tests/python
```

```python
from fikashop_gateway import InMemoryUnifiedWebhookHandler, process_unified_webhook

result = process_unified_webhook(
    raw_body=request.body,
    fikashop_signature=request.headers.get("Fikashop-Signature", ""),
    secret=os.environ["BILLING_WEBHOOK_SECRET"],
    handler=InMemoryUnifiedWebhookHandler(),
)
```

Examples: [docs/examples](docs/examples/) — [checkout-invoice.ts](docs/examples/checkout-invoice.ts), [subscribe-and-topup.ts](docs/examples/subscribe-and-topup.ts), [feature-gating-and-bill.ts](docs/examples/feature-gating-and-bill.ts), [dunning-recovery.ts](docs/examples/dunning-recovery.ts), [webhook-host-handler.ts](docs/examples/webhook-host-handler.ts).

## Hosts and tools

This pack intentionally contains **no demo credentials, demo partner, or local-dev host**. Use the API host and partner identifier supplied for your integration; the reference host (`https://api.fikashop.app`) is the default in examples. Live OpenAPI: Swagger UI at `{API_BASE}/docs/`, machine-readable spec at `{API_BASE}/docs/schema/` (JSON) or `{API_BASE}/docs/openapi.yaml` (YAML). To test webhooks locally, expose your receiver through any public HTTPS tunnel or a deployed staging URL — the API must be able to reach it.

See [CONTRIBUTING.md](CONTRIBUTING.md) for change workflow.

MIT — [LICENSE](LICENSE)
