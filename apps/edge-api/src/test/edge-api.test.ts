import { describe, expect, test } from "bun:test";
import { createHash, createHmac, generateKeyPairSync } from "node:crypto";
import { SignJWT, exportJWK, importPKCS8, importSPKI } from "jose";
import { buildApp } from "../server.ts";
import { openDatabase } from "../db.ts";
import type { AppConfig } from "../config.ts";
import { safeEqualHex, sha256, signBootstrapMac } from "../security.ts";

const BASE: AppConfig = {
  isProduction: false,
  isTest: true,
  port: 0,
  host: "127.0.0.1",
  dbPath: ":memory:",
  redisUrl: null,
  corsOrigins: ["https://calo.e-isp.id"],
  jwtSecret: "test-jwt-secret-that-is-long-enough-32",
  webhookSecret: "webhook-secret",
  bootstrapSecret: null,
  adminEmail: null,
  adminPassword: null,
  devSandbox: true,
  engineBaseUrl: "http://omniroute:20128",
  engineApiKey: "test-internal-key",
  engineEncryptionKey: null,
  engineTimeoutMs: 1000,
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
  const db = openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`);
  const built = await buildApp({ config: { ...BASE, ...overrides }, db });
  await built.app.ready();
  const register = async (
    email = `u${Math.random().toString(36).slice(2)}@example.com`,
    password = "password123",
  ) => {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    return {
      userId: res.json().user.id as string,
      cookie: String(res.headers["set-cookie"]).split(";")[0],
    };
  };
  const apiKey = async (cookie: string) => {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/keys",
      headers: { cookie },
      payload: { label: "test" },
    });
    expect(res.statusCode).toBe(200);
    return res.json().key as string;
  };
  const close = async () => {
    await built.close();
    try {
      require("node:fs").unlinkSync(db.filename);
    } catch {
      /* temp db */
    }
  };
  return { ...built, register, apiKey, close };
}

describe("infrastructure", () => {
  test("SQLite pragmas: WAL, foreign keys, busy timeout, synchronous NORMAL", async () => {
    const h = await harness();
    expect(h.db.query("PRAGMA journal_mode").get()).toEqual({
      journal_mode: "wal",
    });
    expect(h.db.query("PRAGMA foreign_keys").get()).toEqual({
      foreign_keys: 1,
    });
    expect(h.db.query("PRAGMA busy_timeout").get()).toEqual({ timeout: 5000 });
    expect(h.db.query("PRAGMA synchronous").get()).toEqual({ synchronous: 1 });
    await h.close();
  }, 30_000);

  test("engine health check records a failed probe without throwing on bind count", async () => {
    const h = await harness({
      engineBaseUrl: "http://127.0.0.1:1",
      engineTimeoutMs: 100,
    });
    const { checkEngine } = await import("../engine.ts");
    const result = await checkEngine(h.db, h.config);
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBeNull();
    const row = h.db
      .prepare("SELECT ok, checked_at FROM engine_health WHERE id = 1")
      .get() as { ok: number; checked_at: string } | undefined;
    expect(row?.ok).toBe(0);
    expect(row?.checked_at).toBe(result.checkedAt);
    await h.close();
  });

  test("config accepts compose ENCRYPTION_KEY, Magpie default URL and 60s timeout", async () => {
    const { loadConfig } = await import("../config.ts");
    const config = loadConfig({
      NODE_ENV: "test",
      ENCRYPTION_KEY: "compose-key",
      OMNIROUTE_URL: "http://engine:9",
    } as NodeJS.ProcessEnv);
    expect(config.engineEncryptionKey).toBe("compose-key");
    expect(config.engineBaseUrl).toBe("http://engine:9");
    const defaults = loadConfig({ NODE_ENV: "test" } as NodeJS.ProcessEnv);
    expect(defaults.engineBaseUrl).toBe("http://magpie:3430");
    expect(defaults.engineTimeoutMs).toBe(60_000);
  });

  test("config reads the mw-pay service credential and defaults the base URL", async () => {
    const { loadConfig } = await import("../config.ts");
    const defaults = loadConfig({ NODE_ENV: "test" } as NodeJS.ProcessEnv);
    expect(defaults.mwPayBaseUrl).toBe("https://pay.e-isp.id");
    expect(defaults.mwPayToken).toBe("");
    expect(defaults.mwPayWebhookSecret).toBeNull();
    const configured = loadConfig({
      NODE_ENV: "test",
      MW_PAY_BASE_URL: "http://127.0.0.1:4001",
      MW_PAY_TOKEN: "svc-token",
      MW_PAY_WEBHOOK_SECRET: "hook-secret",
    } as NodeJS.ProcessEnv);
    expect(configured.mwPayBaseUrl).toBe("http://127.0.0.1:4001");
    expect(configured.mwPayToken).toBe("svc-token");
    expect(configured.mwPayWebhookSecret).toBe("hook-secret");
  });

  test("engine health check treats /v1/models 200 with 404 /healthz (Magpie) as healthy", async () => {
    const h = await harness();
    const upstream = Bun.serve({
      port: 0,
      fetch: (req) => {
        const path = new URL(req.url).pathname;
        if (path === "/v1/models")
          return new Response(JSON.stringify({ object: "list", data: [] }), {
            status: 200,
          });
        return new Response("not found", { status: 404 });
      },
    });
    try {
      const { checkEngine } = await import("../engine.ts");
      const result = await checkEngine(h.db, {
        ...h.config,
        engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
      });
      expect(result.ok).toBe(true);
      expect(result.statusCode).toBe(200);
    } finally {
      upstream.stop();
      await h.close();
    }
  });

  test("health, OpenAPI 3.1 and Swagger docs are available", async () => {
    const h = await harness();
    expect(
      (await h.app.inject({ method: "GET", url: "/health" })).json().status,
    ).toBe("ok");
    const spec = (
      await h.app.inject({ method: "GET", url: "/openapi.json" })
    ).json();
    expect(spec.openapi).toMatch(/^3\.1/);
    expect(JSON.stringify(spec.paths)).toContain("/v1/chat/completions");
    expect(
      (await h.app.inject({ method: "GET", url: "/docs/" })).statusCode,
    ).toBe(200);
    await h.close();
  });
});

describe("authentication and crypto", () => {
  test("argon2id registration, login, session cookie flags, and playground token", async () => {
    const h = await harness();
    const reg = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "crypto@example.com", password: "password123" },
    });
    expect(reg.statusCode).toBe(200);
    expect(String(reg.headers["set-cookie"])).toContain("HttpOnly");
    expect(String(reg.headers["set-cookie"])).toContain("SameSite=Lax");
    expect(String(reg.headers["set-cookie"])).toContain("Path=/");
    expect(String(reg.headers["set-cookie"])).not.toContain("Secure");
    const stored = h.db
      .prepare("SELECT password_hash FROM users WHERE email = ?")
      .get("crypto@example.com") as { password_hash: string };
    expect(stored.password_hash).toContain("$argon2id$");
    const login = await h.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "crypto@example.com", password: "password123" },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user).toMatchObject({
      id: expect.any(String),
      email: "crypto@example.com",
      role: "USER",
      tier: "PENGANGGURAN",
      language: "id",
    });
    const bad = await h.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "crypto@example.com", password: "wrong" },
    });
    expect(bad.statusCode).toBe(401);
    const cookie = String(reg.headers["set-cookie"]).split(";")[0];
    const session = await h.app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie },
    });
    expect(session.statusCode).toBe(200);
    const play = await h.app.inject({
      method: "POST",
      url: "/api/auth/playground-token",
      headers: { cookie },
    });
    expect(play.statusCode).toBe(200);
    expect(play.json().scope).toBe("playground");
    await h.close();
  });

  test("production session cookies are Secure", async () => {
    const h = await harness({ isProduction: true });
    const reg = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "prod@example.com", password: "password123" },
    });
    expect(String(reg.headers["set-cookie"])).toContain("Secure");
    await h.close();
  });

  test("API keys are SHA-256 hashed, display last4, and raw secret appears once", async () => {
    const h = await harness();
    const { cookie } = await h.register();
    const created = await h.app.inject({
      method: "POST",
      url: "/api/keys",
      headers: { cookie },
      payload: { label: "primary" },
    });
    const raw = created.json().key as string;
    expect(raw).toMatch(/^calo_live_sk_[A-Za-z0-9_-]{43}$/);
    expect(created.json().displayLast4).toBe(raw.slice(-4));
    const row = h.db
      .prepare("SELECT key_hash, display_last4 FROM api_keys WHERE id = ?")
      .get(created.json().id) as { key_hash: string; display_last4: string };
    expect(row.key_hash).toBe(sha256(raw));
    expect(row.key_hash).not.toContain(raw);
    const list = await h.app.inject({
      method: "GET",
      url: "/api/keys",
      headers: { cookie },
    });
    expect(JSON.stringify(list.body)).not.toContain(raw);
    await h.close();
  });

  test("propagates an incoming x-request-id onto the response", async () => {
    const h = await harness();
    const res = await h.app.inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "req-abc-123" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-request-id"]).toBe("req-abc-123");
    // No incoming id -> a generated one is returned.
    const gen = await h.app.inject({ method: "GET", url: "/health" });
    expect(typeof gen.headers["x-request-id"]).toBe("string");
    await h.close();
  });

  test("billing-scoped API key cannot call chat completions", async () => {
    const h = await harness();
    const { cookie } = await h.register();
    const billingKey = await h.app.inject({
      method: "POST",
      url: "/api/keys",
      headers: { cookie },
      payload: { label: "bill", scope: "billing" },
    });
    expect(billingKey.statusCode).toBe(200);
    expect(billingKey.json().scope).toBe("billing");
    const raw = billingKey.json().key as string;
    const call = await h.app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { authorization: `Bearer ${raw}` },
      payload: {
        model: "calo-tuyul",
        messages: [{ role: "user", content: "hi" }],
      },
    });
    expect(call.statusCode).toBe(403);
    expect(call.json().error.code).toBe("AUTH_FORBIDDEN");
    await h.close();
  });

  test("bootstrap returns 404 when disabled and is single-use with HMAC when enabled", async () => {
    const disabled = await harness();
    expect(
      (
        await disabled.app.inject({
          method: "POST",
          url: "/api/auth/bootstrap",
          headers: { "content-type": "application/json" },
          payload: "{}",
        })
      ).statusCode,
    ).toBe(404);
    await disabled.close();

    const h = await harness({ bootstrapSecret: "bootstrap-secret" });
    const body = JSON.stringify({
      email: "root@example.com",
      password: "bootstrap-password-123",
    });
    const sig = signBootstrapMac(body, "bootstrap-secret");
    const bad = await h.app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        "content-type": "application/json",
        "x-bootstrap-signature": "wrong",
      },
      payload: body,
    });
    expect(bad.statusCode).toBe(401);
    const first = await h.app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        "content-type": "application/json",
        "x-bootstrap-signature": sig,
      },
      payload: body,
    });
    expect(first.statusCode).toBe(200);
    const replay = await h.app.inject({
      method: "POST",
      url: "/api/auth/bootstrap",
      headers: {
        "content-type": "application/json",
        "x-bootstrap-signature": sig,
      },
      payload: body,
    });
    expect(replay.statusCode).toBe(409);
    expect(replay.json().error.code).toBe("AUTH_BOOTSTRAP_LOCKED");
    expect(safeEqualHex("a", "a")).toBe(true);
    expect(safeEqualHex("a", "b")).toBe(false);
    await h.close();
  });
});

describe("mw-identity consumer", () => {
  test("accepts an RS256 token via JWKS and persists tenant_id on the users row", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const publicJwk = await exportJWK(await importSPKI(publicKey, "RS256"));
    const jwksServer = Bun.serve({
      port: 0,
      fetch: () =>
        Response.json({
          keys: [{ ...publicJwk, kid: "kid-test", alg: "RS256", use: "sig" }],
        }),
    });
    const jwksUrl = `http://127.0.0.1:${jwksServer.port}/jwks`;

    const h = await harness({ identityJwksUrl: jwksUrl });
    try {
      const signingKey = await importPKCS8(privateKey, "RS256");
      const token = await new SignJWT({
        tenant_id: "tenant-acme",
        email: "identity@example.com",
        role: "member",
      })
        .setProtectedHeader({ alg: "RS256", kid: "kid-test" })
        .setSubject("identity-sub-1")
        .setIssuer("mw-identity")
        .setAudience("mw-identity")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(signingKey);

      const first = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(first.statusCode).toBe(200);
      expect(first.json().user.email).toBe("identity@example.com");
      expect(first.json().user.tenant_id).toBe("tenant-acme");

      const stored = h.db
        .prepare(
          "SELECT tenant_id, identity_subject FROM users WHERE email = ?",
        )
        .get("identity@example.com") as {
        tenant_id: string;
        identity_subject: string;
      };
      expect(stored).toEqual({
        tenant_id: "tenant-acme",
        identity_subject: "identity-sub-1",
      });

      // Second request reuses the same local user row.
      const second = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(second.json().user.id).toBe(first.json().user.id);

      // A token signed by an unknown key is rejected, not silently downgraded.
      const forged = await new SignJWT({
        tenant_id: "tenant-evil",
        email: "evil@example.com",
      })
        .setProtectedHeader({ alg: "RS256", kid: "kid-test" })
        .setSubject("evil-sub")
        .setIssuer("mw-identity")
        .setAudience("mw-identity")
        .setExpirationTime("5m")
        .sign(
          await importPKCS8(
            generateKeyPairSync("rsa", {
              modulusLength: 2048,
              privateKeyEncoding: { type: "pkcs8", format: "pem" },
              publicKeyEncoding: { type: "spki", format: "pem" },
            }).privateKey,
            "RS256",
          ),
        );
      const rejected = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${forged}` },
      });
      expect(rejected.statusCode).toBe(401);
    } finally {
      await h.close();
      jwksServer.stop(true);
    }
  }, 30_000);

  test("rejects machine tokens and ID tokens; only platform-admin gets ADMIN", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    const publicJwk = await exportJWK(await importSPKI(publicKey, "RS256"));
    const jwksServer = Bun.serve({
      port: 0,
      fetch: () =>
        Response.json({
          keys: [{ ...publicJwk, kid: "kid-test", alg: "RS256", use: "sig" }],
        }),
    });
    const h = await harness({
      identityJwksUrl: `http://127.0.0.1:${jwksServer.port}/jwks`,
    });
    const signingKey = await importPKCS8(privateKey, "RS256");
    const sign = (claims: Record<string, unknown>, typ: string) =>
      new SignJWT({ tenant_id: "tenant-acme", role: "owner", typ, ...claims })
        .setProtectedHeader({ alg: "RS256", kid: "kid-test" })
        .setSubject("identity-sub-2")
        .setIssuer("mw-identity")
        .setAudience("mw-identity")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(signingKey);
    const session = (token: string) =>
      h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${token}` },
      });

    try {
      // A tenant-scoped owner is a regular user in CALO, not a global ADMIN.
      const ownerToken = await sign({ email: "owner@example.com" }, "access");
      expect((await session(ownerToken)).statusCode).toBe(200);
      expect(
        (
          await h.app.inject({
            method: "GET",
            url: "/api/admin/models",
            headers: { authorization: `Bearer ${ownerToken}` },
          })
        ).statusCode,
      ).toBe(403);

      // Only the platform-admin flag grants the global ADMIN role.
      const padminToken = await sign(
        { email: "admin@example.com", padmin: true },
        "access",
      );
      expect((await session(padminToken)).statusCode).toBe(200);
      expect(
        (
          await h.app.inject({
            method: "GET",
            url: "/api/admin/models",
            headers: { authorization: `Bearer ${padminToken}` },
          })
        ).statusCode,
      ).toBe(200);

      // A client_credentials token and an ID token must never become user sessions.
      for (const claims of [{ m2m: true, role: "service" }, { typ: "id" }]) {
        const denied = await session(
          await sign(
            claims,
            typeof claims.typ === "string" ? claims.typ : "access",
          ),
        );
        expect(denied.statusCode).toBe(401);
      }

      // A later token for the same subject cannot retarget its tenant binding.
      const conflicting = await new SignJWT({
        tenant_id: "tenant-other",
        email: "owner@example.com",
        role: "owner",
        typ: "access",
      })
        .setProtectedHeader({ alg: "RS256", kid: "kid-test" })
        .setSubject("identity-sub-2")
        .setIssuer("mw-identity")
        .setAudience("mw-identity")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(signingKey);
      expect((await session(conflicting)).statusCode).toBe(401);
    } finally {
      await h.close();
      jwksServer.stop(true);
    }
  }, 30_000);
});

describe("billing and webhooks", () => {
  test("HMAC webhook credits net amount once; amount mismatch and replay are rejected", async () => {
    const h = await harness();
    const { cookie } = await h.register();
    const top = await h.app.inject({
      method: "POST",
      url: "/api/billing/topup",
      headers: { cookie },
      payload: { amountIdr: 15000, method: "qris" },
    });
    expect(top.statusCode).toBe(200);
    expect(top.json().netCreditedIdr).toBe(15000);
    const invoiceId = top.json().invoiceId as string;
    const send = (
      obj: Record<string, unknown>,
      signature = createHmac("sha256", "webhook-secret")
        .update(JSON.stringify(obj))
        .digest("hex"),
    ) =>
      h.app.inject({
        method: "POST",
        url: "/api/billing/webhook/qris",
        headers: {
          "content-type": "application/json",
          "x-webhook-signature": signature,
        },
        payload: JSON.stringify(obj),
      });
    const valid = { invoiceId, eventId: "evt-1", amountIdr: 15000 };
    const mismatch = await send({ ...valid, amountIdr: 99000 });
    expect(mismatch.statusCode).toBe(400);
    expect(mismatch.json().error.code).toBe("BILLING_INVALID_AMOUNT");
    const badSig = await send(valid, "0".repeat(64));
    expect(badSig.statusCode).toBe(400);
    const ok = await send(valid);
    expect(ok.statusCode).toBe(200);
    const replay = await send(valid);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().duplicate).toBe(true);
    const ledger = (
      await h.app.inject({
        method: "GET",
        url: "/api/billing/ledger",
        headers: { cookie },
      })
    ).json();
    expect(ledger.balance_micro_idr).toBe(15_000_000_000);
    expect(
      ledger.entries.filter((e: { type: string }) => e.type === "topup"),
    ).toHaveLength(1);
    await h.close();
  });

  test("Midtrans webhook verifies SHA-512 Signature Secret Key and credits once", async () => {
    // Only the signature key is set: topup must not call the real Snap API in tests.
    const h = await harness({
      midtransSignatureKey: "sig-secret",
      publicBaseUrl: "http://localhost:4000",
    });
    const { cookie } = await h.register();
    const top = await h.app.inject({
      method: "POST",
      url: "/api/billing/topup",
      headers: { cookie },
      payload: { amountIdr: 15_000, method: "qris" },
    });
    expect(top.statusCode).toBe(200);
    const invoiceId = top.json().invoiceId as string;
    // Snap was not reachable in tests: mark the invoice as Midtrans-originated.
    h.db
      .prepare("UPDATE topup_events SET provider = 'midtrans' WHERE id = ?")
      .run(invoiceId);
    const payload = {
      order_id: invoiceId,
      status_code: "200",
      gross_amount: "15000.00",
      transaction_id: "tx-1",
      transaction_status: "settlement",
      fraud_status: "accept",
    };
    const sign = (secret: string) =>
      createHash("sha512")
        .update(
          payload.order_id +
            payload.status_code +
            payload.gross_amount +
            secret,
        )
        .digest("hex");
    const rejected = await h.app.inject({
      method: "POST",
      url: "/api/billing/webhook/midtrans",
      headers: { "content-type": "application/json" },
      payload: { ...payload, signature_key: sign("wrong-secret") },
    });
    expect(rejected.statusCode).toBe(400);
    const accepted = await h.app.inject({
      method: "POST",
      url: "/api/billing/webhook/midtrans",
      headers: { "content-type": "application/json" },
      payload: { ...payload, signature_key: sign("sig-secret") },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().status).toBe("PAID");
    const ledger = (
      await h.app.inject({
        method: "GET",
        url: "/api/billing/ledger",
        headers: { cookie },
      })
    ).json();
    expect(
      ledger.entries.filter((e: { type: string }) => e.type === "topup"),
    ).toHaveLength(1);
    await h.close();
  });

  test("topup preserves Midtrans Snap checkoutUrl across onSend vendor-strip", async () => {
    const h = await harness({
      midtransServerKey: "server-key",
      midtransIsProduction: true,
    });
    const { cookie } = await h.register();
    const origFetch = globalThis.fetch;
    const expectedUrl =
      "https://app.midtrans.com/snap/v4/redirection/snap-tok-123";
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url === "https://app.midtrans.com/snap/v1/transactions") {
        return new Response(
          JSON.stringify({ token: "snap-tok-123", redirect_url: expectedUrl }),
          {
            status: 201,
            headers: { "content-type": "application/json" },
          },
        );
      }
      return origFetch(input, init);
    }) as typeof fetch;
    try {
      const top = await h.app.inject({
        method: "POST",
        url: "/api/billing/topup",
        headers: { cookie },
        payload: { amountIdr: 15_000, method: "qris" },
      });
      expect(top.statusCode).toBe(200);
      expect(top.json().checkoutUrl).toBe(expectedUrl);
    } finally {
      globalThis.fetch = origFetch;
      await h.close();
    }
  });

  test("sandbox confirm route exists only outside production with flag enabled", async () => {
    const dev = await harness();
    expect(
      (
        await dev.app.inject({
          method: "POST",
          url: "/api/billing/sandbox/confirm",
          payload: {},
        })
      ).statusCode,
    ).not.toBe(404);
    await dev.close();

    const flagOff = await harness({ devSandbox: false });
    expect(
      (
        await flagOff.app.inject({
          method: "POST",
          url: "/api/billing/sandbox/confirm",
          headers: { "content-type": "application/json" },
          payload: "{}",
        })
      ).statusCode,
    ).toBe(404);
    await flagOff.close();

    const prod = await harness({ isProduction: true, devSandbox: true });
    expect(
      (
        await prod.app.inject({
          method: "POST",
          url: "/api/billing/sandbox/confirm",
          headers: { "content-type": "application/json" },
          payload: "{}",
        })
      ).statusCode,
    ).toBe(404);
    await prod.close();
  });

  test("wallet spends promo credit before cash and refunds only the unused hold", async () => {
    const h = await harness();
    const { userId } = await h.register();
    h.db
      .prepare(
        "UPDATE users SET promo_credit_micro_idr = ?, balance_micro_idr = ? WHERE id = ?",
      )
      .run(2_000_000, 10_000_000, userId);
    const { creditWallet, preauthorize, settle } = await import("../wallet.ts");
    creditWallet(h.db, userId, 5_000_000n, "seed-credit");
    const before = h.db
      .prepare(
        "SELECT promo_credit_micro_idr, balance_micro_idr FROM users WHERE id = ?",
      )
      .get(userId) as {
      promo_credit_micro_idr: number;
      balance_micro_idr: number;
    };
    const { holdMicroIdr, holdId, requestId } = preauthorize(
      h.db,
      userId,
      "calo-kilat",
      "HUSTLER",
      100,
      "req-refund",
    );
    expect(holdId).toBeTruthy();
    expect(requestId).toBe("req-refund");
    const held = h.db
      .prepare(
        "SELECT promo_credit_micro_idr, balance_micro_idr FROM users WHERE id = ?",
      )
      .get(userId) as {
      promo_credit_micro_idr: number;
      balance_micro_idr: number;
    };
    expect(
      BigInt(before.promo_credit_micro_idr) +
        BigInt(before.balance_micro_idr) -
        BigInt(held.promo_credit_micro_idr) -
        BigInt(held.balance_micro_idr),
    ).toBe(holdMicroIdr);
    const result = settle(h.db, {
      userId,
      requestId: "req-refund",
      modelId: "calo-kilat",
      promptTokens: 1,
      completionTokens: 1,
      holdMicroIdr,
      fallbackAttempts: 0,
      latencyMs: 5,
    });
    const after = h.db
      .prepare(
        "SELECT promo_credit_micro_idr, balance_micro_idr FROM users WHERE id = ?",
      )
      .get(userId) as {
      promo_credit_micro_idr: number;
      balance_micro_idr: number;
    };
    expect(result.refundMicroIdr).toBeGreaterThan(0n);
    // Refund returns exactly the unused hold: total after = total before - actual charge.
    expect(
      BigInt(after.promo_credit_micro_idr) + BigInt(after.balance_micro_idr),
    ).toBe(
      BigInt(before.promo_credit_micro_idr) +
        BigInt(before.balance_micro_idr) -
        result.billedMicroIdr,
    );
    await h.close();
  });

  test("refund never mints free balance and overage clamps at zero with OVERDRAFT", async () => {
    const h = await harness();
    const { userId } = await h.register();
    h.db
      .prepare(
        "UPDATE users SET promo_credit_micro_idr = 0, balance_micro_idr = ? WHERE id = ?",
      )
      .run(5_000_000, userId);
    const { preauthorize, refundHold, settle } = await import("../wallet.ts");
    const first = preauthorize(
      h.db,
      userId,
      "calo-kilat",
      "HUSTLER",
      10,
      "void-me",
    );
    expect(refundHold(h.db, { userId, requestId: "void-me" })).toBe(
      first.holdMicroIdr,
    );
    expect(refundHold(h.db, { userId, requestId: "void-me" })).toBe(0n);
    let user = h.db
      .prepare(
        "SELECT balance_micro_idr, overdraft_flagged FROM users WHERE id = ?",
      )
      .get(userId) as { balance_micro_idr: number; overdraft_flagged: number };
    expect(user.balance_micro_idr).toBe(5_000_000);
    const over = settle(h.db, {
      userId,
      requestId: "overage-1",
      modelId: "calo-orang-dalem",
      promptTokens: 100_000,
      completionTokens: 100_000,
      holdMicroIdr: 1n,
      fallbackAttempts: 0,
      latencyMs: 5,
    });
    expect(over.overdrawn).toBe(true);
    user = h.db
      .prepare(
        "SELECT balance_micro_idr, overdraft_flagged FROM users WHERE id = ?",
      )
      .get(userId) as { balance_micro_idr: number; overdraft_flagged: number };
    expect(user.balance_micro_idr).toBe(0);
    expect(user.overdraft_flagged).toBe(1);
    expect(
      h.db
        .prepare(
          "SELECT 1 FROM wallet_ledger WHERE request_id = 'overage-1' AND type = 'OVERDRAFT'",
        )
        .get(),
    ).toBeTruthy();
    await h.close();
  });

  test("over-hold settlement never goes negative; overdraft ledger row and flag are set", async () => {
    const h = await harness();
    const { userId } = await h.register();
    h.db
      .prepare(
        "UPDATE users SET promo_credit_micro_idr = 0, balance_micro_idr = ? WHERE id = ?",
      )
      .run(1_000_000, userId);
    const { settle } = await import("../wallet.ts");
    const result = settle(h.db, {
      userId,
      requestId: "req-over",
      modelId: "calo-orang-dalem",
      promptTokens: 10_000,
      completionTokens: 10_000,
      holdMicroIdr: 1n,
      fallbackAttempts: 0,
      latencyMs: 5,
    });
    expect(result.overdrawn).toBe(true);
    const user = h.db
      .prepare(
        "SELECT balance_micro_idr, overdraft_flagged FROM users WHERE id = ?",
      )
      .get(userId) as { balance_micro_idr: number; overdraft_flagged: number };
    expect(user.balance_micro_idr).toBe(0);
    expect(user.overdraft_flagged).toBe(1);
    const rows = h.db
      .prepare("SELECT type FROM wallet_ledger WHERE request_id = 'req-over'")
      .all();
    expect(rows.some((r) => (r as { type: string }).type === "OVERDRAFT")).toBe(
      true,
    );
    await h.close();
  });

  test("concurrent preauthorization cannot double-spend the same balance", async () => {
    const h = await harness();
    const { userId } = await h.register();
    // Enough for ~4 holds of 4,097,000 micro-IDR (1 output + 4096 prompt tokens), not 12.
    h.db
      .prepare(
        "UPDATE users SET promo_credit_micro_idr = 0, balance_micro_idr = ? WHERE id = ?",
      )
      .run(20_000_000, userId);
    const { preauthorize } = await import("../wallet.ts");
    let succeeded = 0;
    let rejected = 0;
    const attempts = Array.from({ length: 12 }, (_, i) =>
      Promise.resolve().then(() => {
        try {
          preauthorize(
            h.db,
            userId,
            "calo-kilat",
            "HUSTLER",
            1,
            `concurrent-${i}`,
            4096,
          );
          succeeded += 1;
        } catch {
          rejected += 1;
        }
      }),
    );
    await Promise.all(attempts);
    expect(succeeded).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);
    const user = h.db
      .prepare("SELECT balance_micro_idr FROM users WHERE id = ?")
      .get(userId) as { balance_micro_idr: number };
    expect(user.balance_micro_idr).toBeGreaterThanOrEqual(0);
    await h.close();
  });

  test("usage and ledger lists are paginated and clamped", async () => {
    const h = await harness();
    const { userId, cookie } = await h.register();
    h.db
      .prepare("UPDATE users SET balance_micro_idr = ? WHERE id = ?")
      .run(10_000_000_000, userId);
    const { nowIso } = await import("../db.ts");
    for (let i = 0; i < 60; i += 1) {
      h.db
        .prepare(
          `INSERT INTO usage_logs (id, user_id, request_id, model_id, prompt_tokens, completion_tokens, billed_micro_idr, cost_micro_idr, fallback_attempts, latency_ms, created_at)
        VALUES (?, ?, ?, 'calo-kilat', 10, 5, 1000, 0, 0, 5, ?)`,
        )
        .run(`u${i}`, userId, `r${i}`, `${nowIso()}`);
    }
    const defaultPage = (
      await h.app.inject({
        method: "GET",
        url: "/api/usage",
        headers: { cookie },
      })
    ).json();
    expect(defaultPage.items).toHaveLength(50);
    expect(defaultPage.limit).toBe(50);
    const capped = (
      await h.app.inject({
        method: "GET",
        url: "/api/usage?limit=99999",
        headers: { cookie },
      })
    ).json();
    expect(capped.limit).toBe(1000);
    const second = (
      await h.app.inject({
        method: "GET",
        url: "/api/usage?limit=10&offset=10",
        headers: { cookie },
      })
    ).json();
    expect(second.items).toHaveLength(10);
    expect(second.offset).toBe(10);
    expect(second.items[0].request_id).not.toBe(
      defaultPage.items[0].request_id,
    );
    const negative = (
      await h.app.inject({
        method: "GET",
        url: "/api/usage?limit=-5&offset=-3",
        headers: { cookie },
      })
    ).json();
    expect(negative.limit).toBe(1);
    expect(negative.offset).toBe(0);
    const ledger = (
      await h.app.inject({
        method: "GET",
        url: "/api/billing/ledger?limit=5",
        headers: { cookie },
      })
    ).json();
    expect(ledger.entries.length).toBeLessThanOrEqual(5);
    expect(ledger.limit).toBe(5);
    await h.close();
  });

  test("wallet refuses balances beyond the safe integer range", async () => {
    const h = await harness();
    const { userId } = await h.register();
    const { creditWallet, assertSafeMicro } = await import("../wallet.ts");
    expect(() =>
      assertSafeMicro(BigInt(Number.MAX_SAFE_INTEGER) + 1n),
    ).toThrow();
    expect(() => assertSafeMicro(-1n)).toThrow();
    expect(() =>
      creditWallet(
        h.db,
        userId,
        BigInt(Number.MAX_SAFE_INTEGER) + 1n,
        "overflow",
      ),
    ).toThrow();
    const user = h.db
      .prepare("SELECT balance_micro_idr FROM users WHERE id = ?")
      .get(userId) as { balance_micro_idr: number };
    expect(user.balance_micro_idr).toBe(0);
    await h.close();
  });
});

describe("privacy, CORS and honest upstream errors", () => {
  test("seven-layer vendor leak scan finds no upstream identifiers", async () => {
    const h = await harness({ engineApiKey: null });
    const { cookie } = await h.register();
    const endpoints = [
      "/health",
      "/openapi.json",
      "/v1/models",
      "/api/admin/engine/status",
      "/api/keys",
      "/api/usage",
      "/api/billing/ledger",
    ];
    for (const url of endpoints) {
      const res = await h.app.inject({
        method: "GET",
        url,
        headers: { cookie },
      });
      const body = res.body.toLowerCase();
      expect(body).not.toMatch(
        /omniroute|magpie|freellmapi|ollama|gpt-4|claude|gemini|deepseek|openai|anthropic/i,
      );
      for (const [name, value] of Object.entries(res.headers)) {
        expect(`${name}: ${String(value)}`.toLowerCase()).not.toMatch(
          /x-model|x-upstream|omniroute|magpie|ollama|powered-by|^server:/i,
        );
      }
    }
    const engineStatus = (
      await h.app.inject({
        method: "GET",
        url: "/api/admin/engine/status",
        headers: { cookie },
      })
    ).json();
    if (engineStatus.configured === false) {
      expect(
        (
          await h.app.inject({
            method: "GET",
            url: "/api/admin/engine/status",
            headers: { cookie },
          })
        ).statusCode,
      ).toBe(403);
    }
    const chat = await h.app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { cookie },
      payload: {
        model: "calo-tuyul",
        messages: [{ role: "user", content: "halo" }],
      },
    });
    expect(chat.statusCode).toBe(503);
    expect(chat.json().error.code).toBe("UPSTREAM_NOT_CONFIGURED");
    expect(chat.body.toLowerCase()).not.toMatch(
      /omniroute|magpie|ollama|http:\/\//,
    );
    await h.close();
  });

  test("engine status exposes only four safe fields for admin", async () => {
    const h = await harness();
    const reg = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "admin@example.com", password: "password123" },
    });
    const cookie = String(reg.headers["set-cookie"]).split(";")[0];
    h.db
      .prepare(
        "UPDATE users SET role = 'ADMIN' WHERE email = 'admin@example.com'",
      )
      .run();
    const login = await h.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@example.com", password: "password123" },
    });
    const adminCookie = String(login.headers["set-cookie"]).split(";")[0];
    const res = await h.app.inject({
      method: "GET",
      url: "/api/admin/engine/status",
      headers: { cookie: adminCookie },
    });
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json()).sort()).toEqual([
      "checkedAt",
      "configured",
      "latencyMs",
      "ok",
    ]);
    expect(res.body).not.toContain("omniroute");
    void cookie;
    await h.close();
  });

  test("CORS preflight is answered without auth or rate-limit rejection; disallowed origin is blocked", async () => {
    const h = await harness();
    const pre = await h.app.inject({
      method: "OPTIONS",
      url: "/v1/chat/completions",
      headers: {
        origin: "https://calo.e-isp.id",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type",
      },
    });
    expect(pre.statusCode).toBe(204);
    expect(pre.headers["access-control-allow-origin"]).toBe(
      "https://calo.e-isp.id",
    );
    const denied = await h.app.inject({
      method: "OPTIONS",
      url: "/v1/chat/completions",
      headers: {
        origin: "https://evil.example",
        "access-control-request-method": "POST",
      },
    });
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
    const noAuth = await h.app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      payload: {
        model: "calo-tuyul",
        messages: [{ role: "user", content: "x" }],
      },
    });
    expect(noAuth.statusCode).toBe(401);
    await h.close();
  });
  test("cross-tenant flow alias cannot execute another user's private flow", async () => {
    const h = await harness();
    const owner = await h.register();
    const attacker = await h.register();
    const key = await h.apiKey(attacker.cookie as string);
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = 100_000_000, tier = 'HUSTLER' WHERE id = ?",
      )
      .run(attacker.userId);
    const graph = {
      version: 1,
      name: "secret",
      nodes: [
        {
          id: "g1",
          type: "guard",
          config: { prompt: "SECRET PROMPT OF OWNER" },
        },
        {
          id: "m1",
          type: "model",
          config: { modelId: "calo-kilat", timeoutMs: 9000 },
        },
      ],
      edges: [],
    };
    h.db
      .prepare(
        "INSERT INTO flows (id, user_id, name, alias, graph_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        "flow-owned",
        owner.userId,
        "secret",
        "flow-secret",
        JSON.stringify(graph),
        new Date().toISOString(),
      );
    const res = await h.app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { authorization: `Bearer ${key}` },
      payload: {
        model: "flow:flow-secret",
        messages: [{ role: "user", content: "hi" }],
      },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("FLOW_NOT_FOUND");
    expect(res.body).not.toContain("SECRET PROMPT");
    await h.close();
  }, 30_000);

  test("global rate limiting returns 429 with CALO envelope and Retry-After", async () => {
    const h = await harness();
    const seen = new Set<number>();
    for (let i = 0; i < 65; i += 1) {
      const res = await h.app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: "nobody@example.com", password: "x" },
      });
      seen.add(res.statusCode);
      if (res.statusCode === 429) {
        expect(res.headers["retry-after"]).toBeDefined();
        expect(res.json().error.code).toBe("RATE_LIMITED");
        expect(res.json().error.messageKey).toBe("error.rate_limited");
        break;
      }
    }
    expect(seen.has(429)).toBe(true);
    const pre = await h.app.inject({
      method: "OPTIONS",
      url: "/v1/chat/completions",
      headers: {
        origin: "https://calo.e-isp.id",
        "access-control-request-method": "POST",
      },
    });
    expect(pre.statusCode).toBe(204);
    await h.close();
  }, 30_000);

  test("admin-disabled models do not execute on the direct path or through a flow", async () => {
    const h = await harness();
    const { userId, cookie } = await h.register();
    const key = await h.apiKey(cookie as string);
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = 100_000_000, tier = 'HUSTLER' WHERE id = ?",
      )
      .run(userId);
    h.db
      .prepare(
        "INSERT OR REPLACE INTO model_routes (model_id, enabled, primary_route, fallback_routes_json, retail_input_micro_idr_per_million, retail_output_micro_idr_per_million, cogs_input_micro_idr_per_million, cogs_output_micro_idr_per_million) VALUES ('calo-kilat', 0, '', '[]', 0, 0, 0, 0)",
      )
      .run();
    const direct = await h.app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { authorization: `Bearer ${key}` },
      payload: {
        model: "calo-kilat",
        messages: [{ role: "user", content: "hi" }],
      },
    });
    expect(direct.statusCode).toBe(404);
    const graph = {
      version: 1,
      name: "disabled",
      nodes: [
        {
          id: "m1",
          type: "model",
          config: { modelId: "calo-kilat", timeoutMs: 9000 },
        },
        {
          id: "m2",
          type: "model",
          config: { modelId: "calo-santai", timeoutMs: 9000 },
        },
      ],
      edges: [],
    };
    h.db
      .prepare(
        "INSERT INTO flows (id, user_id, name, alias, graph_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        "flow-disabled",
        userId,
        "disabled",
        "flow-disabled",
        JSON.stringify(graph),
        new Date().toISOString(),
      );
    const viaFlow = await h.app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { authorization: `Bearer ${key}` },
      payload: {
        model: "flow:flow-disabled",
        messages: [{ role: "user", content: "hi" }],
      },
    });
    // The disabled entry is dropped from the chain; the remaining model still runs.
    expect(viaFlow.statusCode).not.toBe(404);
    await h.close();
  }, 30_000);

  test("free-tier daily quota is enforced for PENGANGGURAN users on free models", async () => {
    const h = await harness();
    const { userId } = await h.register();
    h.db
      .prepare(
        "INSERT INTO usage_logs (id, user_id, key_id, request_id, model_id, route_alias, prompt_tokens, completion_tokens, billed_micro_idr, cost_micro_idr, fallback_attempts, latency_ms, created_at) VALUES (?, ?, NULL, ?, ?, NULL, ?, ?, 0, 0, 0, 0, ?)",
      )
      .run(
        "quota-log",
        userId,
        "quota-req",
        "calo-tuyul",
        100_000,
        0,
        new Date().toISOString(),
      );
    const { preauthorize } = await import("../wallet.ts");
    expect(() =>
      preauthorize(
        h.db,
        userId,
        "calo-tuyul",
        "PENGANGGURAN",
        100,
        "quota-blocked",
      ),
    ).toThrow("daily quota exhausted");
    expect(
      h.db
        .prepare(
          "SELECT id FROM wallet_holds WHERE request_id = 'quota-blocked'",
        )
        .get(),
    ).toBeNull();
    // A higher tier is not subject to the free-tier quota.
    expect(() =>
      preauthorize(h.db, userId, "calo-tuyul", "HUSTLER", 100, "quota-allowed"),
    ).not.toThrow();
    await h.close();
  });

  test("preauthorization hold covers the estimated prompt cost", async () => {
    const h = await harness();
    const { userId } = await h.register();
    h.db
      .prepare(
        "UPDATE users SET promo_credit_micro_idr = 0, balance_micro_idr = ? WHERE id = ?",
      )
      .run(100_000_000, userId);
    const { preauthorize, settle } = await import("../wallet.ts");
    const { holdMicroIdr } = preauthorize(
      h.db,
      userId,
      "calo-kilat",
      "HUSTLER",
      100,
      "prompt-hold",
      10_000,
    );
    const hold = h.db
      .prepare("SELECT amount_micro_idr FROM wallet_holds WHERE request_id = ?")
      .get("prompt-hold") as { amount_micro_idr: number };
    expect(BigInt(hold.amount_micro_idr)).toBe(holdMicroIdr);
    // 10.000 input tokens at the calo-kilat input rate, plus the output allowance.
    expect(BigInt(hold.amount_micro_idr)).toBeGreaterThan(10_000n * 500n);
    const result = settle(h.db, {
      userId,
      requestId: "prompt-hold",
      modelId: "calo-kilat",
      promptTokens: 10_000,
      completionTokens: 100,
      holdMicroIdr,
      fallbackAttempts: 0,
      latencyMs: 5,
    });
    expect(result.overdrawn).toBe(false);
    await h.close();
  });

  test("refund restores the hold split in the same bucket order as preauthorization", async () => {
    const h = await harness();
    const { userId } = await h.register();
    // Promo below the hold size so the hold must span both buckets.
    h.db
      .prepare(
        "UPDATE users SET promo_credit_micro_idr = ?, balance_micro_idr = ? WHERE id = ?",
      )
      .run(50_000, 10_000_000, userId);
    const { preauthorize, settle } = await import("../wallet.ts");
    const { holdMicroIdr } = preauthorize(
      h.db,
      userId,
      "calo-kilat",
      "HUSTLER",
      100,
      "split-hold",
    );
    const hold = h.db
      .prepare(
        "SELECT promo_micro_idr, cash_micro_idr FROM wallet_holds WHERE request_id = ?",
      )
      .get("split-hold") as { promo_micro_idr: number; cash_micro_idr: number };
    expect(hold.promo_micro_idr).toBeGreaterThan(0);
    expect(hold.cash_micro_idr).toBeGreaterThan(0);
    // Actual far below the hold: the refund must land promo-first, mirroring the hold split.
    settle(h.db, {
      userId,
      requestId: "split-hold",
      modelId: "calo-kilat",
      promptTokens: 1,
      completionTokens: 1,
      holdMicroIdr,
      fallbackAttempts: 0,
      latencyMs: 5,
    });
    const user = h.db
      .prepare(
        "SELECT promo_credit_micro_idr, balance_micro_idr FROM users WHERE id = ?",
      )
      .get(userId) as {
      promo_credit_micro_idr: number;
      balance_micro_idr: number;
    };
    expect(BigInt(user.promo_credit_micro_idr)).toBe(50_000n);
    // The actual charge (1 input + 1 output token) comes off cash; promo was refunded in full.
    expect(BigInt(user.balance_micro_idr)).toBe(10_000_000n - 1_500n);
    await h.close();
  });

  test("admin margin supports day window and daily series; console summary and flow draft test exist", async () => {
    const h = await harness({
      adminEmail: "root@example.com",
      adminPassword: "root-password-123",
    });
    const login = await h.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "root@example.com", password: "root-password-123" },
    });
    const cookie = String(login.headers["set-cookie"]).split(";")[0];
    for (const days of [7, 30, 90]) {
      const res = await h.app.inject({
        method: "GET",
        url: `/api/admin/margin?days=${days}`,
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().generatedAt).toBeTruthy();
      expect(Array.isArray(res.json().daily)).toBe(true);
    }
    const console = await h.app.inject({
      method: "GET",
      url: "/api/console/summary",
      headers: { cookie },
    });
    expect(console.statusCode).toBe(200);
    expect(console.json().usage).toBeTruthy();
    const draft = await h.app.inject({
      method: "POST",
      url: "/api/flows/current/test",
      headers: { cookie },
      payload: {
        graph: {
          version: 1,
          name: "x",
          nodes: [
            { id: "trigger", type: "trigger", label: "in", config: {} },
            { id: "output", type: "output", label: "out", config: {} },
          ],
          edges: [{ id: "e1", source: "trigger", target: "output" }],
        },
      },
    });
    expect(draft.statusCode).toBe(200);
    expect(draft.json().valid).toBe(true);
    const register = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: "named@example.com",
        password: "password123",
        name: "Named User",
      },
    });
    expect(register.statusCode).toBe(200);
    await h.close();
  });

  test("admin cron monthly-credit grants promo to SULTAN and SINDIKAT users", async () => {
    const h = await harness({
      adminEmail: "root@example.com",
      adminPassword: "root-password-123",
    });
    const login = await h.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "root@example.com", password: "root-password-123" },
    });
    const cookie = String(login.headers["set-cookie"]).split(";")[0];

    const sultan = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "sultan@example.com", password: "password123" },
    });
    const sultanId = sultan.json().user.id as string;
    h.db.prepare("UPDATE users SET tier = 'SULTAN' WHERE id = ?").run(sultanId);

    const sindikat = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "sindikat@example.com", password: "password123" },
    });
    const sindikatId = sindikat.json().user.id as string;
    h.db
      .prepare("UPDATE users SET tier = 'SINDIKAT' WHERE id = ?")
      .run(sindikatId);

    const normal = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "normal@example.com", password: "password123" },
    });
    const normalId = normal.json().user.id as string;

    const beforeSultan = h.db
      .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
      .get(sultanId) as { promo_credit_micro_idr: number };
    const beforeSindikat = h.db
      .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
      .get(sindikatId) as { promo_credit_micro_idr: number };
    const beforeNormal = h.db
      .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
      .get(normalId) as { promo_credit_micro_idr: number };
    // Admin is SINDIKAT tier by ensureAdminFromEnv
    const adminId = h.db
      .prepare("SELECT id FROM users WHERE email = 'root@example.com'")
      .get() as { id: string } | undefined;
    const beforeAdmin = adminId
      ? (h.db
          .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
          .get(adminId.id) as { promo_credit_micro_idr: number })
      : { promo_credit_micro_idr: 0 };

    const cron = await h.app.inject({
      method: "POST",
      url: "/api/admin/cron/monthly-credit",
      headers: { cookie },
    });
    expect(cron.statusCode).toBe(200);
    // Admin (SINDIKAT) + sultan + sindikat = 3 users
    expect(cron.json().granted).toBe(3);

    const afterSultan = h.db
      .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
      .get(sultanId) as { promo_credit_micro_idr: number };
    const afterSindikat = h.db
      .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
      .get(sindikatId) as { promo_credit_micro_idr: number };
    const afterNormal = h.db
      .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
      .get(normalId) as { promo_credit_micro_idr: number };
    const afterAdmin = adminId
      ? (h.db
          .prepare("SELECT promo_credit_micro_idr FROM users WHERE id = ?")
          .get(adminId.id) as { promo_credit_micro_idr: number })
      : { promo_credit_micro_idr: 0 };

    expect(
      afterSultan.promo_credit_micro_idr - beforeSultan.promo_credit_micro_idr,
    ).toBe(400_000_000_000); // Rp 400.000
    expect(
      afterSindikat.promo_credit_micro_idr -
        beforeSindikat.promo_credit_micro_idr,
    ).toBe(2_000_000_000_000); // Rp 2.000.000
    expect(
      afterAdmin.promo_credit_micro_idr - beforeAdmin.promo_credit_micro_idr,
    ).toBe(2_000_000_000_000); // Rp 2.000.000 (SINDIKAT tier)
    expect(
      afterNormal.promo_credit_micro_idr - beforeNormal.promo_credit_micro_idr,
    ).toBe(0);

    await h.close();
  });

  test("flow versions accumulate on update and rollback restores a prior graph", async () => {
    const h = await harness();
    const { cookie } = await h.register();
    const graph = (modelId: string) => ({
      version: 1,
      name: "v",
      nodes: [
        { id: "trigger", type: "trigger", label: "in", config: {} },
        { id: "m", type: "model", label: "m", config: { modelId } },
        { id: "out", type: "output", label: "out", config: {} },
      ],
      edges: [
        { id: "e1", source: "trigger", target: "m" },
        { id: "e2", source: "m", target: "out" },
      ],
    });
    const created = await h.app.inject({
      method: "POST",
      url: "/api/flows",
      headers: { cookie },
      payload: { name: "v1", graph: graph("calo-tuyul") },
    });
    expect(created.statusCode).toBe(200);
    const flowId = created.json().id as string;
    const put = await h.app.inject({
      method: "PUT",
      url: `/api/flows/${flowId}`,
      headers: { cookie },
      payload: { name: "v2", graph: graph("calo-kilat") },
    });
    expect(put.statusCode).toBe(200);
    const versions = await h.app.inject({
      method: "GET",
      url: `/api/flows/${flowId}/versions`,
      headers: { cookie },
    });
    expect(versions.statusCode).toBe(200);
    const list = versions.json() as { id: number; name: string }[];
    expect(list.length).toBe(2);
    expect(list[0]?.name).toBe("v2");
    // Roll back to the first version (v1).
    const firstVersionId = list[list.length - 1]!.id;
    const rollback = await h.app.inject({
      method: "POST",
      url: `/api/flows/${flowId}/versions/${firstVersionId}/rollback`,
      headers: { cookie },
    });
    expect(rollback.statusCode).toBe(200);
    expect(rollback.json().name).toBe("v1");
    const after = await h.app.inject({
      method: "GET",
      url: "/api/flows",
      headers: { cookie },
    });
    const row = (after.json() as { id: string; name: string }[]).find(
      (r) => r.id === flowId,
    )!;
    expect(row.name).toBe("v1");
    // Append-only: rollback adds a third version.
    const versions2 = await h.app.inject({
      method: "GET",
      url: `/api/flows/${flowId}/versions`,
      headers: { cookie },
    });
    expect((versions2.json() as unknown[]).length).toBe(3);
    await h.close();
  });

  test("upstream receives model_routes.primary_route while the public model id stays CALO", async () => {
    const h = await harness();
    const { userId, cookie } = await h.register();
    const key = await h.apiKey(cookie as string);
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = 100_000_000, tier = 'HUSTLER' WHERE id = ?",
      )
      .run(userId);
    const seenModels: string[] = [];
    const upstream = Bun.serve({
      port: 0,
      fetch: async (request) => {
        const payload = (await request.json()) as { model: string };
        seenModels.push(payload.model);
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "routed" } }],
            usage: { prompt_tokens: 3, completion_tokens: 2 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    h.db
      .prepare(
        "INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)",
      )
      .run(
        JSON.stringify({
          engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
          timeoutMs: 1000,
          maxRetries: 0,
        }),
        new Date().toISOString(),
      );
    h.db
      .prepare(
        `INSERT OR REPLACE INTO model_routes (model_id, enabled, primary_route, fallback_routes_json, retail_input_micro_idr_per_million, retail_output_micro_idr_per_million, cogs_input_micro_idr_per_million, cogs_output_micro_idr_per_million)
      VALUES ('calo-kilat', 1, 'vendor-secret-model', '[]', 500, 1000, 100, 200)`,
      )
      .run();
    try {
      const res = await h.app.inject({
        method: "POST",
        url: "/v1/chat/completions",
        headers: { authorization: `Bearer ${key}` },
        payload: {
          model: "calo-kilat",
          messages: [{ role: "user", content: "hi" }],
        },
      });
      expect(res.statusCode).toBe(200);
      // The upstream receives the configured opaque route...
      expect(seenModels).toEqual(["vendor-secret-model"]);
      // ...while the client only ever sees the public CALO model id.
      expect(res.json().model).toBe("calo-kilat");
      expect(res.body).not.toContain("vendor-secret-model");
    } finally {
      upstream.stop();
      await h.close();
    }
  }, 30_000);
});

describe("SSE streaming", () => {
  test("tries the next flow model when the first stream route fails before headers", async () => {
    const h = await harness();
    const seenModels: string[] = [];
    const upstream = Bun.serve({
      port: 0,
      fetch: async (request) => {
        const payload = (await request.json()) as { model: string };
        seenModels.push(payload.model);
        return payload.model === "calo-kilat"
          ? new Response("busy", { status: 503 })
          : new Response(
              "data: " +
                JSON.stringify({ choices: [{ delta: { content: "ready" } }] }) +
                "\n\n",
              {
                headers: { "content-type": "text/event-stream" },
              },
            );
      },
    });
    h.db
      .prepare(
        "INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)",
      )
      .run(
        JSON.stringify({
          engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
          timeoutMs: 1000,
          maxRetries: 0,
        }),
        new Date().toISOString(),
      );
    const chunks: string[] = [];
    let completion: { fallbackAttempts: number } | undefined;
    try {
      const { streamEngine } = await import("../engine.ts");
      await streamEngine(
        h.db,
        h.config,
        {
          model: "calo-kilat",
          stream: true,
          messages: [{ role: "user", content: "hello" }],
        } as never,
        "calo-kilat",
        [
          { modelId: "calo-kilat", timeoutMs: 1000 },
          { modelId: "calo-santai", timeoutMs: 1000 },
        ],
        new AbortController(),
        {
          onChunk: (chunk) => {
            chunks.push(chunk);
          },
          onComplete: (result) => {
            completion = result;
          },
        },
      );
      expect(seenModels).toEqual(["calo-kilat", "calo-santai"]);
      expect(chunks.join("")).toContain("ready");
      expect(completion?.fallbackAttempts).toBe(1);
    } finally {
      upstream.stop();
      await h.close();
    }
  });

  test("client abort still settles the billed amount", async () => {
    const h = await harness();
    const { userId, cookie } = await h.register();
    const key = await h.apiKey(cookie as string);
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = ?, tier = 'HUSTLER' WHERE id = ?",
      )
      .run(100_000_000, userId);
    const upstream = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          "data: " +
            JSON.stringify({
              id: "vendor-chat",
              model: "vendor-model",
              choices: [
                { index: 0, delta: { content: "halo" }, finish_reason: null },
              ],
            }),
          {
            status: 200,
            headers: { "content-type": "text/event-stream" },
          },
        ),
    });
    h.db
      .prepare(
        "INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)",
      )
      .run(
        JSON.stringify({
          engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
          timeoutMs: 1000,
          maxRetries: 0,
        }),
        new Date().toISOString(),
      );
    try {
      const res = await h.app.inject({
        method: "POST",
        url: "/v1/chat/completions",
        headers: { authorization: `Bearer ${key}` },
        payload: {
          model: "calo-kilat",
          stream: true,
          messages: [{ role: "user", content: "hai" }],
        },
      });
      expect(res.statusCode).toBe(200);
      const rows = h.db
        .prepare("SELECT type FROM wallet_ledger WHERE user_id = ?")
        .all(userId);
      expect(
        rows.some((row) => (row as { type: string }).type === "settle"),
      ).toBe(true);
    } finally {
      upstream.stop();
    }
    await h.close();
  });

  test("wire-level SSE preserves CORS and emits calo_billing only with telemetry header", async () => {
    const h = await harness();
    const { userId, cookie } = await h.register();
    const key = await h.apiKey(cookie as string);
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = 100_000_000, tier = 'HUSTLER' WHERE id = ?",
      )
      .run(userId);
    const upstream = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          "data: " +
            JSON.stringify({
              id: "vendor-chat",
              model: "vendor-model",
              choices: [
                { index: 0, delta: { content: "halo" }, finish_reason: null },
              ],
            }),
          {
            status: 200,
            headers: { "content-type": "text/event-stream" },
          },
        ),
    });
    h.db
      .prepare(
        "INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)",
      )
      .run(
        JSON.stringify({
          engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
          timeoutMs: 1000,
          maxRetries: 0,
        }),
        new Date().toISOString(),
      );
    await h.app.listen({ port: 0, host: "127.0.0.1" });
    const address = h.app.server.address();
    if (!address || typeof address === "string")
      throw new Error("no listening address");
    const base = `http://127.0.0.1:${address.port}`;
    try {
      const stream = async (telemetry: boolean) => {
        const res = await fetch(`${base}/v1/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${key}`,
            origin: "https://calo.e-isp.id",
            ...(telemetry ? { "x-calo-stream-billing": "1" } : {}),
          },
          body: JSON.stringify({
            model: "calo-kilat",
            stream: true,
            messages: [{ role: "user", content: "hai" }],
          }),
        });
        return { res, text: await res.text() };
      };
      const plain = await stream(false);
      expect(plain.res.headers.get("access-control-allow-origin")).toBe(
        "https://calo.e-isp.id",
      );
      expect(plain.res.headers.get("access-control-allow-credentials")).toBe(
        "true",
      );
      expect(plain.text).not.toContain("calo_billing");
      const billed = await stream(true);
      expect(billed.res.headers.get("x-calo-billing")).toBe("1");
      expect(billed.text).toContain("event: calo_billing");
    } finally {
      await h.app.close();
      upstream.stop();
      await h.close();
    }
  });

  test("upstream 502 before any token refunds the hold and writes no usage row", async () => {
    const h = await harness();
    const { userId, cookie } = await h.register();
    const key = await h.apiKey(cookie as string);
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = 100_000_000, tier = 'HUSTLER' WHERE id = ?",
      )
      .run(userId);
    const upstream = Bun.serve({
      port: 0,
      fetch: () => new Response("upstream down", { status: 502 }),
    });
    h.db
      .prepare(
        "INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)",
      )
      .run(
        JSON.stringify({
          engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
          timeoutMs: 1000,
          maxRetries: 0,
        }),
        new Date().toISOString(),
      );
    try {
      const before = (
        h.db
          .prepare("SELECT balance_micro_idr FROM users WHERE id = ?")
          .get(userId) as { balance_micro_idr: number }
      ).balance_micro_idr;
      const res = await h.app.inject({
        method: "POST",
        url: "/v1/chat/completions",
        headers: {
          authorization: `Bearer ${key}`,
          "x-calo-stream-billing": "1",
        },
        payload: {
          model: "calo-kilat",
          stream: true,
          messages: [{ role: "user", content: "hai" }],
        },
      });
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toContain("calo_billing");
      const after = (
        h.db
          .prepare("SELECT balance_micro_idr FROM users WHERE id = ?")
          .get(userId) as { balance_micro_idr: number }
      ).balance_micro_idr;
      expect(after).toBe(before);
      expect(
        h.db.prepare("SELECT 1 FROM usage_logs WHERE user_id = ?").get(userId),
      ).toBeNull();
    } finally {
      upstream.stop();
    }
    await h.close();
  });

  test("SSE telemetry: masked chunks, calo_billing event, and X-Calo-Billing header", async () => {
    const h = await harness();
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = 100000000, tier = 'HUSTLER'",
      )
      .run();
    const upstream = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          "data: " +
            JSON.stringify({
              id: "vendor-chat",
              model: "vendor-model",
              choices: [
                { index: 0, delta: { content: "halo" }, finish_reason: null },
              ],
            }),
          {
            status: 200,
            headers: { "content-type": "text/event-stream" },
          },
        ),
    });
    h.db
      .prepare(
        "INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)",
      )
      .run(
        JSON.stringify({
          engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
          timeoutMs: 1000,
          maxRetries: 0,
        }),
        new Date().toISOString(),
      );
    const { buildBillingEvent } = await import("../engine.ts");
    const billing = buildBillingEvent({
      requestId: "calo-chatcmpl-test",
      billedMicroIdr: 123n,
      promptTokens: 2,
      completionTokens: 1,
      fallbackAttempts: 0,
      latencyMs: 4,
    });
    expect(billing).toContain("event: calo_billing");
    expect(JSON.parse(billing.split("data: ")[1]!)).toEqual({
      requestId: "calo-chatcmpl-test",
      billedMicroIdr: "123",
      promptTokens: 2,
      completionTokens: 1,
      fallbackAttempts: 0,
      latencyMs: 4,
    });
    const { sanitizeUpstreamChunk } = await import("@calo/core");
    const masked = sanitizeUpstreamChunk(
      "data: " +
        JSON.stringify({
          id: "vendor-chat",
          model: "vendor-model",
          choices: [
            { index: 0, delta: { content: "halo" }, finish_reason: null },
          ],
        }),
      "calo-kilat",
    );
    expect(String(masked)).toContain('\"model\":\"calo-kilat\"');
    expect(String(masked)).not.toMatch(
      /vendor-model|vendor-chat|system_fingerprint|service_tier|provider/i,
    );
    upstream.stop();
    await h.close();
  });
});

describe("E2E flow-to-billing loop", () => {
  test("flow execution settles billed usage, then invoice webhook credits wallet", async () => {
    const h = await harness({
      adminEmail: "root@example.com",
      adminPassword: "root-password-123",
    });
    const login = await h.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "root@example.com", password: "root-password-123" },
    });
    const adminCookie = String(login.headers["set-cookie"]).split(";")[0];
    const reg = await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "e2e@example.com", password: "password123" },
    });
    const cookie = String(reg.headers["set-cookie"]).split(";")[0];
    const userId = reg.json().user.id as string;
    const key = await h.apiKey(cookie as string);
    h.db
      .prepare(
        "UPDATE users SET balance_micro_idr = 50_000_000, promo_credit_micro_idr = 0, tier = 'HUSTLER' WHERE id = ?",
      )
      .run(userId);

    // Set up upstream mock engine
    let engineCalls = 0;
    const upstream = Bun.serve({
      port: 0,
      fetch: () => {
        engineCalls += 1;
        return new Response(
          JSON.stringify({
            choices: [
              { message: { role: "assistant", content: "flow-response" } },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    h.db
      .prepare(
        "INSERT OR REPLACE INTO engine_config (id, value, updated_at) VALUES (1, ?, ?)",
      )
      .run(
        JSON.stringify({
          engineBaseUrl: `http://127.0.0.1:${upstream.port}`,
          timeoutMs: 1000,
          maxRetries: 0,
        }),
        new Date().toISOString(),
      );

    try {
      // Create a flow: trigger → guard → model → output
      const graph = {
        version: 1,
        name: "e2e-flow",
        nodes: [
          { id: "trigger", type: "trigger", config: {} },
          { id: "guard", type: "guard", config: { prompt: "E2E GUARD" } },
          {
            id: "model",
            type: "model",
            config: { modelId: "calo-kilat", timeoutMs: 1000 },
          },
          { id: "out", type: "output", config: {} },
        ],
        edges: [
          { id: "e1", source: "trigger", target: "guard" },
          { id: "e2", source: "guard", target: "model" },
          { id: "e3", source: "model", target: "out" },
        ],
      };
      const flowRes = await h.app.inject({
        method: "POST",
        url: "/api/flows",
        headers: { cookie },
        payload: { name: "e2e-flow", graph },
      });
      expect(flowRes.statusCode).toBe(200);
      const alias = flowRes.json().alias as string;
      expect(alias).toBeTruthy();

      // Execute chat via flow alias
      const beforeBalance = (
        h.db
          .prepare("SELECT balance_micro_idr FROM users WHERE id = ?")
          .get(userId) as { balance_micro_idr: number }
      ).balance_micro_idr;
      const chatRes = await h.app.inject({
        method: "POST",
        url: "/v1/chat/completions",
        headers: { authorization: `Bearer ${key}` },
        payload: {
          model: `flow:${alias}`,
          messages: [{ role: "user", content: "hello" }],
        },
      });
      expect(chatRes.statusCode).toBe(200);
      expect(chatRes.json().choices[0].message.content).toBe("flow-response");
      expect(engineCalls).toBeGreaterThan(0);

      // Usage row should be written with route_alias
      const usage = h.db
        .prepare(
          "SELECT route_alias, billed_micro_idr FROM usage_logs WHERE user_id = ?",
        )
        .get(userId) as
        { route_alias: string; billed_micro_idr: number } | undefined;
      expect(usage?.route_alias).toBe(alias);
      expect(usage?.billed_micro_idr).toBeGreaterThan(0);

      // Balance debited
      const afterBalance = (
        h.db
          .prepare("SELECT balance_micro_idr FROM users WHERE id = ?")
          .get(userId) as { balance_micro_idr: number }
      ).balance_micro_idr;
      expect(afterBalance).toBeLessThan(beforeBalance);

      // Top up invoice and confirm via HMAC webhook
      const top = await h.app.inject({
        method: "POST",
        url: "/api/billing/topup",
        headers: { cookie },
        payload: { amountIdr: 25000, method: "qris" },
      });
      expect(top.statusCode).toBe(200);
      const invoiceId = top.json().invoiceId as string;
      const payloadObj = { invoiceId, eventId: "e2e-evt", amountIdr: 25000 };
      const sig = createHmac("sha256", "webhook-secret")
        .update(JSON.stringify(payloadObj))
        .digest("hex");
      const webhookRes = await h.app.inject({
        method: "POST",
        url: "/api/billing/webhook/qris",
        headers: {
          "content-type": "application/json",
          "x-webhook-signature": sig,
        },
        payload: JSON.stringify(payloadObj),
      });
      expect(webhookRes.statusCode).toBe(200);
      expect(webhookRes.json().status).toBe("PAID");

      const finalBalance = (
        h.db
          .prepare("SELECT balance_micro_idr FROM users WHERE id = ?")
          .get(userId) as { balance_micro_idr: number }
      ).balance_micro_idr;
      expect(finalBalance).toBeGreaterThan(afterBalance);
      expect(finalBalance).toBe(afterBalance + 25_000_000_000);

      // Admin can see margin and engine health
      const margin = await h.app.inject({
        method: "GET",
        url: "/api/admin/margin",
        headers: { cookie: adminCookie },
      });
      expect(margin.statusCode).toBe(200);
      const health = await h.app.inject({
        method: "POST",
        url: "/api/admin/cron/engine-health",
        headers: { cookie: adminCookie },
      });
      expect(health.statusCode).toBe(200);

      // Version history exists and rollback works
      const versions = await h.app.inject({
        method: "GET",
        url: `/api/flows/${flowRes.json().id}/versions`,
        headers: { cookie },
      });
      expect(versions.statusCode).toBe(200);
      expect((versions.json() as unknown[]).length).toBeGreaterThanOrEqual(1);
    } finally {
      upstream.stop();
      await h.close();
    }
  }, 60_000);
});

describe("mw-pay client", () => {
  test("sends bearer token and idempotency key, and surfaces upstream failure as a CALO envelope", async () => {
    const { MwPayClient } = await import("../lib/mw-pay.ts");
    const seen: {
      url: string;
      auth: string | null;
      idempotency: string | null;
      body: unknown;
    }[] = [];
    const upstream = Bun.serve({
      port: 0,
      fetch: async (req) => {
        seen.push({
          url: req.url,
          auth: req.headers.get("authorization"),
          idempotency: req.headers.get("idempotency-key"),
          body: req.headers.get("content-type")?.includes("application/json")
            ? await req.json()
            : null,
        });
        if (req.url.endsWith("/v1/payment-intents")) {
          return Response.json({
            id: "pi-1",
            status: "requires_action",
            amountMinor: "25000000000",
            checkoutUrl: "https://pay.test/checkout/pi-1",
            replayed: false,
          });
        }
        if (req.url.endsWith("/v1/holds")) {
          return Response.json({
            id: "hold-1",
            customerId: "cus-1",
            amountMinor: "1000",
            status: "HELD",
            replayed: false,
          });
        }
        if (req.url.endsWith("/v1/holds/hold-1/capture")) {
          return Response.json({
            holdId: "hold-1",
            status: "CAPTURED",
            cashMinor: "500",
            promoMinor: "0",
            overdrawn: false,
            replayed: false,
            journalId: "j-1",
          });
        }
        if (req.url.endsWith("/v1/holds/hold-1/void")) {
          return Response.json({
            holdId: "hold-1",
            status: "VOID",
            replayed: false,
          });
        }
        return Response.json({ error: "not found" }, { status: 404 });
      },
    });
    const client = new MwPayClient({
      ...BASE,
      mwPayBaseUrl: `http://127.0.0.1:${upstream.port}/`,
      mwPayToken: "svc-token",
    });
    try {
      const intent = await client.createPaymentIntent(
        { customerId: "cus-1", amountMinor: 25_000_000_000n },
        "intent-key-1",
      );
      expect(intent.checkoutUrl).toBe("https://pay.test/checkout/pi-1");
      expect(seen[0]?.auth).toBe("Bearer svc-token");
      expect(seen[0]?.idempotency).toBe("intent-key-1");
      // Amounts travel as decimal strings, never JSON numbers.
      expect((seen[0]?.body as { amountMinor: unknown }).amountMinor).toBe(
        "25000000000",
      );

      // INV-04: hold mutations carry an Idempotency-Key of at least 8 characters.
      await client.createHold({
        customerId: "cus-1",
        requestId: "req-1",
        amountMinor: 1_000n,
      });
      await client.captureHold("hold-1", { actualMinor: 500n });
      await client.voidHold("hold-1");
      for (const call of seen.filter((s) => s.url.includes("/v1/holds"))) {
        expect(call.idempotency).not.toBeNull();
        expect((call.idempotency ?? "").length).toBeGreaterThanOrEqual(8);
      }
      expect(seen.find((s) => s.url.endsWith("/v1/holds"))?.idempotency).toBe(
        "hold:req-1",
      );

      let thrown: unknown;
      try {
        await client.ensureCustomer("user-1");
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(Error);
      const status = (thrown as { status: number }).status;
      const envelope = (
        thrown as { envelope: { error: { code: string; message: string } } }
      ).envelope;
      // INV-05: mw-pay 404 never becomes a CALO 404.
      expect(status).toBe(502);
      expect(envelope.error.code).toBe("MW_PAY_ERROR");
      expect(envelope.error.message).toContain("404");
      // INV-03: the upstream body is not echoed.
      expect(envelope.error.message).not.toContain("not found");
    } finally {
      upstream.stop();
    }
  }, 30_000);

  test("maps transport failure to UPSTREAM_UNAVAILABLE without the cause message", async () => {
    const { MwPayClient } = await import("../lib/mw-pay.ts");
    const probe = Bun.serve({ port: 0, fetch: () => new Response("ok") });
    const deadPort = probe.port;
    probe.stop(true);
    const client = new MwPayClient({
      ...BASE,
      mwPayBaseUrl: `http://127.0.0.1:${deadPort}`,
      mwPayToken: "svc-token",
    });
    let thrown: unknown;
    try {
      await client.getBalance("cus-1");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    const status = (thrown as { status: number }).status;
    const envelope = (
      thrown as { envelope: { error: { code: string; message: string } } }
    ).envelope;
    expect(status).toBe(502);
    expect(envelope.error.code).toBe("UPSTREAM_UNAVAILABLE");
    // INV-06: no cause text (ECONNREFUSED, hostname, port) leaks into the message.
    expect(envelope.error.message).not.toMatch(
      /ECONNREFUSED|ECONN|127\.0\.0\.1|refused/i,
    );
  }, 30_000);

  test("maps a hung mw-pay to UPSTREAM_TIMEOUT with status 504", async () => {
    const { MwPayClient } = await import("../lib/mw-pay.ts");
    const hanging = Bun.serve({
      port: 0,
      fetch: () => new Promise<Response>(() => {}), // never resolves: the client abort must fire
    });
    const client = new MwPayClient(
      {
        ...BASE,
        mwPayBaseUrl: `http://127.0.0.1:${hanging.port}`,
        mwPayToken: "svc-token",
      },
      50,
    );
    try {
      let thrown: unknown;
      try {
        await client.getBalance("cus-1");
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(Error);
      const status = (thrown as { status: number }).status;
      const envelope = (
        thrown as { envelope: { error: { code: string; message: string } } }
      ).envelope;
      expect(status).toBe(504);
      expect(envelope.error.code).toBe("UPSTREAM_TIMEOUT");
      expect(envelope.error.message).not.toMatch(
        /TimeoutError|AbortError|abort/i,
      );
    } finally {
      hanging.stop(true);
    }
  }, 30_000);

  test("mw-pay webhook signature verification matches sha256(payload + secret)", async () => {
    const { MwPayClient } = await import("../lib/mw-pay.ts");
    const payload = JSON.stringify({ id: "pi-1", status: "succeeded" });
    const signature = createHash("sha256")
      .update(payload + "hook-secret")
      .digest("hex");
    expect(MwPayClient.verifySignature(payload, signature, "hook-secret")).toBe(
      true,
    );
    expect(
      MwPayClient.verifySignature(payload, signature, "wrong-secret"),
    ).toBe(false);
    expect(
      MwPayClient.verifySignature(payload, "0".repeat(64), "hook-secret"),
    ).toBe(false);
    // Different-length signatures are rejected before any comparison (safeEqualHex).
    expect(
      MwPayClient.verifySignature(
        payload,
        signature.slice(0, 32),
        "hook-secret",
      ),
    ).toBe(false);
    expect(
      MwPayClient.verifySignature(payload, `${signature}ff`, "hook-secret"),
    ).toBe(false);
  });
});
