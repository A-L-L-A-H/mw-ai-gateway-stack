export const ERROR_CODES = [
  'AUTH_INVALID_KEY',
  'AUTH_UNAUTHORIZED',
  'AUTH_FORBIDDEN',
  'AUTH_BOOTSTRAP_LOCKED',
  'AUTH_BOOTSTRAP_DISABLED',
  'INSUFFICIENT_BALANCE',
  'QUOTA_EXCEEDED',
  'RATE_LIMITED',
  'VALIDATION_ERROR',
  'FLOW_INVALID',
  'FLOW_NOT_FOUND',
  'BILLING_INVALID_AMOUNT',
  'BILLING_INVOICE_NOT_FOUND',
  'BILLING_WEBHOOK_INVALID',
  'UPSTREAM_NOT_CONFIGURED',
  'UPSTREAM_UNAVAILABLE',
  'UPSTREAM_TIMEOUT',
  'UPSTREAM_RATE_LIMITED',
  'MW_PAY_ERROR',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorEnvelope {
  readonly error: {
    readonly code: ErrorCode;
    readonly message: string;
    readonly messageKey: string;
    readonly params?: Record<string, string | number | boolean>;
    readonly requestId: string;
  };
}

export interface BuildErrorEnvelopeInput {
  code: ErrorCode;
  message: string;
  messageKey: string;
  requestId: string;
  params?: Record<string, string | number | boolean>;
}

/** One shared error shape for every CALO surface. No vendor strings belong here. */
export function buildErrorEnvelope(input: BuildErrorEnvelopeInput): ErrorEnvelope {
  return {
    error: {
      code: input.code,
      message: input.message,
      messageKey: input.messageKey,
      ...(input.params ? { params: input.params } : {}),
      requestId: input.requestId,
    },
  };
}
