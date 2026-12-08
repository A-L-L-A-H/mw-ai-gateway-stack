import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { SignJWT, exportJWK, importPKCS8, importSPKI } from "jose";
import { buildApp } from "../server.ts";
import { openDatabase } from "../db.ts";
import type { AppConfig } from "../config.ts";

const BASE: AppConfig = {
  isProduction: false,
  isTest: true,
  port: 0,
  host: "127.0.0.1",
  dbPath: ":memory:",
  redisUrl: null,
  corsOrigins: ["https://calo.e-isp.id"],
  jwtSecret: "test-jwt-secret-that-is-long-enough-32",
  webhookSecret: null,
  bootstrapSecret: null,
  adminEmail: null,
  adminPassword: null,
  devSandbox: true,
  engineBaseUrl: "http://127.0.0.1:1",
  engineApiKey: "test-internal-key",
  engineEncryptionKey: null,
  engineTimeoutMs: 200,
  engineMaxRetries: 0,
  midtransClientKey: null,
  midtransServerKey: null,
  midtransSignatureKey: null,
  midtransIsProduction: false,
  publicBaseUrl: "http://localhost:4000",
  engineHealthWebhookUrl: null,
  identityJwksUrl: null,
  identityIssuer: "mw-identity",
  identityAudience: "mw-identity",
  identityTenantClaim: "tenant_id",
  mwPayBaseUrl: "https://pay.e-isp.id",
  mwPayToken: "",
  mwPayWebhookSecret: null,
};

async function harness(overrides: Partial<AppConfig> = {}) {
  const db = openDatabase(`./.test-openai-${Math.random().toString(36).slice(2)}.db`);
  // engine.ts expects these tables; include them here so the route tests are
  // isolated from unrelated schema work elsewhere in the repository.
  db.exec(`
    CREATE TABLE IF NOT EXISTS engine_config (
      id INTEGER PRIMARY KEY, value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS engine_health (
      id INTEGER PRIMARY KEY, ok INTEGER NOT NULL, latency_ms INTEGER,
      status_code INTEGER, checked_at TEXT
    );
  `);
  const built = await buildApp({ config: { ...BASE, ...overrides }, db });
  await built.app.ready();
  const close = async () => {
    await built.close();
    try {
      require("node:fs").unlinkSync(db.filename);
    } catch {
      /* temp db */
    }
  };
  return { ...built, close };
}

const CHAT_URL = "/v1/chat/completions";

function chat(maxField: "max_tokens" | "max_completion_tokens", value: number) {
  return {
    model: "calo-tuyul",
    messages: [{ role: "user", content: "hi" }],
    [maxField]: value,
  };
}

async function registerApiKey(h: Awaited<ReturnType<typeof harness>>) {
  const email = `k${Math.random().toString(36).slice(2)}@example.com`;
  const reg = await h.app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { email, password: "password123" },
  });
  expect(reg.statusCode).toBe(200);
  const cookie = String(reg.headers["set-cookie"]).split(";")[0];
  const created = await h.app.inject({
    method: "POST",
    url: "/api/keys",
    headers: { cookie },
    payload: { label: "test" },
  });
  expect(created.statusCode).toBe(200);
  return created.json().key as string;
}

describe("chat completion token budget hardening", () => {
  test("explicit max_tokens < 16 is clamped to 16 before preauthorize and sent to the engine", async () => {
    const captured: unknown[] = [];
    const upstream = Bun.serve({
      port: 0,
      fetch: async (req) => {
        if (new URL(req.url).pathname === CHAT_URL) {
          captured.push(await req.json());
          return Response.json({
            choices: [{ message: { role: "assistant", content: "ok" } }],
            usage: { prompt_tokens: 1, completion_tokens: 1 },
          });
        }
        return new Response("not found", { status: 404 });
      },
    });
    try {
      const h = await harness({ engineBaseUrl: `http://127.0.0.1:${upstream.port}` });
      try {
        const key = await registerApiKey(h);
        const res = await h.app.inject({
          method: "POST",
          url: CHAT_URL,
          headers: { authorization: `Bearer ${key}` },
          payload: chat("max_tokens", 1),
        });
        expect(res.statusCode).toBe(200);
        expect(captured.length).toBe(1);
        expect((captured[0] as { max_tokens: number }).max_tokens).toBe(16);
      } finally {
        await h.close();
      }
    } finally {
      upstream.stop(true);
    }
  }, 30_000);

  test("engine payload uses preauthorize's held maxTokens, never the raw oversized request", async () => {
    const captured: unknown[] = [];
    const upstream = Bun.serve({
      port: 0,
      fetch: async (req) => {
        if (new URL(req.url).pathname === CHAT_URL) {
          captured.push(await req.json());
          return Response.json({
            choices: [{ message: { role: "assistant", content: "ok" } }],
            usage: { prompt_tokens: 1, completion_tokens: 1 },
          });
        }
        return new Response("not found", { status: 404 });
      },
    });
    try {
      // calo-tuyul caps at 2048; preauthorize() clamps a request of 9999 down
      // to 2048 and the engine must see that exact held value.
      const h = await harness({ engineBaseUrl: `http://127.0.0.1:${upstream.port}` });
      try {
        const key = await registerApiKey(h);
        const res = await h.app.inject({
          method: "POST",
          url: CHAT_URL,
          headers: { authorization: `Bearer ${key}` },
          payload: chat("max_tokens", 9999),
        });
        expect(res.statusCode).toBe(200);
        expect(captured.length).toBe(1);
        const sent = captured[0] as { max_tokens: number };
        expect(sent.max_tokens).toBe(2048);
      } finally {
        await h.close();
      }
    } finally {
      upstream.stop(true);
    }
  }, 30_000);

  test("held maxTokens survives streaming payloads too", async () => {
    const captured: unknown[] = [];
    const upstream = Bun.serve({
      port: 0,
      fetch: async (req) => {
        if (new URL(req.url).pathname === CHAT_URL) {
          captured.push(await req.json());
          return new Response(
            'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    });
    try {
      const h = await harness({ engineBaseUrl: `http://127.0.0.1:${upstream.port}` });
      try {
        const key = await registerApiKey(h);
        const res = await h.app.inject({
          method: "POST",
          url: CHAT_URL,
          headers: { authorization: `Bearer ${key}` },
          payload: { ...chat("max_tokens", 4), stream: true },
        });
        expect(res.statusCode).toBe(200);
        expect(captured.length).toBe(1);
        const sent = captured[0] as { max_tokens: number };
        expect(sent.max_tokens).toBe(16);
      } finally {
        await h.close();
      }
    } finally {
      upstream.stop(true);
    }
  }, 30_000);
});

describe("raw Bearer identity token hardening on chat completions", () => {
  async function identityHarness() {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const publicJwk = await exportJWK(await importSPKI(publicKey, "RS256"));
    const jwksServer = Bun.serve({
      port: 0,
      fetch: () => Response.json({ keys: [{ ...publicJwk, kid: "k1", alg: "RS256", use: "sig" }] }),
    });
    const h = await harness({ identityJwksUrl: `http://127.0.0.1:${jwksServer.port}/jwks` });
    const signingKey = await importPKCS8(privateKey, "RS256");
    const sign = (claims: Record<string, unknown>) =>
      new SignJWT({ tenant_id: "tenant-a", role: "member", ...claims })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setSubject(`sub-${Math.random().toString(36).slice(2)}`)
        .setIssuer("mw-identity")
        .setAudience("mw-identity")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(signingKey);
    return { h, sign, stop: () => jwksServer.stop(true) };
  }

  test("rejects machine/m2m identity tokens used as Bearer API keys", async () => {
    const { h, sign, stop } = await identityHarness();
    try {
      const token = await sign({ m2m: true, role: "service", typ: "access" });
      const res = await h.app.inject({
        method: "POST",
        url: CHAT_URL,
        headers: { authorization: `Bearer ${token}` },
        payload: { model: "calo-tuyul", messages: [{ role: "user", content: "hi" }] },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("AUTH_UNAUTHORIZED");
    } finally {
      stop();
      await h.close();
    }
  }, 30_000);

  test("rejects ID tokens (typ=id) used as Bearer API keys", async () => {
    const { h, sign, stop } = await identityHarness();
    try {
      const token = await sign({ typ: "id" });
      const res = await h.app.inject({
        method: "POST",
        url: CHAT_URL,
        headers: { authorization: `Bearer ${token}` },
        payload: { model: "calo-tuyul", messages: [{ role: "user", content: "hi" }] },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("AUTH_UNAUTHORIZED");
    } finally {
      stop();
      await h.close();
    }
  }, 30_000);

  test("returns 401 AUTH_UNAUTHORIZED when an identity token tries to bind an ADMIN email", async () => {
    const { h, sign, stop } = await identityHarness();
    try {
      const suffix = Math.random().toString(36).slice(2);
      const email = `admin-bind-${suffix}@example.com`;
      h.db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
        VALUES (?, ?, 'dummy', 'ADMIN', 'SINDIKAT', datetime('now'))`)
        .run(`admin-bind-${suffix}`, email);
      const token = await sign({ typ: "access", email, email_verified: true, role: "owner" });
      const res = await h.app.inject({
        method: "POST",
        url: CHAT_URL,
        headers: { authorization: `Bearer ${token}` },
        payload: { model: "calo-tuyul", messages: [{ role: "user", content: "hi" }] },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("AUTH_UNAUTHORIZED");
      expect(res.json().error.message).toBe("Invalid identity binding");
      const bound = h.db.prepare("SELECT identity_subject FROM users WHERE email = ?").get(email) as { identity_subject: string | null };
      expect(bound.identity_subject).toBeNull();
    } finally {
      stop();
      await h.close();
    }
  }, 30_000);

  test("returns 401 AUTH_UNAUTHORIZED when an identity token binds an unverified email", async () => {
    const { h, sign, stop } = await identityHarness();
    try {
      const suffix = Math.random().toString(36).slice(2);
      const email = `unverified-bind-${suffix}@example.com`;
      h.db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
        VALUES (?, ?, 'dummy', 'USER', 'PENGANGGURAN', datetime('now'))`)
        .run(`unverified-bind-${suffix}`, email);
      const token = await sign({ typ: "access", email, email_verified: false, role: "member" });
      const res = await h.app.inject({
        method: "POST",
        url: CHAT_URL,
        headers: { authorization: `Bearer ${token}` },
        payload: { model: "calo-tuyul", messages: [{ role: "user", content: "hi" }] },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("AUTH_UNAUTHORIZED");
      expect(res.json().error.message).toBe("Invalid identity binding");
      const bound = h.db.prepare("SELECT identity_subject FROM users WHERE email = ?").get(email) as { identity_subject: string | null };
      expect(bound.identity_subject).toBeNull();
    } finally {
      stop();
      await h.close();
    }
  }, 30_000);

  test("accepts a valid access identity token (no machine/id flags)", async () => {
    const { h, sign, stop } = await identityHarness();
    try {
      const token = await sign({ typ: "access", email: "ok@example.com" });
      const res = await h.app.inject({
        method: "POST",
        url: CHAT_URL,
        headers: { authorization: `Bearer ${token}` },
        payload: { model: "calo-tuyul", messages: [{ role: "user", content: "hi" }] },
      });
      // Upstream is unreachable: the request passes auth and preauthorize and
      // fails only at the engine boundary, never at authentication.
      expect([200, 502]).toContain(res.statusCode);
      const jitUsers = h.db.prepare("SELECT identity_subject FROM users WHERE identity_subject IS NOT NULL").all() as { identity_subject: string }[];
      expect(jitUsers.length).toBe(1);
    } finally {
      stop();
      await h.close();
    }
  }, 30_000);
});

describe("non-stream upstream errors are CALO JSON envelopes", () => {
  test("upstream 500 returns a sanitized UPSTREAM_UNAVAILABLE CALO envelope with no raw vendor text", async () => {
    const upstream = Bun.serve({
      port: 0,
      fetch: () =>
        new Response("Magpie upstream exploded: https://secret.internal/stack", {
          status: 500,
        }),
    });
    try {
      const h = await harness({ engineBaseUrl: `http://127.0.0.1:${upstream.port}` });
      try {
        const key = await registerApiKey(h);
        const res = await h.app.inject({
          method: "POST",
          url: CHAT_URL,
          headers: { authorization: `Bearer ${key}` },
          payload: { model: "calo-tuyul", messages: [{ role: "user", content: "hi" }] },
        });
        expect(res.statusCode).toBe(502);
        const body = res.json();
        expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
        expect(body.error).toHaveProperty("message");
        expect(body.error).toHaveProperty("requestId");
        expect(res.body).not.toMatch(/secret\.internal|Magpie/i);
        expect(res.body).not.toContain("upstream exploded");
      } finally {
        await h.close();
      }
    } finally {
      upstream.stop(true);
    }
  }, 30_000);

  test("upstream returning invalid JSON yields a CALO envelope, not a raw stack or crash", async () => {
    const upstream = Bun.serve({
      port: 0,
      fetch: () => new Response("not-json at http://vendor.internal", { status: 200 }),
    });
    try {
      const h = await harness({ engineBaseUrl: `http://127.0.0.1:${upstream.port}` });
      try {
        const key = await registerApiKey(h);
        const res = await h.app.inject({
          method: "POST",
          url: CHAT_URL,
          headers: { authorization: `Bearer ${key}` },
          payload: { model: "calo-tuyul", messages: [{ role: "user", content: "hi" }] },
        });
        expect(res.statusCode).toBe(502);
        const body = res.json();
        expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
        expect(res.body).not.toMatch(/vendor\.internal/i);
      } finally {
        await h.close();
      }
    } finally {
      upstream.stop(true);
    }
  }, 30_000);
});
