import Type from 'typebox';
import { ModelIdSchema, PaymentMethodSchema, TierSchema } from './common.ts';
import { FlowGraphSchema } from './flow.ts';

export const AuthRegisterSchema = Type.Object({
  email: Type.String({ format: 'email', maxLength: 254 }),
  password: Type.String({ minLength: 8, maxLength: 256 }),
  language: Type.Optional(Type.Union([Type.Literal('id'), Type.Literal('en')])),
  name: Type.Optional(Type.String({ maxLength: 128 })),
}, { additionalProperties: false });

export const AuthLoginSchema = Type.Object({
  email: Type.String({ format: 'email', maxLength: 254 }),
  password: Type.String({ minLength: 1, maxLength: 256 }),
}, { additionalProperties: false });

export const ApiKeySummarySchema = Type.Object({
  id: Type.String(),
  label: Type.String(),
  prefix: Type.String(),
  createdAt: Type.String({ format: 'date-time' }),
  lastUsedAt: Type.Optional(Type.String({ format: 'date-time' })),
  revokedAt: Type.Optional(Type.String({ format: 'date-time' })),
});

export const ApiKeyCreateSchema = Type.Object({
  label: Type.String({ minLength: 1, maxLength: 64 }),
  scope: Type.Optional(Type.Union([Type.Literal('full'), Type.Literal('chat'), Type.Literal('billing')])),
}, { additionalProperties: false });

export const TopupRequestSchema = Type.Object({
  amountIdr: Type.Integer({ minimum: 10_000, maximum: 100_000_000 }),
  method: PaymentMethodSchema,
}, { additionalProperties: false });

export const TopupResponseSchema = Type.Object({
  invoiceId: Type.String(),
  status: Type.Union([Type.Literal('PENDING'), Type.Literal('PAID'), Type.Literal('EXPIRED')]),
  amountIdr: Type.Integer({ minimum: 0 }),
  netCreditedIdr: Type.Integer({ minimum: 0 }),
  feePassedToCustomerIdr: Type.Integer({ minimum: 0 }),
  checkoutUrl: Type.Optional(Type.String()),
});

export const AdminModelRouteUpdateSchema = Type.Object({
  modelId: ModelIdSchema,
  primaryRoute: Type.String({ minLength: 1, maxLength: 256 }),
  fallbackRoutes: Type.Array(Type.String({ minLength: 1, maxLength: 256 }), { maxItems: 8 }),
  retailInputMicroIdrPerMillion: Type.String({ pattern: '^[0-9]+$' }),
  retailOutputMicroIdrPerMillion: Type.String({ pattern: '^[0-9]+$' }),
  cogsInputMicroIdrPerMillion: Type.String({ pattern: '^[0-9]+$' }),
  cogsOutputMicroIdrPerMillion: Type.String({ pattern: '^[0-9]+$' }),
  enabled: Type.Boolean(),
}, { additionalProperties: false });

export const AdminEngineConfigUpdateSchema = Type.Object({
  engineBaseUrl: Type.String({ format: 'uri', maxLength: 512 }),
  timeoutMs: Type.Integer({ minimum: 100, maximum: 120_000 }),
  maxRetries: Type.Integer({ minimum: 0, maximum: 5 }),
}, { additionalProperties: false });

export const AdminEngineTestResponseSchema = Type.Object({
  reachable: Type.Boolean(),
  latencyMs: Type.Integer({ minimum: 0 }),
  status: Type.String({ maxLength: 64 }),
});

export const AdminEngineStatusResponseSchema = Type.Object({
  configured: Type.Boolean(),
  healthy: Type.Boolean(),
  latencyMs: Type.Optional(Type.Integer({ minimum: 0 })),
  routes: Type.Array(Type.Object({
    modelId: ModelIdSchema,
    enabled: Type.Boolean(),
    primaryRoute: Type.String(),
  })),
});

export const MarginReportResponseSchema = Type.Object({
  generatedAt: Type.String({ format: 'date-time' }),
  totalEscrowMicroIdr: Type.String({ pattern: '^[0-9]+$' }),
  grossRevenueMicroIdr: Type.String({ pattern: '^[0-9]+$' }),
  upstreamCostMicroIdr: Type.String({ pattern: '^[0-9]+$' }),
  models: Type.Array(Type.Object({
    modelId: ModelIdSchema,
    revenueMicroIdr: Type.String({ pattern: '^[0-9]+$' }),
    cogsMicroIdr: Type.String({ pattern: '^[0-9]+$' }),
    marginPercent: Type.Number({ minimum: -1000, maximum: 100 }),
  })),
  daily: Type.Array(Type.Object({
    day: Type.String({ format: 'date-time' }),
    revenueMicroIdr: Type.String({ pattern: '^[0-9]+$' }),
    cogsMicroIdr: Type.String({ pattern: '^[0-9]+$' }),
  })),
});

export const FlowCreateSchema = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 128 }),
  graph: FlowGraphSchema,
}, { additionalProperties: false });

export const FlowSummarySchema = Type.Object({
  id: Type.String(),
  name: Type.String(),
  version: Type.Integer({ minimum: 1 }),
  updatedAt: Type.String({ format: 'date-time' }),
  nodeCount: Type.Integer({ minimum: 0 }),
});

export const TierSchemaResponse = Type.Object({
  tier: TierSchema,
  rpm: Type.Integer({ minimum: 0 }),
  maxKeys: Type.Integer({ minimum: 0 }),
  maxFlows: Type.Integer({ minimum: 0 }),
  tierMaxTokens: Type.Integer({ minimum: 0 }),
});

export type AuthRegister = Type.Static<typeof AuthRegisterSchema>;
export type AuthLogin = Type.Static<typeof AuthLoginSchema>;
export type ApiKeySummary = Type.Static<typeof ApiKeySummarySchema>;
export type ApiKeyCreate = Type.Static<typeof ApiKeyCreateSchema>;
export type TopupRequest = Type.Static<typeof TopupRequestSchema>;
export type TopupResponse = Type.Static<typeof TopupResponseSchema>;
export type AdminModelRouteUpdate = Type.Static<typeof AdminModelRouteUpdateSchema>;
export type AdminEngineConfigUpdate = Type.Static<typeof AdminEngineConfigUpdateSchema>;
export type AdminEngineTestResponse = Type.Static<typeof AdminEngineTestResponseSchema>;
export type AdminEngineStatusResponse = Type.Static<typeof AdminEngineStatusResponseSchema>;
export type MarginReportResponse = Type.Static<typeof MarginReportResponseSchema>;
export type FlowCreate = Type.Static<typeof FlowCreateSchema>;
export type FlowSummary = Type.Static<typeof FlowSummarySchema>;
