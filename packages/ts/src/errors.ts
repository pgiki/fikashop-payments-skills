import type { ApiResponse } from 'apisauce';

export type GatewayFailureContext = 'wallet' | 'subscription' | 'auto';

export type NormalizedApiError = {
  status?: number;
  problem?: string;
  /** Machine-readable code when provided by API (or inferred). */
  code?: string;
  /** Coarse category when provided by API (or inferred). */
  type?: string;
  /** Human-readable summary. */
  detail: string;
  /** Field-level validation errors (e.g. { "input_fields.billing_phone": ["..."] }). */
  fieldErrors: Record<string, string[]>;
  /** Provider/extra metadata when present. */
  meta?: Record<string, unknown>;
  /** Request id/correlation id when present. */
  requestId?: string;
  /** Original response payload. */
  raw: unknown;
};

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function toStringArray(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)));
  if (v == null) return [];
  return [JSON.stringify(v)];
}

function parseFieldErrors(data: unknown): Record<string, string[]> {
  const d = asRecord(data);
  if (!d) return {};
  // Canonical envelope: { error: { field_errors: {...} } }
  const err = asRecord(d.error);
  const fromEnvelope = asRecord(err?.field_errors);
  if (fromEnvelope) {
    return Object.fromEntries(Object.entries(fromEnvelope).map(([k, v]) => [k, toStringArray(v)]));
  }
  // Legacy DRF: { field: ["msg"] , detail: "..." }
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(d)) {
    if (['detail', 'message', 'code', 'status', 'meta', 'error', 'request_id'].includes(k)) continue;
    if (Array.isArray(v) || typeof v === 'string') out[k] = toStringArray(v);
  }
  return out;
}

function parseDrfDetail(data: unknown): string {
  if (data == null) return '';
  if (typeof data === 'string') return data.trim().slice(0, 300);
  const d = asRecord(data);
  if (!d) return '';
  const err = asRecord(d.error);
  const detail = err?.detail ?? d.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
      .join(' ')
      .slice(0, 300);
  }
  const message = err?.message ?? d.message;
  if (typeof message === 'string') return message;
  // Fall back to field errors summary
  const fieldErrors = parseFieldErrors(data);
  const entries = Object.entries(fieldErrors);
  if (entries.length > 0) {
    return entries
      .slice(0, 3)
      .map(([k, v]) => `${k}: ${v[0]}`)
      .join('; ')
      .slice(0, 300);
  }
  return '';
}

/** Normalize legacy and canonical API error payloads into one shape. */
export function normalizeApiError(resp: ApiResponse<unknown>): NormalizedApiError {
  const data = resp.data;
  const d = asRecord(data);
  const err = asRecord(d?.error);
  const detail = parseDrfDetail(data) || `Request failed${resp.status != null ? ` (${resp.status})` : ''}.`;
  const codeRaw = err?.code ?? d?.code;
  const typeRaw = err?.type ?? d?.type;
  const meta = asRecord(err?.meta) ?? asRecord(d?.meta) ?? undefined;
  const requestIdRaw = err?.request_id ?? d?.request_id ?? resp.headers?.['x-request-id'];
  return {
    status: resp.status,
    problem: resp.problem || undefined,
    code: typeof codeRaw === 'string' ? codeRaw : undefined,
    type: typeof typeRaw === 'string' ? typeRaw : undefined,
    detail: trimMessage(detail),
    fieldErrors: parseFieldErrors(data),
    meta,
    requestId: typeof requestIdRaw === 'string' ? requestIdRaw : undefined,
    raw: data,
  };
}

export function isIdempotencyConflict(error: NormalizedApiError | ApiResponse<unknown>): boolean {
  const e = 'fieldErrors' in error ? error : normalizeApiError(error as ApiResponse<unknown>);
  return e.status === 425 || e.code === 'idempotency_conflict';
}

export function isFieldValidationError(error: NormalizedApiError | ApiResponse<unknown>): boolean {
  const e = 'fieldErrors' in error ? error : normalizeApiError(error as ApiResponse<unknown>);
  return Object.keys(e.fieldErrors).length > 0;
}

export function trimMessage(s: string, max = 280): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max)}…`;
}

export function formatWalletFailure(resp: ApiResponse<unknown>): string {
  const problem = resp.problem;
  if (problem === 'NETWORK_ERROR') {
    return 'Cannot reach wallet service. Check your network and that your profile includes wallet billing settings.';
  }
  if (problem === 'TIMEOUT_ERROR') return 'Request timed out.';
  if (problem === 'CONNECTION_ERROR') return 'Connection error while contacting wallet service.';
  const detail = parseDrfDetail(resp.data);
  const status = resp.status;
  if (status === 401 || status === 403) {
    return trimMessage(`${detail || 'Wallet service rejected your session.'} Try signing out and back in.`);
  }
  if (status === 404) {
    return trimMessage(detail || 'Wallet API path was not found on this server.');
  }
  return trimMessage(detail || `Request failed${status != null ? ` (${status})` : ''}.`);
}

export function formatSubscriptionFailure(resp: ApiResponse<unknown>): string {
  const problem = resp.problem;
  if (problem === 'NETWORK_ERROR') {
    return 'Cannot reach subscription service. Check network and partner scope (X-Partner-Id).';
  }
  if (problem === 'TIMEOUT_ERROR') return 'Subscription request timed out.';
  const detail = parseDrfDetail(resp.data);
  const status = resp.status;
  if (status === 401 || status === 403) {
    return trimMessage(`${detail || 'Session rejected.'} Use end-user OIDC token, not admin token.`);
  }
  if (status === 402) {
    return trimMessage(detail || 'Insufficient wallet balance for this subscription action.');
  }
  return trimMessage(detail || `Subscription request failed${status != null ? ` (${status})` : ''}.`);
}

/** Pick wallet vs subscription formatter; use after any gateway helper returns `!resp.ok`. */
export function formatGatewayFailure(
  resp: ApiResponse<unknown>,
  context: GatewayFailureContext = 'auto',
): string {
  const status = resp.status;
  const data = resp.data;
  const featureCode =
    data && typeof data === 'object' ? (data as Record<string, unknown>).feature_code : undefined;

  if (context === 'subscription' || status === 402 || featureCode != null) {
    return formatSubscriptionFailure(resp);
  }
  if (context === 'wallet') {
    return formatWalletFailure(resp);
  }
  if (status === 429 || status === 403 || status === 401) {
    return formatSubscriptionFailure(resp);
  }
  return formatWalletFailure(resp);
}
