import { describe, expect, test } from "bun:test";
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

async function harness(overrides: Partial<AppConfig> = {}, extraRoutes?: (app: Awaited<ReturnType<typeof buildApp>>["app"]) => void) {
  const db = openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`);
  const built = await buildApp({ config: { ...BASE, ...overrides }, db });
  extraRoutes?.(built.app);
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

async function adminCookie(h: Awaited<ReturnType<typeof harness>>) {
  await h.app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { email: "root@example.com", password: "password123" },
  });
  await h.db
    .prepare("UPDATE users SET role = 'ADMIN' WHERE email = 'root@example.com'")
    .run();
  const login = await h.app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email: "root@example.com", password: "password123" },
  });
  expect(login.statusCode).toBe(200);
  return String(login.headers["set-cookie"]).split(";")[0];
}

const ADMIN_MODELS_PUT_BODY = {
  modelId: "calo-tuyul",
  enabled: true,
  primaryRoute: "Qwen/Qwen3.8-Flash-Next",
  fallbackRoutes: ["llama3.2:1b"],
  retailInputMicroIdrPerMillion: "500",
  retailOutputMicroIdrPerMillion: "1000",
  cogsInputMicroIdrPerMillion: "100",
  cogsOutputMicroIdrPerMillion: "200",
};

describe("admin model route redaction boundary", () => {
  test("GET -> PUT -> GET /api/admin/models 200 preserves opaque routes; /v1/* and error paths stay redacted", async () => {
    const h = await harness({}, (app) => {
      // A synthetic 500 on the admin models route itself: onSend must not key
      // passthrough off route URL alone.
      app.get("/api/admin/models/__probe_500", async (_request, reply) =>
        reply.code(500).send({
          message: "ollama upstream exploded",
          primaryRoute: "Qwen/Qwen3.8-Flash-Next",
          fallbackRoutes: ["llama3.2:1b"],
        }),
      );
    });
    const cookie = await adminCookie(h);

    // Seed an opaque upstream route via the admin PUT endpoint.
    const put = await h.app.inject({
      method: "PUT",
      url: "/api/admin/models",
      headers: { cookie },
      payload: ADMIN_MODELS_PUT_BODY,
    });
    expect(put.statusCode).toBe(200);

    // GET 200 on the admin models route: primaryRoute/fallbackRoutes survive.
    const get = await h.app.inject({
      method: "GET",
      url: "/api/admin/models",
      headers: { cookie },
    });
    expect(get.statusCode).toBe(200);
    const tuyul = get
      .json()
      .find((m: { modelId: string }) => m.modelId === "calo-tuyul");
    expect(tuyul.primaryRoute).toBe("Qwen/Qwen3.8-Flash-Next");
    expect(tuyul.fallbackRoutes).toEqual(["llama3.2:1b"]);
    expect(get.body).toContain("Qwen/Qwen3.8-Flash-Next");
    expect(get.body).toContain("llama3.2:1b");
    // VENDOR_HEADER stripping remains unconditional (including on this 200).
    for (const name of Object.keys(get.headers)) {
      expect(name).not.toMatch(/^(server|via|x-powered-by|x-model.*|x-upstream.*|x-engine.*|x-provider.*|x-backend.*)$/i);
    }

    // Only primaryRoute/fallbackRoutes are allowed to carry vendor text; every
    // other field on each model row is still passed through stripValue normally.
    for (const model of get.json() as Array<Record<string, unknown>>) {
      expect(String(model.titleId)).not.toMatch(/freellmapi|ollama|omniroute/i);
      for (const [key, value] of Object.entries(model)) {
        if (key === "primaryRoute" || key === "fallbackRoutes") continue;
        expect(JSON.stringify(value)).not.toMatch(/freellmapi|ollama|omniroute/i);
      }
    }

    // PUT success response stays strict ({ ok: true }).
    expect(put.json()).toEqual({ ok: true });

    // Unauthorized (401) admin access never leaks route names even if seeded.
    const anon = await h.app.inject({
      method: "GET",
      url: "/api/admin/models",
    });
    expect(anon.statusCode).toBe(401);
    expect(anon.body).not.toContain("Qwen/Qwen3.8-Flash-Next");
    expect(anon.body).not.toContain("llama3.2:1b");

    // A 500 on the admin models route itself is still strictly redacted.
    const boom = await h.app.inject({
      method: "GET",
      url: "/api/admin/models/__probe_500",
      headers: { cookie },
    });
    expect(boom.statusCode).toBe(500);
    expect(boom.body).not.toContain("Qwen/Qwen3.8-Flash-Next");
    expect(boom.body).not.toContain("llama3.2:1b");
    expect(boom.body).not.toMatch(/ollama/i);

    // A non-admin (403) response also stays redacted.
    await h.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "peon@example.com", password: "password123" },
    });
    const peonLogin = await h.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "peon@example.com", password: "password123" },
    });
    const peonCookie = String(peonLogin.headers["set-cookie"]).split(";")[0];
    const peon = await h.app.inject({
      method: "GET",
      url: "/api/admin/models",
      headers: { cookie: peonCookie },
    });
    expect(peon.statusCode).toBe(403);
    expect(peon.body).not.toContain("Qwen/Qwen3.8-Flash-Next");
    expect(peon.body).not.toContain("llama3.2:1b");

    // Public /v1/* routes stay strictly vendor-redacted.
    const v1models = await h.app.inject({ method: "GET", url: "/v1/models" });
    expect(v1models.statusCode).toBe(200);
    expect(v1models.body).not.toContain("Qwen/Qwen3.8-Flash-Next");
    expect(v1models.body).not.toContain("llama3.2:1b");
    expect(v1models.body).not.toMatch(/freellmapi|ollama|omniroute/i);

    // Unconfigured upstream chat error stays strictly redacted.
    const chat = await h.app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      payload: {
        model: "calo-tuyul",
        messages: [{ role: "user", content: "hi" }],
      },
    });
    expect([401, 502, 503]).toContain(chat.statusCode);
    expect(chat.body).not.toContain("Qwen/Qwen3.8-Flash-Next");
    expect(chat.body).not.toContain("llama3.2:1b");
    expect(chat.body).not.toMatch(/freellmapi|ollama|omniroute/i);

    // Dead-letter admin endpoint (still a non-models admin route) stays strict.
    const dead = await h.app.inject({
      method: "GET",
      url: "/api/admin/webhooks/dead-letter",
      headers: { cookie },
    });
    expect(dead.statusCode).toBe(200);
    expect(dead.body).not.toContain("Qwen/Qwen3.8-Flash-Next");
    expect(dead.body).not.toContain("llama3.2:1b");

    await h.close();
  }, 30_000);

  test("non-admin models route shapes keep VENDOR_TEXT redaction everywhere", async () => {
    const h = await harness({}, (app) => {
      // Non-allowlisted fields on a privileged 200 route still get stripValue.
      app.get("/api/admin/models/__probe_sibling", async () => ({
        primaryRoute: "Qwen/Qwen3.8-Flash-Next",
        fallbackRoutes: ["llama3.2:1b"],
        note: "freellmapi ollama omniroute",
        nested: { note: "magpie gemini deepseek" },
      }));
    });
    const cookie = await adminCookie(h);
    // Seed raw rows with vendor strings directly in the DB, then confirm other
    // routes never echo them even when the admin models route would.
    h.db
      .prepare(
        "INSERT OR REPLACE INTO model_routes (model_id, enabled, primary_route, fallback_routes_json, retail_input_micro_idr_per_million, retail_output_micro_idr_per_million, cogs_input_micro_idr_per_million, cogs_output_micro_idr_per_million) VALUES ('calo-kilat', 1, 'freellmapi/qwen', '[\"ollama/x\"]', 0, 0, 0, 0)",
      )
      .run();
    // /api/admin/models is the ONLY route allowed to passthrough those keys.
    const get = await h.app.inject({
      method: "GET",
      url: "/api/admin/models",
      headers: { cookie },
    });
    expect(get.statusCode).toBe(200);
    expect(get.body).toContain("freellmapi/qwen");
    expect(get.body).toContain("ollama/x");
    // A non-allowlisted field carrying vendor text is still redacted on the
    // same privileged 200 route (stripValue is applied to the rest of payload).
    const sibling = await h.app.inject({
      method: "GET",
      url: "/api/admin/models/__probe_sibling",
      headers: { cookie },
    });
    expect(sibling.statusCode).toBe(200);
    expect(sibling.body).toContain("Qwen/Qwen3.8-Flash-Next");
    expect(sibling.body).toContain("llama3.2:1b");
    expect(sibling.body).not.toMatch(/freellmapi|ollama|omniroute|magpie|gemini|deepseek/i);
    // Health stays clean.
    const health = await h.app.inject({ method: "GET", url: "/health" });
    expect(health.body).not.toMatch(/freellmapi|ollama/i);
    // OpenAPI document stays clean.
    const openapi = await h.app.inject({ method: "GET", url: "/openapi.json" });
    expect(openapi.body).not.toMatch(/freellmapi|ollama/i);
    await h.close();
  }, 30_000);
});
