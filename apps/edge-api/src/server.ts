import Fastify from 'fastify';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import rateLimit from '@fastify/rate-limit';
import { TypeBoxValidatorCompiler } from '@fastify/type-provider-typebox';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { buildErrorEnvelope } from '@calo/core';
import type { AppConfig } from './config.ts';
import { loadConfig } from './config.ts';
import { openDatabase, type Db } from './db.ts';
import { HttpError, hashApiKey, sha256 } from './security.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerOpenAiRoutes } from './routes/openai.ts';
import { registerStudioRoutes } from './routes/studio.ts';
import { registerBillingRoutes } from './routes/billing.ts';
import { registerAdminRoutes } from './routes/admin.ts';

const VENDOR_HEADER = /^(server|via|x-powered-by|x-model.*|x-upstream.*|x-engine.*|x-provider.*|x-backend.*)$/i;
const VENDOR_TEXT = /omn(iroute|i[-_ ]route)|omniroute|magpie|freellmapi|ollama|openai|anthropic|claude|gemini|deepseek|mistral|llama|qwen|https?:\/\/\S+/gi;

function stripInternal(value: string): string {
  return value.replace(VENDOR_TEXT, 'CALO');
}
const ADMIN_ROUTE_PASSTHROUGH_KEYS = new Set(['primaryRoute', 'fallbackRoutes']);

function stripValue(value: unknown, allowKeys: ReadonlySet<string> | null): unknown {
  if (typeof value === 'string') return stripInternal(value);
  if (Array.isArray(value)) return value.map((item) => stripValue(item, allowKeys));
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (VENDOR_HEADER.test(key) || ['system_fingerprint', 'service_tier', 'provider', 'vendor', 'upstream', 'backend', 'engine'].includes(key)) continue;
      // Preserve Midtrans Snap redirect URLs; VENDOR_TEXT replaces generic URLs with 'CALO'.
      if (key === 'checkoutUrl' && typeof item === 'string' && /^https:\/\/app(?:\.sandbox)?\.midtrans\.com\/\S+$/.test(item)) {
        output[key] = item;
        continue;
      }
      // Key-aware admin passthrough: opaque upstream route names are admin-only
      // configuration data, never leaked on public or error paths.
      if (allowKeys?.has(key) && (typeof item === 'string' || Array.isArray(item))) {
        output[key] = item;
        continue;
      }
      output[key] = stripValue(item, allowKeys);
    }
    return output;
  }
  return value;
}

function stripValueStrict<T>(value: T): T {
  return stripValue(value, null) as T;
}

export interface AppOptions {
  config?: AppConfig;
  db?: Db;
  redis?: Redis | null;
}

export async function buildApp(options: AppOptions = {}) {
  const config = options.config ?? loadConfig();
  const db = options.db ?? openDatabase(config.dbPath);
  const app = Fastify({
    logger: false,
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });
  app.setValidatorCompiler(TypeBoxValidatorCompiler);
  // Request-ID propagation + one structured JSON log line per request.
  const requestStarts = new WeakMap<object, number>();
  app.addHook('onRequest', async (request, reply) => {
    const incoming = request.headers['x-request-id'];
    const requestId = typeof incoming === 'string' && incoming.length > 0 && incoming.length <= 128 ? incoming : randomUUID();
    (request as { caloRequestId?: string }).caloRequestId = requestId;
    requestStarts.set(request, Date.now());
    reply.header('x-request-id', requestId);
  });
  app.addHook('onResponse', async (request, reply) => {
    if (config.isTest) return;
    const start = requestStarts.get(request);
    console.log(JSON.stringify({
      level: 'info',
      time: new Date().toISOString(),
      requestId: (request as { caloRequestId?: string }).caloRequestId,
      method: request.method,
      url: request.url,
      status: reply.statusCode,
      durationMs: start ? Date.now() - start : null,
    }));
  });
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
    const config = request.routeOptions.config as { rawBootstrapBody?: boolean; rawWebhookBody?: boolean } | undefined;
    if (config?.rawBootstrapBody || config?.rawWebhookBody) return done(null, body);
    try {
      done(null, JSON.parse(body.toString('utf8')) as unknown);
    } catch (error) {
      done(error as Error);
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      if (error.status === 429) {
        reply.header('Retry-After', '60');
        return reply.code(429).send(stripValueStrict(error.envelope));
      }
      return reply.code(error.status).send(stripValueStrict(error.envelope));
    }
    const typed = error as Error & { statusCode?: number };
    const status = typeof typed.statusCode === 'number' && typed.statusCode >= 400 && typed.statusCode < 600 ? typed.statusCode : 500;
    const code = status === 400 ? 'VALIDATION_ERROR' : status === 404 ? 'FLOW_NOT_FOUND' : status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR';
    const message = status === 500 || status === 404 ? genericMessage(code) : stripInternal(typed.message);
    const reqId = (request as { caloRequestId?: string }).caloRequestId ?? randomUUID();
    const envelope = buildErrorEnvelope({ code, message, messageKey: `error.${code.toLowerCase()}`, requestId: reqId });
    return reply.code(status).send(envelope);
  });

  app.addHook('onSend', async (_request, reply, payload) => {
    for (const name of Object.keys(reply.getHeaders())) {
      if (VENDOR_HEADER.test(name) || name.toLowerCase() === 'x-calo-billing') {
        if (name.toLowerCase() === 'x-calo-billing') continue;
        reply.removeHeader(name);
      }
    }
    if (typeof payload === 'string') {
      try {
        const parsed = JSON.parse(payload);
        const routeUrl = _request.routeOptions?.url;
        const adminPassthrough = reply.statusCode === 200 && typeof routeUrl === 'string' && routeUrl.startsWith('/api/admin/models');
        return JSON.stringify(stripValue(parsed, adminPassthrough ? ADMIN_ROUTE_PASSTHROUGH_KEYS : null));
      } catch {
        return stripInternal(payload);
      }
    }
    return payload;
  });

  await app.register(cors, {
    origin: [...config.corsOrigins],
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Calo-Stream-Billing', 'X-Calo-Playground-Token', 'X-Bootstrap-Signature', 'X-Webhook-Signature'],
    exposedHeaders: ['X-Calo-Billing', 'X-Request-Id'],
    strictPreflight: false,
  });

  const requireRedis = !config.isTest;
  let redis: Redis | null = options.redis ?? null;
  if (!redis && config.redisUrl) {
    redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false, retryStrategy: () => null });
    // Suppress ioredis connection errors: we degrade gracefully when Redis is
    // unreachable instead of crashing the container.
    redis.on('error', () => {});
    let connected = false;
    for (let attempt = 0; attempt < 5 && !connected; attempt++) {
      try {
        await redis.ping();
        connected = true;
      } catch {
        if (attempt < 4) await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    if (!connected) {
      // Redis is unreachable: degrade gracefully instead of crash-looping so
      // /health stays green. rateLimit falls back to an in-memory store.
      redis.disconnect();
      redis = null;
    }
  }
  if (!redis && requireRedis) {
    // Degraded mode: Redis unavailable. Redis-dependent endpoints should surface
    // a clear error at request time rather than preventing the container from
    // starting.
  }

  await app.register(rateLimit, {
    global: true,
    redis: redis ?? undefined,
    skipOnError: false,
    max: (request) => {
      const key = apiKey(request);
      if (!key) return 60;
      const row = db.prepare('SELECT users.tier FROM api_keys JOIN users ON users.id = api_keys.user_id WHERE api_keys.key_hash = ?')
        .get(hashApiKey(key)) as { tier: string } | undefined;
      const tiers: Record<string, number> = { PENGANGGURAN: 60, HUSTLER: 300, SULTAN: 1000, SINDIKAT: 3000 };
      return tiers[row?.tier ?? 'PENGANGGURAN'] ?? 60;
    },
    timeWindow: 60_000,
    keyGenerator: (request) => {
      const key = apiKey(request);
      const valid = key && db.prepare('SELECT 1 FROM api_keys WHERE key_hash = ? AND banned = 0 AND revoked_at IS NULL').get(hashApiKey(key));
      return valid ? `api:${sha256(key as string)}` : `ip:${request.ip}`;
    },
    allowList: (request) => request.method === 'OPTIONS' || request.url === '/health',
    errorResponseBuilder: () => new HttpError(429, buildErrorEnvelope({
      code: 'RATE_LIMITED', message: 'Rate limit exceeded', messageKey: 'error.rate_limited', requestId: randomUUID(),
    })),
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'CALO API', version: '0.1.0', description: 'OpenAI-compatible Indonesian AI gateway' },
      servers: [{ url: 'https://calo-api.e-isp.id' }],
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.get('/health', async () => ({ status: 'ok', uptime: process.uptime() }));
  app.get('/openapi.json', async () => app.swagger());

  registerAuthRoutes(app, db, config);
  registerOpenAiRoutes(app, db, config);
  registerStudioRoutes(app, db, config);
  await registerBillingRoutes(app, db, config);
  registerAdminRoutes(app, db, config);

  app.addHook('onReady', async () => {
    if (config.adminEmail && config.adminPassword && config.adminPassword.length < 12) {
      throw new Error('CALO_ADMIN_PASSWORD must be at least 12 characters');
    }
  });

  const chatRoute = app.hasRoute({ method: 'POST', url: '/v1/chat/completions' });
  if (!chatRoute) throw new Error('chat route missing');

  return { app, db, config, redis, close: async () => { await app.close(); db.close(); redis?.disconnect(); } };
}

function apiKey(request: { headers: Record<string, unknown> }): string | null {
  const header = request.headers.authorization;
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
}

function genericMessage(code: string): string {
  return code === 'INTERNAL_ERROR' ? 'Internal error' : 'Not found';
}

if (import.meta.main) {
  const { app, config, close } = await buildApp();
  const shutdown = async () => { await close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await app.listen({ port: config.port, host: config.host });
}
