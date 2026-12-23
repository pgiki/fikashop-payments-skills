import { describe, expect, it } from 'vitest';
import {
  formatGatewayFailure,
  formatSubscriptionFailure,
  formatWalletFailure,
  isFieldValidationError,
  isIdempotencyConflict,
  normalizeApiError,
  trimMessage,
} from '../../packages/ts/src/errors';

describe('errors', () => {
  it('trimMessage truncates long strings', () => {
    expect(trimMessage('a'.repeat(300), 10)).toBe(`${'a'.repeat(10)}…`);
  });

  it('formatWalletFailure handles network error', () => {
    const msg = formatWalletFailure({ problem: 'NETWORK_ERROR', status: null, data: null } as never);
    expect(msg).toContain('Cannot reach wallet service');
  });

  it('formatWalletFailure parses DRF detail', () => {
    const msg = formatWalletFailure({
      problem: 'CLIENT_ERROR',
      status: 400,
      data: { detail: 'Invalid amount' },
    } as never);
    expect(msg).toContain('Invalid amount');
  });

  it('formatGatewayFailure routes 402 to subscription formatter', () => {
    const msg = formatGatewayFailure({
      problem: 'CLIENT_ERROR',
      status: 402,
      data: { detail: 'Insufficient wallet balance' },
    } as never);
    expect(msg).toContain('Insufficient wallet');
  });

  it('formatSubscriptionFailure warns about admin token on 403', () => {
    const msg = formatSubscriptionFailure({
      problem: 'CLIENT_ERROR',
      status: 403,
      data: { detail: 'Forbidden' },
    } as never);
    expect(msg.toLowerCase()).toContain('token');
  });

  it('normalizeApiError parses canonical envelope', () => {
    const err = normalizeApiError({
      problem: 'CLIENT_ERROR',
      status: 400,
      data: {
        error: {
          code: 'invalid_input',
          type: 'validation_error',
          detail: 'Bad phone',
          field_errors: { 'input_fields.billing_phone': ['Invalid format'] },
          meta: { provider: 'mpesa' },
          request_id: 'req_1',
        },
      },
    } as never);
    expect(err.code).toBe('invalid_input');
    expect(err.type).toBe('validation_error');
    expect(err.detail).toContain('Bad phone');
    expect(err.fieldErrors['input_fields.billing_phone']).toEqual(['Invalid format']);
    expect(err.meta?.provider).toBe('mpesa');
    expect(err.requestId).toBe('req_1');
  });

  it('normalizeApiError parses legacy DRF field errors', () => {
    const err = normalizeApiError({
      problem: 'CLIENT_ERROR',
      status: 400,
      data: { billing_phone: ['This field is required.'] },
    } as never);
    expect(err.fieldErrors.billing_phone).toEqual(['This field is required.']);
    expect(isFieldValidationError(err)).toBe(true);
  });

  it('detects idempotency conflict', () => {
    const err = normalizeApiError({ problem: 'CLIENT_ERROR', status: 425, data: { detail: 'in flight' } } as never);
    expect(isIdempotencyConflict(err)).toBe(true);
  });
});
