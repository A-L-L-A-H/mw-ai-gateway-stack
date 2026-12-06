import Type from 'typebox';
import { ModelIdSchema } from './common.ts';

export const FLOW_NODE_TYPES = ['trigger', 'guard', 'router', 'model', 'fallback', 'output'] as const;
export type FlowNodeType = (typeof FLOW_NODE_TYPES)[number];

export const FlowNodeSchema = Type.Object({
  id: Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' }),
  type: Type.Union([
    Type.Literal('trigger'),
    Type.Literal('guard'),
    Type.Literal('router'),
    Type.Literal('model'),
    Type.Literal('fallback'),
    Type.Literal('output'),
  ]),
  label: Type.Optional(Type.String({ maxLength: 128 })),
  config: Type.Object({
    modelId: Type.Optional(ModelIdSchema),
    prompt: Type.Optional(Type.String({ maxLength: 16_000 })),
    threshold: Type.Optional(Type.Integer({ minimum: 0, maximum: 1_000_000 })),
    timeoutMs: Type.Optional(Type.Integer({ minimum: 100, maximum: 120_000 })),
    route: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  }, { additionalProperties: false }),
}, { additionalProperties: false });

export const FlowEdgeSchema = Type.Object({
  id: Type.String({ minLength: 1, maxLength: 128 }),
  source: Type.String({ minLength: 1, maxLength: 64 }),
  target: Type.String({ minLength: 1, maxLength: 64 }),
  label: Type.Optional(Type.String({ maxLength: 64 })),
}, { additionalProperties: false });

export const FlowGraphSchema = Type.Object({
  version: Type.Literal(1),
  name: Type.String({ minLength: 1, maxLength: 128 }),
  nodes: Type.Array(FlowNodeSchema, { minItems: 2, maxItems: 64 }),
  edges: Type.Array(FlowEdgeSchema, { maxItems: 256 }),
}, { additionalProperties: false });

export type FlowNode = Type.Static<typeof FlowNodeSchema>;
export type FlowEdge = Type.Static<typeof FlowEdgeSchema>;
export type FlowGraph = Type.Static<typeof FlowGraphSchema>;
