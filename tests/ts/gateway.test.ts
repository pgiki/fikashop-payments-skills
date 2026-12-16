import { describe, expect, it } from "vitest";
import {
  FikashopGatewayPaths,
  cancelSubscription,
  capturePayment,
  changePlan,
  checkFeatureAccess,
  billFeatureUsage,
  getDepositPaymentMethods,
  getPlanOptions,
  getPublicInvoice,
  getSubscriptionBalance,
  getSubscriptionPlans,
  getUserBalance,
  initiatePublicPay,
  listSubscriptions,
  listUserPartners,
  parsePartnerList,
  pollSubscriptionActive,
  reactivateSubscription,
  subscribeToPlan,
  waitForInvoicePaid,
  waitForWalletCredit,
  walletDeposit,
} from "../../packages/ts/src/gateway";
import type { FikashopClient } from "../../packages/ts/src/client";

describe("gateway", () => {
  it("parsePartnerList reads paginated results", () => {
    const data = {
      results: [
        { id: 1, code: "shop-a", name: "Shop A" },
        { id: 2, code: "shop-b", name: "Shop B" },
      ],
    };
    expect(parsePartnerList(data)).toHaveLength(2);
    expect(parsePartnerList(data)[0].code).toBe("shop-a");
  });

  it("parsePartnerList accepts bare array", () => {
    expect(parsePartnerList([{ id: 3, code: "x", name: "X" }])).toHaveLength(1);
  });
});

describe("gateway subscription paths", () => {
  it("uses subscriptions prefix for core routes", () => {
    expect(FikashopGatewayPaths.subscriptions).toBe(
      "/subscriptions/api/subscriptions/",
    );
    expect(FikashopGatewayPaths.plans).toBe(
      "/subscriptions/api/subscriptions/plans/",
    );
    expect(FikashopGatewayPaths.changePlan).toBe(
      "/subscriptions/api/subscriptions/change-plan/",
    );
  });

  it("exposes balance and user-balance routes", () => {
    expect(FikashopGatewayPaths.balance).toBe(
      "/subscriptions/api/subscriptions/balance/",
    );
    expect(FikashopGatewayPaths.userBalance).toBe(
      "/subscriptions/api/subscriptions/user-balance/",
    );
  });

  it("builds feature access and bill paths with encoded codes", () => {
    expect(FikashopGatewayPaths.featureAccess("sms_outbound")).toBe(
      "/subscriptions/api/subscriptions/features/sms_outbound/access/",
    );
    expect(FikashopGatewayPaths.featureAccess("partner site")).toBe(
      "/subscriptions/api/subscriptions/features/partner%20site/access/",
    );
    expect(FikashopGatewayPaths.featureBill("partner_site_ai_credits")).toBe(
      "/subscriptions/api/subscriptions/features/partner_site_ai_credits/bill/",
    );
  });

  it("getSubscriptionPlans passes comma-separated tag query", async () => {
    let capturedParams: unknown;
    const client = {
      get: async (_url: string, params?: unknown) => {
        capturedParams = params;
        return { ok: true, data: [] };
      },
    } as unknown as FikashopClient;

    await getSubscriptionPlans(client, { tags: ["enterprise", "featured"] });
    expect(capturedParams).toEqual({ tags: "enterprise,featured" });

    await getSubscriptionPlans(client);
    expect(capturedParams).toBeUndefined();
  });

  it("getSubscriptionPlans passes point and includes", async () => {
    let capturedParams: unknown;
    const client = {
      get: async (_url: string, params?: unknown) => {
        capturedParams = params;
        return { ok: true, data: [] };
      },
    } as unknown as FikashopClient;

    await getSubscriptionPlans(client, {
      point: "39.28,-6.82",
      includes: ["subscribed_plan_cost_id"],
    });
    expect(capturedParams).toEqual({
      point: "39.28,-6.82",
      includes: "subscribed_plan_cost_id",
    });
  });

  it("builds plan detail and usage paths", () => {
    expect(FikashopGatewayPaths.plan("plan-uuid")).toBe(
      "/subscriptions/api/subscriptions/plans/plan-uuid/",
    );
    expect(FikashopGatewayPaths.usageByPlan("plan-uuid")).toBe(
      "/subscriptions/api/subscriptions/usage-by-plan/plan-uuid/",
    );
    expect(FikashopGatewayPaths.usageById("sub-uuid")).toBe(
      "/subscriptions/api/subscriptions/usage-by-id/sub-uuid/",
    );
  });

  it("exposes cancel and reactivate paths", () => {
    expect(FikashopGatewayPaths.cancel).toBe(
      "/subscriptions/api/subscriptions/cancel/",
    );
    expect(FikashopGatewayPaths.reactivate).toBe(
      "/subscriptions/api/subscriptions/reactivate/",
    );
  });

  it("cancelSubscription defaults to at_period_end mode", async () => {
    let capturedUrl: unknown;
    let capturedBody: unknown;
    const client = {
      post: async (url: string, body?: unknown) => {
        capturedUrl = url;
        capturedBody = body;
        return { ok: true, data: {} };
      },
    } as unknown as FikashopClient;

    await cancelSubscription(client, "sub-uuid");
    expect(capturedUrl).toBe("/subscriptions/api/subscriptions/cancel/");
    expect(capturedBody).toEqual({
      subscription_id: "sub-uuid",
      mode: "at_period_end",
    });

    await cancelSubscription(client, "sub-uuid", "immediate");
    expect(capturedBody).toEqual({
      subscription_id: "sub-uuid",
      mode: "immediate",
    });
  });

  it("reactivateSubscription posts subscription_id", async () => {
    let capturedUrl: unknown;
    let capturedBody: unknown;
    const client = {
      post: async (url: string, body?: unknown) => {
        capturedUrl = url;
        capturedBody = body;
        return { ok: true, data: {} };
      },
    } as unknown as FikashopClient;

    await reactivateSubscription(client, "sub-uuid");
    expect(capturedUrl).toBe("/subscriptions/api/subscriptions/reactivate/");
    expect(capturedBody).toEqual({ subscription_id: "sub-uuid" });
  });

  it("checkFeatureAccess passes subscription_id and subscribed_partner query params", async () => {
    let capturedParams: unknown;
    const client = {
      get: async (_url: string, params?: unknown) => {
        capturedParams = params;
        return { ok: true, data: { allowed: true } };
      },
    } as unknown as FikashopClient;

    await checkFeatureAccess(client, "sms_outbound", {
      subscriptionId: "sub-uuid",
      subscribedPartner: "shop-a",
      point: "39.28,-6.82",
    });
    expect(capturedParams).toEqual({
      subscription_id: "sub-uuid",
      subscribed_partner: "shop-a",
      point: "39.28,-6.82",
    });
  });

  it("billFeatureUsage passes subscribed_partner in request params", async () => {
    let capturedParams: unknown;
    const client = {
      post: async (
        _url: string,
        _body: unknown,
        config?: { params?: unknown },
      ) => {
        capturedParams = config?.params;
        return { ok: true, data: { status: "recorded" } };
      },
    } as unknown as FikashopClient;

    await billFeatureUsage(client, "sms_outbound", { subscribedPartner: 42 });
    expect(capturedParams).toEqual({ subscribed_partner: 42 });
  });

  it("getUserBalance maps each identity onto its query param", async () => {
    const captured: unknown[] = [];
    const client = {
      get: async (_url: string, params?: unknown) => {
        captured.push(params);
        return { ok: true, data: {} };
      },
    } as unknown as FikashopClient;

    await getUserBalance(client, { userId: 1187 });
    await getUserBalance(client, { phone: "0712345678" });
    await getUserBalance(client, { email: "customer@example.com" });

    expect(captured).toEqual([
      { user_id: 1187 },
      { phone: "0712345678" },
      { email: "customer@example.com" },
    ]);
  });
});

type CapturedCall = { method: string; url: string; body?: unknown; config?: unknown; params?: unknown };

function recordingClient(responder: (call: CapturedCall) => unknown) {
  const calls: CapturedCall[] = [];
  const record =
    (method: string) =>
    async (url: string, bodyOrParams?: unknown, config?: unknown) => {
      const call: CapturedCall = {
        method,
        url,
        ...(method === "get" || method === "delete"
          ? { params: bodyOrParams }
          : { body: bodyOrParams, config }),
      };
      calls.push(call);
      return responder(call);
    };
  const client = {
    get: record("get"),
    post: record("post"),
    patch: record("patch"),
    delete: record("delete"),
  } as unknown as FikashopClient;
  return { client, calls };
}

describe("gateway wallet + checkout helpers", () => {
  it("listUserPartners and getSubscriptionBalance use admin/balance paths", async () => {
    const { client, calls } = recordingClient(() => ({ ok: true, data: {} }));
    await listUserPartners(client, { page: 1 });
    await getSubscriptionBalance(client);
    expect(calls.map((c) => c.url)).toEqual([
      "/shop/api/admin/partners/",
      "/subscriptions/api/subscriptions/balance/",
    ]);
  });

  it("getDepositPaymentMethods excludes the synthetic wallet method", async () => {
    const { client } = recordingClient(() => ({
      ok: true,
      data: {
        payment_methods: [
          { code: "wallet", name: "Wallet" },
          { code: "mpesa", name: "M-Pesa" },
        ],
      },
    }));
    const { methods } = await getDepositPaymentMethods(client);
    expect(methods.map((m) => m.code)).toEqual(["mpesa"]);
  });

  it("walletDeposit posts deposit payload with Idempotency-Key header", async () => {
    const { client, calls } = recordingClient(() => ({ ok: true, data: {} }));
    await walletDeposit(client, {
      total: "10000.00",
      variant: "mpesa",
      currency: "TZS",
      inputFields: { billing_phone: "+255712345678" },
      idempotencyKey: "dep-key-1",
    });
    expect(calls[0].url).toBe("/subscriptions/api/subscriptions/wallet-deposit/");
    expect(calls[0].body).toEqual({
      total: "10000.00",
      variant: "mpesa",
      currency: "TZS",
      description: "Wallet top up",
      input_fields: { billing_phone: "+255712345678" },
    });
    expect(calls[0].config).toEqual({ headers: { "Idempotency-Key": "dep-key-1" } });
  });

  it("subscribeToPlan sends subscribed_partner/client_reference/metadata + idempotency", async () => {
    const { client, calls } = recordingClient(() => ({ ok: true, data: {} }));
    await subscribeToPlan(client, "pro-monthly", {
      subscribedPartner: "shop-a",
      clientReference: "order-8842",
      metadata: { cart_id: "cart-99" },
      idempotencyKey: "sub-key-1",
    });
    expect(calls[0].url).toBe("/subscriptions/api/subscriptions/");
    expect(calls[0].body).toEqual({
      plan_cost_slug: "pro-monthly",
      subscribed_partner: "shop-a",
      client_reference: "order-8842",
      metadata: { cart_id: "cart-99" },
    });
    expect(calls[0].config).toEqual({ headers: { "Idempotency-Key": "sub-key-1" } });
  });

  it("subscribeToPlan omits empty optional fields", async () => {
    const { client, calls } = recordingClient(() => ({ ok: true, data: {} }));
    await subscribeToPlan(client, "pro-monthly");
    expect(calls[0].body).toEqual({ plan_cost_slug: "pro-monthly" });
    expect(calls[0].config).toEqual({});
  });

  it("changePlan defaults to immediate and passes next_cycle through", async () => {
    const { client, calls } = recordingClient(() => ({ ok: true, data: {} }));
    await changePlan(client, { subscriptionId: "sub-1", targetPlanCostSlug: "pro-yearly" });
    expect(calls[0].body).toEqual({
      subscription_id: "sub-1",
      target_plan_cost_slug: "pro-yearly",
      effective_mode: "immediate",
    });
    await changePlan(client, {
      subscriptionId: "sub-1",
      targetPlanCostSlug: "pro-yearly",
      effectiveMode: "next_cycle",
    });
    expect(calls[1].body).toEqual({
      subscription_id: "sub-1",
      target_plan_cost_slug: "pro-yearly",
      effective_mode: "next_cycle",
    });
  });

  it("listSubscriptions and getPlanOptions build query params", async () => {
    const { client, calls } = recordingClient(() => ({ ok: true, data: {} }));
    await listSubscriptions(client, { tags: ["enterprise", "featured"], point: "39.28,-6.82", page: 2, size: 5 });
    expect(calls[0].params).toEqual({
      tags: "enterprise,featured",
      point: "39.28,-6.82",
      page: 2,
      size: 5,
    });
    await getPlanOptions(client, "sub-uuid", { point: "39.28,-6.82" });
    expect(calls[1].url).toBe("/subscriptions/api/subscriptions/plan-options/");
    expect(calls[1].params).toEqual({ for_subscription: "sub-uuid", point: "39.28,-6.82" });
  });

  it("Checkout B helpers use public invoice + root payments paths", async () => {
    const { client, calls } = recordingClient(() => ({ ok: true, data: {} }));
    await getPublicInvoice(client, "inv-uuid");
    await initiatePublicPay(client, "inv-uuid", "mpesa");
    await capturePayment(client, "pay-ref", { billing_phone: "+255712345678" });
    expect(calls.map((c) => c.url)).toEqual([
      "/invoices/api/public/inv-uuid/",
      "/invoices/api/public/inv-uuid/pay/",
      "/payments/process/pay-ref/",
    ]);
    expect(calls[1].body).toEqual({ payment_method_code: "mpesa" });
    expect(calls[2].body).toEqual({
      action: "capture",
      input_fields: { billing_phone: "+255712345678" },
    });
  });

  it("billFeatureUsage sends Idempotency-Key header and point param", async () => {
    let capturedConfig: unknown;
    let capturedParams: unknown;
    const client = {
      post: async (_url: string, _body: unknown, config?: { headers?: unknown; params?: unknown }) => {
        capturedConfig = config;
        capturedParams = config?.params;
        return { ok: true, data: {} };
      },
    } as unknown as FikashopClient;
    await billFeatureUsage(client, "sms_outbound", {
      quantity: 3,
      point: "39.28,-6.82",
      idempotencyKey: "bill-key-1",
    });
    expect(capturedParams).toEqual({ point: "39.28,-6.82" });
    expect(capturedConfig).toMatchObject({ headers: { "Idempotency-Key": "bill-key-1" } });
  });
});

describe("gateway poll helpers", () => {
  it("pollSubscriptionActive returns the matching active subscription", async () => {
    let attempts = 0;
    const { client } = recordingClient(() => {
      attempts += 1;
      return {
        ok: true,
        data: {
          subscriptions:
            attempts < 2
              ? [{ id: "sub-1", active: false }]
              : [{ id: "sub-1", active: true }],
        },
      };
    });
    const found = await pollSubscriptionActive(client, { subscriptionId: "sub-1", maxAttempts: 3, intervalMs: 0 });
    expect(found?.id).toBe("sub-1");
    expect(attempts).toBe(2);
  });

  it("pollSubscriptionActive returns null after maxAttempts", async () => {
    const { client } = recordingClient(() => ({
      ok: true,
      data: { subscriptions: [{ id: "sub-1", active: false }] },
    }));
    await expect(
      pollSubscriptionActive(client, { maxAttempts: 2, intervalMs: 0 }),
    ).resolves.toBeNull();
  });

  it("waitForWalletCredit returns once balance reaches the target", async () => {
    let attempts = 0;
    const { client } = recordingClient(() => {
      attempts += 1;
      return { ok: true, data: { balance: attempts < 2 ? 100 : 15000 } };
    });
    await expect(
      waitForWalletCredit(client, "10000.00", { maxAttempts: 3, intervalMs: 0 }),
    ).resolves.toBe("15000");
  });

  it("waitForInvoicePaid returns the invoice once paid", async () => {
    let attempts = 0;
    const { client } = recordingClient(() => {
      attempts += 1;
      return { ok: true, data: { uuid: "inv-1", status: attempts < 2 ? "pending" : "paid" } };
    });
    const invoice = await waitForInvoicePaid(client, "inv-1", { maxAttempts: 3, intervalMs: 0 });
    expect(invoice?.status).toBe("paid");
  });
});
