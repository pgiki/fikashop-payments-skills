import { describe, expect, it } from 'vitest';
import {
  AdminSubscriptionPaths,
  createAdminPlanCost,
  createAdminPlanFeature,
  createAdminSubscriptionPlan,
  deleteAdminPlanCost,
  deleteAdminPlanFeature,
  deleteAdminSubscriptionPlan,
  listAdminSubscriptionPlans,
  updateAdminPlanCost,
  updateAdminPlanFeature,
  updateAdminSubscriptionPlan,
} from '../../packages/ts/src/admin-subscriptions';
import type { FikashopClient } from '../../packages/ts/src/client';

describe('admin-subscriptions paths', () => {
  it('uses shop admin prefix for catalog routes', () => {
    expect(AdminSubscriptionPaths.plans).toBe('/shop/api/admin/subscription-plans/');
    expect(AdminSubscriptionPaths.planCost('abc')).toBe('/shop/api/admin/plan-costs/abc/');
    expect(AdminSubscriptionPaths.planFeature('pf-1')).toBe('/shop/api/admin/plan-features/pf-1/');
  });

  it('encodes plan id in nested routes', () => {
    expect(AdminSubscriptionPaths.plan('plan/id')).toBe(
      '/shop/api/admin/subscription-plans/plan%2Fid/',
    );
    expect(AdminSubscriptionPaths.planCosts('uuid-here')).toBe(
      '/shop/api/admin/subscription-plans/uuid-here/costs/',
    );
    expect(AdminSubscriptionPaths.planFeatures('uuid-here')).toBe(
      '/shop/api/admin/subscription-plans/uuid-here/features/',
    );
  });
});

describe('admin catalog CRUD helpers', () => {
  type CapturedCall = { method: string; url: string; body?: unknown; params?: unknown };

  function recordingClient() {
    const calls: CapturedCall[] = [];
    const record =
      (method: string) =>
      async (url: string, bodyOrParams?: unknown) => {
        calls.push({
          method,
          url,
          ...(method === 'get' || method === 'delete'
            ? { params: bodyOrParams }
            : { body: bodyOrParams }),
        });
        return { ok: true, data: {} };
      };
    const client = {
      get: record('get'),
      post: record('post'),
      patch: record('patch'),
      delete: record('delete'),
    } as unknown as FikashopClient;
    return { client, calls };
  }

  it('lists and creates plans on the collection route', async () => {
    const { client, calls } = recordingClient();
    await listAdminSubscriptionPlans(client, { page: 1 });
    await createAdminSubscriptionPlan(client, { slug: 'pro', plan_name: 'Pro' } as never);
    expect(calls[0]).toMatchObject({
      method: 'get',
      url: '/shop/api/admin/subscription-plans/',
      params: { page: 1 },
    });
    expect(calls[1]).toMatchObject({
      method: 'post',
      url: '/shop/api/admin/subscription-plans/',
      body: { slug: 'pro', plan_name: 'Pro' },
    });
  });

  it('updates and deletes a plan on the detail route', async () => {
    const { client, calls } = recordingClient();
    await updateAdminSubscriptionPlan(client, 'plan-1', { plan_name: 'Pro 2' } as never);
    await deleteAdminSubscriptionPlan(client, 'plan-1');
    expect(calls[0]).toMatchObject({
      method: 'patch',
      url: '/shop/api/admin/subscription-plans/plan-1/',
      body: { plan_name: 'Pro 2' },
    });
    expect(calls[1]).toMatchObject({
      method: 'delete',
      url: '/shop/api/admin/subscription-plans/plan-1/',
    });
  });

  it('creates nested costs/features and updates/deletes rows by id', async () => {
    const { client, calls } = recordingClient();
    await createAdminPlanCost(client, 'plan-1', { slug: 'pro-monthly' } as never);
    await createAdminPlanFeature(client, 'plan-1', { code: 'sms_outbound' } as never);
    await updateAdminPlanCost(client, 'cost-1', { cost: '16000.0000' } as never);
    await updateAdminPlanFeature(client, 'feat-1', { quota: 500 } as never);
    await deleteAdminPlanCost(client, 'cost-1');
    await deleteAdminPlanFeature(client, 'feat-1');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'post /shop/api/admin/subscription-plans/plan-1/costs/',
      'post /shop/api/admin/subscription-plans/plan-1/features/',
      'patch /shop/api/admin/plan-costs/cost-1/',
      'patch /shop/api/admin/plan-features/feat-1/',
      'delete /shop/api/admin/plan-costs/cost-1/',
      'delete /shop/api/admin/plan-features/feat-1/',
    ]);
    expect(calls[2].body).toEqual({ cost: '16000.0000' });
  });
});
