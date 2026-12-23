import type { PaymentFormValues, PaymentInputField, PaymentMethod } from './types.js';

// Keep in sync with contracts/status-map.json (validated in tests/ts/status-map.test.ts).
export const SUCCESS_STATUSES = new Set([
  'confirmed',
  'success',
  'settled',
  'paid',
  'completed',
  'succeeded',
]);
export const PENDING_STATUSES = new Set(['waiting', 'pending', 'processing', 'preauth']);

export type NormalizedWebhookStatus = 'paid' | 'pending' | 'failed';

export const WEBHOOK_STATUS_MAP: Record<string, NormalizedWebhookStatus> = {
  open: 'pending',
  pending: 'pending',
  processing: 'pending',
  unpaid: 'pending',
  preauth: 'pending',
  paid: 'paid',
  settled: 'paid',
  succeeded: 'paid',
  success: 'paid',
  completed: 'paid',
  confirmed: 'paid',
  failed: 'failed',
  failure: 'failed',
  error: 'failed',
  declined: 'failed',
  canceled: 'failed',
  cancelled: 'failed',
  void: 'failed',
  voided: 'failed',
};

export function normalizeWebhookStatus(value: unknown): NormalizedWebhookStatus | null {
  return WEBHOOK_STATUS_MAP[normalizeStatus(value)] ?? null;
}

export function normalizeStatus(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

export function isRedirectStatus(value: unknown): boolean {
  return normalizeStatus(value) === 'redirect';
}

export function filterDepositMethods(methods: PaymentMethod[]): PaymentMethod[] {
  return methods.filter((m) => m.code !== 'wallet');
}

/** Normalize balance vs capture field shapes to canonical PaymentInputField. */
export function getInputFieldsForMethod(method: PaymentMethod | null | undefined): PaymentInputField[] {
  const raw = method?.input_fields ?? [];
  return raw.map((f) => {
    const code = (f.code || f.name || '').trim();
    return {
      code,
      label: f.label || code,
      type: f.type || 'text',
      is_required: Boolean(f.is_required ?? f.required),
      help_text: f.help_text ?? null,
      default_value: f.default_value,
      schema: f.schema ?? null,
    };
  });
}

export function defaultFieldValues(fields: PaymentInputField[]): PaymentFormValues {
  const out: PaymentFormValues = {};
  for (const f of fields) {
    const t = normalizeStatus(f.type);
    if (t === 'boolean' || t === 'checkbox') {
      out[f.code] = f.default_value === true || f.default_value === 'true';
    } else {
      out[f.code] =
        f.default_value != null && f.default_value !== '' ? String(f.default_value) : '';
    }
  }
  return out;
}

export type FieldValidationError = { code: string; message: string };

function asNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function validateFieldValues(
  fields: PaymentInputField[],
  values: PaymentFormValues,
): FieldValidationError[] {
  const errors: FieldValidationError[] = [];
  for (const f of fields) {
    const t = normalizeStatus(f.type);
    const label = f.label || f.code;
    if (t === 'boolean' || t === 'checkbox') {
      if (f.is_required && values[f.code] !== true) {
        errors.push({ code: f.code, message: `${label} is required` });
      }
      continue;
    }
    const v = values[f.code];
    const str = v == null ? '' : String(v).trim();
    if (f.is_required && !str) {
      errors.push({ code: f.code, message: `${label} is required` });
      continue;
    }
    if (!str) continue;

    const schema = f.schema && typeof f.schema === 'object' ? (f.schema as Record<string, unknown>) : null;
    if (schema && typeof schema.pattern === 'string') {
      try {
        const re = new RegExp(schema.pattern);
        if (!re.test(str)) {
          errors.push({ code: f.code, message: `${label} format is invalid` });
        }
      } catch {
        // ignore invalid schema.pattern in API payload
      }
    }
    const minLen = asNumber(schema?.min_length ?? schema?.minLength);
    if (minLen != null && str.length < minLen) {
      errors.push({ code: f.code, message: `${label} must be at least ${minLen} characters` });
    }
    const maxLen = asNumber(schema?.max_length ?? schema?.maxLength);
    if (maxLen != null && str.length > maxLen) {
      errors.push({ code: f.code, message: `${label} must be at most ${maxLen} characters` });
    }
    const enumValues = Array.isArray(schema?.enum) ? (schema?.enum as unknown[]) : null;
    if (enumValues && !enumValues.map(String).includes(str)) {
      errors.push({ code: f.code, message: `${label} must be one of the allowed values` });
    }
    if (t === 'integer' || t === 'float' || t === 'decimal') {
      const n = asNumber(v);
      if (n == null) {
        errors.push({ code: f.code, message: `${label} must be a number` });
        continue;
      }
      if (t === 'integer' && !Number.isInteger(n)) {
        errors.push({ code: f.code, message: `${label} must be an integer` });
      }
      const min = asNumber(schema?.min ?? schema?.minimum);
      if (min != null && n < min) errors.push({ code: f.code, message: `${label} must be at least ${min}` });
      const max = asNumber(schema?.max ?? schema?.maximum);
      if (max != null && n > max) errors.push({ code: f.code, message: `${label} must be at most ${max}` });
    }
  }
  return errors;
}

export function buildCapturePayload(inputFields: PaymentFormValues): {
  action: 'capture';
  input_fields: PaymentFormValues;
} {
  return { action: 'capture', input_fields: inputFields };
}

export function buildDepositPayload(input: {
  total: string;
  variant: string;
  currency: string;
  description?: string;
  inputFields?: PaymentFormValues;
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    total: input.total,
    variant: input.variant,
    currency: input.currency,
    description: input.description ?? 'Wallet top up',
  };
  if (input.inputFields && Object.keys(input.inputFields).length > 0) {
    payload.input_fields = input.inputFields;
  }
  return payload;
}

export function parseInvoiceList(data: unknown): import('./types.js').InvoiceListCardItem[] {
  if (!data || typeof data !== 'object') return [];
  const d = data as { results?: import('./types.js').InvoiceListCardItem[] };
  if (Array.isArray(d.results)) return d.results;
  if (Array.isArray(data)) return data as import('./types.js').InvoiceListCardItem[];
  return [];
}
