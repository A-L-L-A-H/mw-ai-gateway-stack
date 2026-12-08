import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { CALO_MODEL_LIST, ChatCompletionRequestSchema, ModelListSchema, buildErrorEnvelope } from '@calo/core';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db.ts';
import { sha256 } from '../security.ts';
import { HttpError, fail, requireUser } from '../security.ts';
import { buildBillingEvent, callEngine, countTokens, isConfigured, sanitizeResponse, streamEngine } from '../engine.ts';
import { flowGuardPrompt, preauthorize, refundHold, resolveFlowModels, settle } from '../wallet.ts';
import { resolveIdentityUser, verifyIdentityToken } from '../identity.ts';

function apiKeyFrom(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7);
  return null;
}

/** Copy CORS headers already set by @fastify/cors onto a hijacked raw reply. */
function corsResponseHeaders(reply: FastifyReply): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    if (/^(access-control-|vary$)/i.test(name) && value !== undefined) {
      out[name] = Array.isArray(value) ? value.join(', ') : String(value);
    }
  }
  return out;
}

function promptTokensFor(messages: { role: string; content: string | null }[]): number {
  return countTokens(messages.map((m) => m.content ?? '').join(''));
}

export function registerOpenAiRoutes(app: FastifyInstance, db: Db, config: AppConfig): void {
  app.get('/v1/models', { schema: { response: { 200: ModelListSchema } } }, async () => CALO_MODEL_LIST);

  app.post('/v1/chat/completions', { schema: { body: ChatCompletionRequestSchema } }, async (request: FastifyRequest, reply: FastifyReply) => {
    const started = Date.now();
    const requestId = randomUUID();
    const body = request.body as {
      model: string;
      messages: { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null }[];
      max_tokens?: number;
      max_completion_tokens?: number;
      stream?: boolean;
    };
    const rawKey = apiKeyFrom(request);
    const scopedToken = request.headers['x-calo-playground-token'];
    let userId: string;
    let keyId: string | undefined;
    let tier = 'PENGANGGURAN';

    if (typeof scopedToken === 'string') {
      try {
        const { jwtVerify } = await import('jose');
        const { payload } = await jwtVerify(scopedToken, new TextEncoder().encode(config.jwtSecret), { issuer: 'calo', audience: 'calo-studio' });
        if (payload.scope !== 'playground' || !payload.sub) fail(403, 'AUTH_FORBIDDEN', 'Playground scope required');
        userId = payload.sub;
      } catch (error) {
        if (error instanceof HttpError) throw error;
        fail(401, 'AUTH_UNAUTHORIZED', 'Invalid playground token');
      }
    } else if (rawKey) {
      const identityClaims = await verifyIdentityToken(rawKey, config).catch(() => null);
      if (identityClaims) {
        // Match requireUser(): machine/m2m and ID tokens are never valid for
        // chat completions, even when presented as a Bearer API key.
        if (identityClaims.machine || identityClaims.tokenType === 'id') fail(401, 'AUTH_UNAUTHORIZED', 'Authentication required');
        try {
          userId = resolveIdentityUser(db, identityClaims).userId;
        } catch {
          fail(401, 'AUTH_UNAUTHORIZED', 'Invalid identity binding');
        }
      } else {
        const key = db.prepare('SELECT id, user_id, banned, revoked_at, scope FROM api_keys WHERE key_hash = ?').get(sha256(rawKey)) as
          { id: string; user_id: string; banned: number; revoked_at: string | null; scope: string } | undefined;
        if (!key || key.banned || key.revoked_at) fail(401, 'AUTH_INVALID_KEY', 'Invalid API key');
        if (key.scope === 'billing') fail(403, 'AUTH_FORBIDDEN', 'This key scope cannot call chat completions');
        keyId = key.id;
        userId = key.user_id;
        db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), key.id);
      }
    } else {
      const claims = await requireUser(request, db, config);
      userId = claims.sub;
    }
    const user = db.prepare('SELECT tier FROM users WHERE id = ?').get(userId) as { tier: string } | undefined;
    if (user) tier = user.tier;

    const alias = body.model.startsWith('flow:') ? body.model.slice(5) : null;
    let chain: { modelId: 'calo-tuyul' | 'calo-kilat' | 'calo-santai' | 'calo-baperan' | 'calo-nembak' | 'calo-preman' | 'calo-sakti' | 'calo-orang-dalem' | 'joki-naskah' | 'dukun-kode' | 'adem-adab' | 'penipu-halu'; timeoutMs: number }[];
    let publicModel: typeof chain[number]['modelId'];
    try {
      chain = alias ? resolveFlowModels(db, alias, userId) : [{ modelId: body.model as typeof publicModel, timeoutMs: config.engineTimeoutMs }];
      publicModel = chain[0]?.modelId ?? 'calo-tuyul';
    } catch {
      fail(404, 'FLOW_NOT_FOUND', 'Requested model or flow is unavailable');
    }
    // Resolve opaque upstream targets from model_routes without changing the
    // public ModelId used for sanitization, billing and error envelopes.
    chain = chain.map((item) => {
      const route = db.prepare('SELECT primary_route FROM model_routes WHERE model_id = ? AND enabled = 1').get(item.modelId) as { primary_route: string } | undefined;
      return route ? { ...item, upstreamModel: route.primary_route } : item;
    });
    // Admin can disable a model; a disabled model must not execute on either path.
    const enabled = db.prepare('SELECT enabled FROM model_routes WHERE model_id = ?').get(publicModel) as { enabled: number } | undefined;
    if (enabled?.enabled === 0) fail(404, 'FLOW_NOT_FOUND', 'Requested model or flow is unavailable');
    const effectiveMessages = alias ? (() => {
      const guard = flowGuardPrompt(db, alias, userId);
      return guard ? [{ role: 'system' as const, content: guard }, ...body.messages] : body.messages;
    })() : body.messages;
    const estimatedPromptTokens = countTokens(effectiveMessages.map((m) => m.content ?? '').join(''));

    if (!isConfigured(db, config)) {
      throw new HttpError(503, buildErrorEnvelope({
        code: 'UPSTREAM_NOT_CONFIGURED',
        message: 'Upstream engine is not configured',
        messageKey: 'error.upstream_not_configured',
        requestId,
      }));
    }

    // Clamp explicitly small token budgets before preauthorize so the hold is
    // never computed from a value below the minimum we are willing to serve.
    // An absent request still uses preauthorize()'s own default.
    const requestedMaxTokens = body.max_tokens ?? body.max_completion_tokens;
    const boundedRequestTokens = requestedMaxTokens === undefined ? undefined : Math.max(16, requestedMaxTokens);
    let holdMicroIdr: bigint;
    let heldMaxTokens: number;
    try {
      ({ holdMicroIdr, maxTokens: heldMaxTokens } = preauthorize(db, userId, publicModel, tier as never, boundedRequestTokens, requestId, estimatedPromptTokens));
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (msg === 'daily quota exhausted') fail(429, 'QUOTA_EXCEEDED', 'Daily quota exhausted', requestId);
      if (msg === 'insufficient balance' || msg === 'wallet overdrawn') fail(402, 'INSUFFICIENT_BALANCE', 'Insufficient balance', requestId);
      throw error;
    }
    // The engine payload must never ask for more completion tokens than the
    // amount the wallet actually held at preauthorization time.
    const payload = {
      ...body,
      ...(requestedMaxTokens === undefined ? {} : { max_tokens: heldMaxTokens, max_completion_tokens: heldMaxTokens }),
      messages: effectiveMessages,
    } as typeof body;
    const controller = new AbortController();
    const onClientClose = () => controller.abort();
    reply.raw.on('close', onClientClose);

    if (body.stream) {
      const telemetry = request.headers['x-calo-stream-billing'] === '1';
      // reply.hijack() bypasses Fastify's onSend; copy CORS headers set in
      // onRequest onto the raw response so browser streams stay cross-origin.
      const corsHeaders = corsResponseHeaders(reply);
      reply.hijack();
      reply.raw.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
        ...corsHeaders,
        ...(telemetry ? { 'X-Calo-Billing': '1' } : {}),
      });
      let settledGuard = false;
      let billedMicroIdr = 0n;
      let completionTokens = 0;
      let promptTokens = promptTokensFor(effectiveMessages);
      let fallbackAttempts = 0;
      let delivered = false;
      const write = (chunk: string): boolean => {
        if (reply.raw.destroyed || reply.raw.writableEnded) return false;
        return reply.raw.write(chunk);
      };
      const billing = () => {
        if (settledGuard) return;
        settledGuard = true;
        const result = settle(db, {
          userId, requestId, modelId: publicModel,
          promptTokens, completionTokens, holdMicroIdr, fallbackAttempts,
          latencyMs: Date.now() - started,
          ...(keyId ? { keyId } : {}),
          ...(alias ? { routeAlias: alias } : {}),
        });
        billedMicroIdr = result.billedMicroIdr;
        if (telemetry) write(buildBillingEvent({
          requestId, billedMicroIdr, promptTokens, completionTokens, fallbackAttempts, latencyMs: Date.now() - started,
        }));
      };
      const refund = () => {
        if (settledGuard) return;
        settledGuard = true;
        refundHold(db, { userId, requestId });
      };
      try {
        await streamEngine(db, config, payload, publicModel, chain, controller, {
          onChunk: async (chunk) => {
            if (controller.signal.aborted) return;
            delivered = true;
            const ok = write(chunk);
            if (!ok) await onceDrain(reply.raw, controller.signal);
          },
          onComplete: (result) => {
            completionTokens = result.completionTokens;
            promptTokens = result.promptTokens;
            fallbackAttempts = result.fallbackAttempts;
          },
        });
        billing();
      } catch (error) {
        if (delivered) {
          billing();
        } else {
          // Nothing was served: return the hold in full, no usage row.
          refund();
        }
        if (!controller.signal.aborted) {
          const clean = buildErrorEnvelope({
            code: 'UPSTREAM_UNAVAILABLE',
            message: error instanceof HttpError ? error.envelope.error.message : 'Upstream unavailable',
            messageKey: 'error.upstream_unavailable',
            requestId,
          });
          write(`event: error\ndata: ${JSON.stringify(clean)}\n\n`);
        }
      } finally {
        reply.raw.removeListener('close', onClientClose);
        if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.end();
      }
      return;
    }

    let result;
    try {
      result = await callEngine(db, config, payload, publicModel, chain, controller.signal);
    } catch (error) {
      reply.raw.removeListener('close', onClientClose);
      refundHold(db, { userId, requestId });
      if (error instanceof HttpError) throw error;
      // Raw upstream/vendor errors never escape: always a clean CALO envelope.
      throw new HttpError(502, buildErrorEnvelope({
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Upstream unavailable',
        messageKey: 'error.upstream_unavailable',
        requestId,
      }));
    }
    reply.raw.removeListener('close', onClientClose);
    const settled = settle(db, {
      userId, requestId, modelId: publicModel,
      promptTokens: result.promptTokens, completionTokens: result.completionTokens,
      holdMicroIdr, fallbackAttempts: result.fallbackAttempts, latencyMs: Date.now() - started,
      ...(keyId ? { keyId } : {}),
      ...(alias ? { routeAlias: alias } : {}),
    });
    return sanitizeResponse({
      id: `calo-chatcmpl-${requestId}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: publicModel,
      choices: [{ index: 0, message: { role: 'assistant', content: result.content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: result.promptTokens, completion_tokens: result.completionTokens, total_tokens: result.promptTokens + result.completionTokens },
      billedMicroIdr: settled.billedMicroIdr.toString(),
    }, publicModel);
  });
}

async function onceDrain(stream: NodeJS.WritableStream, signal: AbortSignal): Promise<void> {
  // shortcut: inject() mock sockets may never emit drain; cap the wait so tests and real sockets both progress.
  if (signal.aborted) return;
  const ac = new AbortController();
  const abort = () => ac.abort();
  signal.addEventListener('abort', abort, { once: true });
  try {
    await Promise.race([
      once(stream, 'drain', { signal: ac.signal }),
      new Promise<void>((resolve) => setTimeout(resolve, 100).unref()),
    ]);
  } catch { /* aborted: the client is gone */ }
  finally {
    signal.removeEventListener('abort', abort);
    ac.abort();
  }
}
