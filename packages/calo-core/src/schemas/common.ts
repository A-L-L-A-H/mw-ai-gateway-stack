import Type from 'typebox';
import { ERROR_CODES, type ErrorCode } from '../errors.ts';
import type { ModelId, TierId } from '../catalog.ts';
import { MODEL_IDS, TIER_IDS } from '../catalog.ts';
import type { PaymentMethod } from '../money.ts';

export const PAYMENT_METHODS = ['qris', 'dana', 'ovo', 'gopay', 'shopeepay', 'va'] as const satisfies readonly PaymentMethod[];

/** TypeBox v1 infers mapped literal unions poorly; Unsafe keeps the TS union intact. */
export const ModelIdSchema = Type.Unsafe<ModelId>({
  anyOf: MODEL_IDS.map((id) => ({ type: 'string', const: id })),
});
export const TierSchema = Type.Unsafe<TierId>({
  anyOf: TIER_IDS.map((id) => ({ type: 'string', const: id })),
});
export const PaymentMethodSchema = Type.Unsafe<PaymentMethod>({
  anyOf: PAYMENT_METHODS.map((id) => ({ type: 'string', const: id })),
});

export const ErrorEnvelopeSchema = Type.Object({
  error: Type.Object({
    code: Type.Unsafe<ErrorCode>({
      anyOf: ERROR_CODES.map((code) => ({ type: 'string', const: code })),
    }),
    message: Type.String(),
    messageKey: Type.String(),
    params: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number(), Type.Boolean()]))),
    requestId: Type.String(),
  }),
}, { additionalProperties: false });

export type ErrorEnvelopeType = Type.Static<typeof ErrorEnvelopeSchema>;
