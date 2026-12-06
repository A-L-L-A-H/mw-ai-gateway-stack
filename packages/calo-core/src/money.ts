import { CALO_MODELS, type ModelId } from './catalog.ts';

/** 1 IDR = 1_000_000 micro-IDR. All internal ledger math is integer BigInt. */
export const MICRO_PER_IDR = 1_000_000n;

export type PaymentMethod = 'qris' | 'dana' | 'ovo' | 'gopay' | 'shopeepay' | 'va';

export class CaloValidationError extends Error {
  override readonly name = 'CaloValidationError';
  constructor(message: string) {
    super(message);
  }
}

export function idrToMicro(idr: number | bigint): bigint {
  if (typeof idr === 'number' && !Number.isSafeInteger(idr)) {
    throw new CaloValidationError('IDR amount must be a safe integer');
  }
  return BigInt(idr) * MICRO_PER_IDR;
}

export function microToIdrFloor(micro: bigint): bigint {
  if (typeof micro !== 'bigint') {
    throw new CaloValidationError('micro-IDR amount must be a bigint');
  }
  return micro / MICRO_PER_IDR;
}

/** Cost in micro-IDR for a token count, rounded up so CALO never under-charges. */
export function calculateTokenCostMicro(
  modelId: ModelId,
  inputTokens: number,
  outputTokens: number,
): bigint {
  const model = CALO_MODELS[modelId];
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 0 ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 0) {
    throw new CaloValidationError('Token counts must be non-negative safe integers');
  }
  const inputMicro = (model.retailInputMicroIdrPerMillion * BigInt(inputTokens) + 999_999n) / 1_000_000n;
  const outputMicro = (model.retailOutputMicroIdrPerMillion * BigInt(outputTokens) + 999_999n) / 1_000_000n;
  return inputMicro + outputMicro;
}

/**
 * Conservative pre-authorization hold in micro-IDR: charge the full output
 * allowance at the output rate, so a streaming request cannot outrun its budget.
 * maxTokens is bounded by the model's default completion limit.
 */
export function calculatePreauthMicroIdr(modelId: ModelId, maxTokens?: number): bigint {
  const model = CALO_MODELS[modelId];
  const requested = maxTokens ?? model.defaultMaxCompletionTokens;
  if (!Number.isSafeInteger(requested) || requested < 1) {
    throw new CaloValidationError('maxTokens must be a positive safe integer');
  }
  const bounded = Math.min(requested, model.defaultMaxCompletionTokens);
  return (model.retailOutputMicroIdrPerMillion * BigInt(bounded) + 999_999n) / 1_000_000n;
}

export function formatIdr(idr: number | bigint): string {
  if (typeof idr === 'number' && !Number.isSafeInteger(idr)) {
    throw new CaloValidationError('IDR amount must be a safe integer');
  }
  const digits = BigInt(idr).toString();
  let grouped = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) grouped += '.';
    grouped += digits[i];
  }
  return `Rp ${grouped}`;
}

export interface TopupBreakdown {
  readonly amountIdr: number;
  readonly method: PaymentMethod;
  /** Merchant Discount Rate, in micro-IDR of one IDR (e.g. 0.7% = 7_000n). */
  readonly mdrMicroPerIdr: bigint;
  /** True MDR cost carried by CALO, in whole IDR (rounded up). */
  readonly mdrCostIdr: number;
  /** MDR explicitly passed to the customer, in whole IDR. */
  readonly feePassedToCustomerIdr: number;
  /** What actually enters the customer's Rupiah wallet. */
  readonly netCreditedIdr: number;
}

const PAYMENT_RULES: Record<PaymentMethod, {
  minIdr: number;
  mdrMicroPerIdr: bigint;
  flatFeeIdr: number;
  flatFeePassThroughBelow: number;
}> = {
  qris: { minIdr: 10_000, mdrMicroPerIdr: 7_000n, flatFeeIdr: 0, flatFeePassThroughBelow: 0 },
  dana: { minIdr: 15_000, mdrMicroPerIdr: 16_700n, flatFeeIdr: 0, flatFeePassThroughBelow: 0 },
  ovo: { minIdr: 15_000, mdrMicroPerIdr: 16_700n, flatFeeIdr: 0, flatFeePassThroughBelow: 0 },
  gopay: { minIdr: 15_000, mdrMicroPerIdr: 20_000n, flatFeeIdr: 0, flatFeePassThroughBelow: 0 },
  shopeepay: { minIdr: 15_000, mdrMicroPerIdr: 20_000n, flatFeeIdr: 0, flatFeePassThroughBelow: 0 },
  va: { minIdr: 50_000, mdrMicroPerIdr: 0n, flatFeeIdr: 4_440, flatFeePassThroughBelow: 100_000 },
};

/**
 * QRIS MDR is absorbed by CALO; e-wallet MDR is likewise part of the retail deal
 * (net credit equals paid amount). Virtual Account passes its flat Rp 4.440 fee
 * to the customer below Rp 100.000, as required by the product spec.
 */
export function calculateTopupBreakdown(amountIdr: number, method: PaymentMethod): TopupBreakdown {
  if (!Number.isSafeInteger(amountIdr)) {
    throw new CaloValidationError('Top-up amount must be an integer number of Rupiah');
  }
  const rule = PAYMENT_RULES[method];
  if (!rule) {
    throw new CaloValidationError('Unknown payment method');
  }
  if (amountIdr < rule.minIdr) {
    throw new CaloValidationError(`Minimum top-up for ${method} is ${formatIdr(rule.minIdr)}`);
  }

  const mdrCostIdr = rule.flatFeeIdr ||
    Number((BigInt(amountIdr) * rule.mdrMicroPerIdr + MICRO_PER_IDR - 1n) / MICRO_PER_IDR);
  const feePassedToCustomerIdr = method === 'va' && amountIdr < rule.flatFeePassThroughBelow
    ? rule.flatFeeIdr
    : 0;

  return {
    amountIdr,
    method,
    mdrMicroPerIdr: rule.mdrMicroPerIdr,
    mdrCostIdr,
    feePassedToCustomerIdr,
    netCreditedIdr: amountIdr - feePassedToCustomerIdr,
  };
}
