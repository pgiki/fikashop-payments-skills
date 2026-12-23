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
/** Normalize legacy and canonical API error payloads into one shape. */
export declare function normalizeApiError(resp: ApiResponse<unknown>): NormalizedApiError;
export declare function isIdempotencyConflict(error: NormalizedApiError | ApiResponse<unknown>): boolean;
export declare function isFieldValidationError(error: NormalizedApiError | ApiResponse<unknown>): boolean;
export declare function trimMessage(s: string, max?: number): string;
export declare function formatWalletFailure(resp: ApiResponse<unknown>): string;
export declare function formatSubscriptionFailure(resp: ApiResponse<unknown>): string;
/** Pick wallet vs subscription formatter; use after any gateway helper returns `!resp.ok`. */
export declare function formatGatewayFailure(resp: ApiResponse<unknown>, context?: GatewayFailureContext): string;
//# sourceMappingURL=errors.d.ts.map