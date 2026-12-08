import { randomUUID } from 'node:crypto';
import { compactDecrypt } from 'jose';
import { sanitizeUpstreamChunk, sanitizeUpstreamResponse } from '@calo/core';
import type { AppConfig } from './config.ts';
import type { Db } from './db.ts';
import { nowIso } from './db.ts';
import { buildErrorEnvelope } from '@calo/core';
import { HttpError } from './security.ts';
import type { ChatCompletionRequest } from '@calo/core';

export interface EngineConfig {
  engineBaseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  apiKey?: string;
}

export function engineConfig(db: Db, config: AppConfig): EngineConfig {
  const row = db.prepare('SELECT value FROM engine_config WHERE id = 1').get() as { value: string } | undefined;
  if (!row) {
    return {
      engineBaseUrl: config.engineBaseUrl,
      timeoutMs: config.engineTimeoutMs,
      maxRetries: config.engineMaxRetries,
      ...(config.engineApiKey ? { apiKey: config.engineApiKey } : {}),
    };
  }
  try {
    const parsed = JSON.parse(row.value) as EngineConfig;
    return {
      engineBaseUrl: parsed.engineBaseUrl ?? config.engineBaseUrl,
      timeoutMs: parsed.timeoutMs ?? config.engineTimeoutMs,
      maxRetries: parsed.maxRetries ?? config.engineMaxRetries,
      ...(parsed.apiKey ? { apiKey: parsed.apiKey } : config.engineApiKey ? { apiKey: config.engineApiKey } : {}),
    };
  } catch {
    return {
      engineBaseUrl: config.engineBaseUrl,
      timeoutMs: config.engineTimeoutMs,
      maxRetries: config.engineMaxRetries,
      ...(config.engineApiKey ? { apiKey: config.engineApiKey } : {}),
    };
  }
}

export async function decodeEngineSecret(db: Db, config: AppConfig): Promise<string | null> {
  const row = db.prepare('SELECT value FROM engine_config WHERE id = 1').get() as { value: string } | undefined;
  if (!row || !config.engineEncryptionKey) return null;
  if (row.value.split('.').length === 5) {
    const { plaintext } = await compactDecrypt(row.value, new TextEncoder().encode(config.engineEncryptionKey));
    return new TextDecoder().decode(plaintext);
  }
  return null;
}

export function isConfigured(db: Db, config: AppConfig): boolean {
  const current = engineConfig(db, config);
  return Boolean(current.apiKey && current.engineBaseUrl);
}

export interface EngineResult {
  content: string;
  promptTokens: number;
  completionTokens: number;
  fallbackAttempts: number;
}

export function countTokens(text: string): number {
  return text.length > 0 ? Math.max(1, Math.ceil(text.length / 4)) : 0;
}

function cleanVendorText(raw: string, publicModel: string): string {
  return raw.replace(/omn(iroute|i[-_ ]route)|omniroute|magpie|freellmapi|ollama|openai|anthropic|claude|gemini|deepseek|mistral|llama|qwen|https?:\/\/[^\s"'<>]+/gi, publicModel);
}

export async function checkEngine(db: Db, config: AppConfig): Promise<{ ok: boolean; latencyMs: number; statusCode: number | null; checkedAt: string }> {
  const started = Date.now();
  const checkedAt = nowIso();
  const current = engineConfig(db, config);
  try {
    const secret = await decodeEngineSecret(db, config);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (secret || current.apiKey) headers.authorization = `Bearer ${secret ?? current.apiKey}`;
    const [health, models] = await Promise.all([
      fetch(new URL('/healthz', current.engineBaseUrl), {
        headers,
        signal: AbortSignal.timeout(Math.min(current.timeoutMs, 5_000)),
      }).catch(() => null),
      fetch(new URL('/v1/models', current.engineBaseUrl), {
        headers,
        signal: AbortSignal.timeout(Math.min(current.timeoutMs, 5_000)),
      }),
    ]);
    // Magpie exposes /v1/models without /healthz (404), and rejects Bearer on /healthz with 401.
    const ok = models.ok && (health === null || health.ok || health.status === 404 || health.status === 401);
    const result = { ok, latencyMs: Date.now() - started, statusCode: health && health.status !== 404 ? health.status : models.status, checkedAt };
    db.prepare('INSERT OR REPLACE INTO engine_health (id, ok, latency_ms, status_code, checked_at) VALUES (1, ?, ?, ?, ?)')
      .run(ok ? 1 : 0, result.latencyMs, result.statusCode, checkedAt);
    return result;
  } catch {
    const result = { ok: false, latencyMs: Date.now() - started, statusCode: null, checkedAt };
    db.prepare('INSERT OR REPLACE INTO engine_health (id, ok, latency_ms, status_code, checked_at) VALUES (1, 0, ?, ?, ?)')
      .run(result.latencyMs, result.statusCode, result.checkedAt);
    return result;
  }
}

export function lastEngineStatus(db: Db): { configured: boolean; ok: boolean; latencyMs: number | null; checkedAt: string | null } {
  const row = db.prepare('SELECT ok, latency_ms, checked_at FROM engine_health WHERE id = 1').get() as
    { ok: number; latency_ms: number | null; checked_at: string } | undefined;
  return { configured: true, ok: row?.ok === 1, latencyMs: row?.latency_ms ?? null, checkedAt: row?.checked_at ?? null };
}

interface UpstreamChoice {
  message?: { content?: string | null };
  delta?: { content?: string | null };
}

/** Non-streaming call. No fabricated completions: failures return honest errors. */
export async function callEngine(
  db: Db,
  config: AppConfig,
  body: ChatCompletionRequest,
  publicModel: string,
  chain: { modelId: string; timeoutMs: number; upstreamModel?: string }[],
  signal?: AbortSignal,
): Promise<EngineResult> {
  const current = engineConfig(db, config);
  const secret = await decodeEngineSecret(db, config);
  if (!secret && !current.apiKey) {
    throw new HttpError(503, buildErrorEnvelope({ code: 'UPSTREAM_NOT_CONFIGURED', message: 'Upstream engine is not configured', messageKey: 'error.upstream_not_configured', requestId: randomUUID() }));
  }
  const payload = {
    model: chain[0]?.modelId ?? publicModel,
    messages: body.messages,
    max_tokens: body.max_tokens ?? body.max_completion_tokens ?? 1024,
    stream: false,
  };
  let lastError: unknown;
  for (let attempt = 0; attempt < chain.length; attempt += 1) {
    const target = chain[attempt];
    if (!target) break;
    try {
      const response = await fetch(new URL('/v1/chat/completions', current.engineBaseUrl), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${secret ?? current.apiKey}`,
        },
        body: JSON.stringify({ ...payload, model: target.upstreamModel ?? target.modelId }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(target.timeoutMs)]) : AbortSignal.timeout(target.timeoutMs),
      });
      if (!response.ok) throw new Error(`upstream status ${response.status}`);
      const raw = (await response.json()) as { choices?: UpstreamChoice[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const content = raw.choices?.[0]?.message?.content ?? '';
      const promptTokens = raw.usage?.prompt_tokens ?? countTokens(body.messages.map((m) => m.content ?? '').join(''));
      const completionTokens = raw.usage?.completion_tokens ?? countTokens(content);
      return { content, promptTokens, completionTokens, fallbackAttempts: attempt };
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw new HttpError(502, buildErrorEnvelope({ code: 'UPSTREAM_UNAVAILABLE', message: cleanVendorText(lastError instanceof Error ? lastError.message : 'Upstream unavailable', publicModel), messageKey: 'error.upstream_unavailable', requestId: randomUUID() }));
}

export interface StreamCallbacks {
  onChunk: (chunk: string) => void | Promise<void>;
  onComplete: (result: { promptTokens: number; completionTokens: number; fallbackAttempts: number }) => void;
}

/** SSE proxy with abort propagation and backpressure-aware consumption. */
export async function streamEngine(
  db: Db,
  config: AppConfig,
  body: ChatCompletionRequest,
  publicModel: string,
  chain: { modelId: string; timeoutMs: number; upstreamModel?: string }[],
  requestSignal: AbortController,
  callbacks: StreamCallbacks,
): Promise<void> {
  const current = engineConfig(db, config);
  const secret = await decodeEngineSecret(db, config);
  if (!secret && !current.apiKey) {
    throw new HttpError(503, buildErrorEnvelope({ code: 'UPSTREAM_NOT_CONFIGURED', message: 'Upstream engine is not configured', messageKey: 'error.upstream_not_configured', requestId: randomUUID() }));
  }
  let response: Response | undefined;
  let selectedFallbackAttempts = 0;
  let lastStatus: number | null = null;
  for (let attempt = 0; attempt < chain.length; attempt += 1) {
    const target = chain[attempt];
    if (!target) break;
    try {
      const candidate = await fetch(new URL('/v1/chat/completions', current.engineBaseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${secret ?? current.apiKey}` },
        body: JSON.stringify({
          model: target.upstreamModel ?? target.modelId,
          messages: body.messages,
          max_tokens: body.max_tokens ?? body.max_completion_tokens ?? 1024,
          stream: true,
        }),
        signal: AbortSignal.any([requestSignal.signal, AbortSignal.timeout(target.timeoutMs)]),
      });
      if (candidate.ok && candidate.body) {
        response = candidate;
        selectedFallbackAttempts = attempt;
        break;
      }
      lastStatus = candidate.status;
      await candidate.body?.cancel();
    } catch (error) {
      if (requestSignal.signal.aborted) throw error;
      lastStatus = null;
    }
  }
  if (!response?.body) {
    throw new HttpError(502, buildErrorEnvelope({ code: 'UPSTREAM_UNAVAILABLE', message: lastStatus === null ? 'Upstream unavailable' : `Upstream error (${lastStatus})`, messageKey: 'error.upstream_unavailable', requestId: randomUUID() }));
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const requestId = `calo-chatcmpl-${randomUUID()}`;
  let promptTokens = countTokens(body.messages.map((m) => m.content ?? '').join(''));
  let completionTokens = 0;
  let fallbackAttempts = selectedFallbackAttempts;
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        const cleaned = sanitizeUpstreamChunk(frame, publicModel as never);
        const text = typeof cleaned === 'string' ? cleaned : `data: ${JSON.stringify(cleaned)}\n\n`;
        if (!text.includes('[DONE]')) {
          try {
            const parsed = JSON.parse(text.replace(/^data:\s*/, '')) as { usage?: { prompt_tokens?: number; completion_tokens?: number }; choices?: UpstreamChoice[] };
            if (parsed.usage) {
              promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
              completionTokens = parsed.usage.completion_tokens ?? completionTokens;
            }
            completionTokens += (parsed.choices ?? []).reduce((sum, choice) => sum + countTokens(choice.delta?.content ?? ''), 0);
          } catch { /* non-JSON SSE frames are passed through */ }
        }
        const rewritten = text.replace(/("id"\s*:\s*)"[^"]*"/, '$1' + JSON.stringify(requestId))
          .replace(/("model"\s*:\s*)"[^"]*"/, '$1' + JSON.stringify(publicModel));
        await callbacks.onChunk(rewritten);
      }
    }
  } finally {
    reader.releaseLock();
    callbacks.onComplete({ promptTokens, completionTokens, fallbackAttempts });
  }
}

export function sanitizeResponse(raw: Record<string, unknown>, publicModel: string): Record<string, unknown> {
  const clean = sanitizeUpstreamResponse(raw, publicModel as never);
  return { ...clean, id: `calo-chatcmpl-${randomUUID()}` };
}

export function buildBillingEvent(input: {
  requestId: string;
  billedMicroIdr: bigint;
  promptTokens: number;
  completionTokens: number;
  fallbackAttempts: number;
  latencyMs: number;
}): string {
  return `event: calo_billing\ndata: ${JSON.stringify({
    requestId: input.requestId,
    billedMicroIdr: input.billedMicroIdr.toString(),
    promptTokens: input.promptTokens,
    completionTokens: input.completionTokens,
    fallbackAttempts: input.fallbackAttempts,
    latencyMs: input.latencyMs,
  })}\n\n`;
}
