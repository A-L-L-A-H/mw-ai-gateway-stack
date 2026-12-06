import { isModelId, type ModelId } from '../catalog.ts';

/** Keys whose values may reveal an upstream engine, provider, or internal route. */
const VENDOR_KEY_PATTERN = /^(system_fingerprint|service_tier|provider|vendor|upstream|backend|routing|model_id|engine|deployment|x_.*)$/i;

/** Known vendor tokens in free-form error text and metadata values. */
const VENDOR_TEXT_PATTERNS = [
  /\bopenai\b/gi,
  /\bchatgpt\b/gi,
  /\banthropic\b/gi,
  /\bclaude\b/gi,
  /\bgemini\b/gi,
  /\bgoogle[- ]?ai\b/gi,
  /\bdeepseek\b/gi,
  /\bmistral\b/gi,
  /\bllama\b/gi,
  /\bqwen\b/gi,
  /\bcohere\b/gi,
  /\bollama\b/gi,
  /\bopenrouter\b/gi,
  /\bdeepinfra\b/gi,
  /\bazure\b/gi,
  /\bbedrock\b/gi,
  /\bvertex\b/gi,
  /\bgroq\b/gi,
  /\bomn(iroute|i[-_ ]route)\b/gi,
  /\bmagpie\b/gi,
  /\bfreellmapi\b/gi,
  /\b(gpt|claude|gemini|llama|qwen|mistral)[-_/]?[a-z0-9.]*\d[a-z0-9.]*/gi,
];

/** Replace any leaked model identifier with a public CALO id. */
export function redactVendorText(text: string, publicModel: ModelId = 'calo-tuyul'): string {
  let result = text;
  for (const pattern of VENDOR_TEXT_PATTERNS) {
    result = result.replace(pattern, publicModel);
  }
  // Vendor-style slugs that survived the pattern list (e.g. provider/model).
  result = result.replace(/\b[a-z0-9]+\/[a-z0-9._-]+\b/gi, (match) =>
    isModelId(match) ? match : publicModel);
  return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Strip vendor keys and rewrite model ids, while leaving message text untouched. */
function sanitizeRecord(value: Record<string, unknown>, publicModel: ModelId): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (VENDOR_KEY_PATTERN.test(key)) continue;
    if (key === 'model') {
      output.model = isModelId(raw) ? raw : publicModel;
      continue;
    }
    if (Array.isArray(raw)) {
      output[key] = raw.map((item) => isPlainObject(item) ? sanitizeRecord(item, publicModel) : item);
      continue;
    }
    if (isPlainObject(raw)) {
      output[key] = sanitizeRecord(raw, publicModel);
      continue;
    }
    // choices[].message.content, deltas, and user/assistant text are copied verbatim.
    output[key] = raw;
  }
  return output;
}

function ensureCaloId(value: unknown, publicModel: ModelId): string {
  const id = typeof value === 'string' && value.startsWith('calo-chatcmpl-') ? value : `calo-chatcmpl-${publicModel}`;
  return id;
}

/**
 * Sanitize a non-streaming completion response. Only response metadata is
 * rewritten; conversation content is returned byte-for-byte intact.
 */
export function sanitizeUpstreamResponse(response: Record<string, unknown>, publicModel: ModelId): Record<string, unknown> {
  const clean = sanitizeRecord(response, publicModel);
  clean.id = ensureCaloId(response.id, publicModel);
  clean.model = publicModel;
  return clean;
}

/** Sanitize one SSE chunk. Works for JSON chunks and plain `data:` frames. */
export function sanitizeUpstreamChunk(chunk: string | Record<string, unknown>, publicModel: ModelId): string | Record<string, unknown> {
  if (typeof chunk !== 'string') {
    const clean = sanitizeRecord(chunk, publicModel);
    clean.id = ensureCaloId(chunk.id, publicModel);
    clean.model = publicModel;
    return clean;
  }
  if (!chunk.trimStart().startsWith('data:')) {
    return redactVendorText(chunk, publicModel);
  }
  const body = chunk.replace(/^data:\s*/, '').trim();
  if (body === '[DONE]') return chunk;
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isPlainObject(parsed)) return redactVendorText(chunk, publicModel);
    const clean = sanitizeUpstreamResponse(parsed, publicModel);
    return `data: ${JSON.stringify(clean)}\n\n`;
  } catch {
    return redactVendorText(chunk, publicModel);
  }
}
