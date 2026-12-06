import Type from 'typebox';
import { CALO_MODELS, MODEL_IDS } from '../catalog.ts';
import { ModelIdSchema } from './common.ts';

const MAX_CONTEXT = Math.max(...Object.values(CALO_MODELS).map((m) => m.maxContextTokens));
const MAX_COMPLETION = Math.max(...Object.values(CALO_MODELS).map((m) => m.defaultMaxCompletionTokens));

export const ChatMessageSchema = Type.Object({
  role: Type.Union([Type.Literal('system'), Type.Literal('user'), Type.Literal('assistant'), Type.Literal('tool')]),
  content: Type.Union([Type.String({ maxLength: MAX_CONTEXT * 4 }), Type.Null()]),
  name: Type.Optional(Type.String({ maxLength: 64 })),
  tool_call_id: Type.Optional(Type.String({ maxLength: 128 })),
}, { additionalProperties: false });

export const ChatCompletionRequestSchema = Type.Object({
  model: Type.Union([ModelIdSchema, Type.String({ pattern: '^flow:[a-zA-Z0-9_-]{1,64}$' })]),
  messages: Type.Array(ChatMessageSchema, { minItems: 1, maxItems: 256 }),
  temperature: Type.Optional(Type.Number({ minimum: 0, maximum: 2 })),
  top_p: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
  n: Type.Optional(Type.Integer({ minimum: 1, maximum: 8 })),
  stream: Type.Optional(Type.Boolean()),
  stop: Type.Optional(Type.Union([Type.String({ maxLength: 128 }), Type.Array(Type.String({ maxLength: 128 }), { maxItems: 8 })])),
  max_tokens: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_COMPLETION })),
  max_completion_tokens: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_COMPLETION })),
  presence_penalty: Type.Optional(Type.Number({ minimum: -2, maximum: 2 })),
  frequency_penalty: Type.Optional(Type.Number({ minimum: -2, maximum: 2 })),
  user: Type.Optional(Type.String({ maxLength: 128 })),
}, { additionalProperties: false });

export const ChatCompletionResponseSchema = Type.Object({
  id: Type.String({ pattern: '^calo-chatcmpl-[A-Za-z0-9_-]+$' }),
  object: Type.Literal('chat.completion'),
  created: Type.Integer({ minimum: 0 }),
  model: ModelIdSchema,
  choices: Type.Array(Type.Object({
    index: Type.Integer({ minimum: 0 }),
    message: ChatMessageSchema,
    finish_reason: Type.Union([Type.Literal('stop'), Type.Literal('length'), Type.Literal('tool_calls'), Type.Literal('content_filter'), Type.Null()]),
  }), { minItems: 1 }),
  usage: Type.Object({
    prompt_tokens: Type.Integer({ minimum: 0 }),
    completion_tokens: Type.Integer({ minimum: 0 }),
    total_tokens: Type.Integer({ minimum: 0 }),
  }),
});

export const ChatCompletionChunkSchema = Type.Object({
  id: Type.String({ pattern: '^calo-chatcmpl-[A-Za-z0-9_-]+$' }),
  object: Type.Literal('chat.completion.chunk'),
  created: Type.Integer({ minimum: 0 }),
  model: ModelIdSchema,
  choices: Type.Array(Type.Object({
    index: Type.Integer({ minimum: 0 }),
    delta: Type.Object({
      role: Type.Optional(Type.Union([Type.Literal('system'), Type.Literal('user'), Type.Literal('assistant'), Type.Literal('tool')])),
      content: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    }, { additionalProperties: false }),
    finish_reason: Type.Union([Type.Literal('stop'), Type.Literal('length'), Type.Literal('tool_calls'), Type.Literal('content_filter'), Type.Null()]),
  }), { minItems: 1 }),
});

export const ModelListSchema = Type.Object({
  object: Type.Literal('list'),
  data: Type.Array(Type.Object({
    id: ModelIdSchema,
    object: Type.Literal('model'),
    created: Type.Integer({ minimum: 0 }),
    owned_by: Type.Literal('calo'),
  })),
});

export const CALO_MODEL_LIST = {
  object: 'list',
  data: MODEL_IDS.map((id, index) => ({ id, object: 'model', created: index, owned_by: 'calo' })),
} as Type.Static<typeof ModelListSchema>;

export type ChatCompletionRequest = Type.Static<typeof ChatCompletionRequestSchema>;
export type ChatCompletionResponse = Type.Static<typeof ChatCompletionResponseSchema>;
export type ChatCompletionChunk = Type.Static<typeof ChatCompletionChunkSchema>;
export type ModelList = Type.Static<typeof ModelListSchema>;
