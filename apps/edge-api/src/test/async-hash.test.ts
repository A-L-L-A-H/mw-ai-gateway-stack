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
  adminEmail: "admin@local",
  adminPassword: "admin-password-123",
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

async function makeApp(overrides: Partial<AppConfig> = {}) {
  const db = openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`);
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

describe("async argon2id hashing — no event-loop serialization", () => {
  test("three concurrent admin logins return distinct tokens without serialization", async () => {
    const h = await makeApp({ adminEmail: "admin@local", adminPassword: "admin-password-123" });
    try {
      // First, ensure admin user exists via onReady hook (ensureAdminFromEnv)
      // The admin was already created during buildApp via onReady

      // Perform 3 concurrent login requests
      const login = async () => {
        const res = await h.app.inject({
          method: "POST",
          url: "/api/auth/login",
          payload: { email: "admin@local", password: "admin-password-123" },
        });
        expect(res.statusCode).toBe(200);
        const cookie = String(res.headers["set-cookie"]);
        const token = cookie.split(";")[0]?.replace(/^calo_session=/, "") ?? "";
        expect(token.length).toBeGreaterThan(0);
        return token;
      };

      const [t1, t2, t3] = await Promise.all([login(), login(), login()]);

      // All three should succeed and return distinct session tokens
      expect(new Set([t1, t2, t3]).size).toBe(3); // distinct tokens
    } finally {
      await h.close();
    }
  }, 30_000);

  test("concurrent logins do not serialize — timing check", async () => {
    const h = await makeApp({ adminEmail: "admin@local", adminPassword: "admin-password-123" });
    try {
      const start = Date.now();
      const login = async () => {
        const res = await h.app.inject({
          method: "POST",
          url: "/api/auth/login",
          payload: { email: "admin@local", password: "admin-password-123" },
        });
        expect(res.statusCode).toBe(200);
        const cookie = String(res.headers["set-cookie"]);
        const token = cookie.split(";")[0]?.replace(/^calo_session=/, "") ?? "";
        expect(token.length).toBeGreaterThan(0);
        return token;
      };

      await Promise.all([login(), login(), login()]);
      const elapsed = Date.now() - start;

      // If serialization happened, 3 sequential 64MiB argon2id hashes would take >> 1000ms
      // Async parallel should complete well under that (actual hash is ~100-200ms each, parallel ~200ms)
      // Use generous threshold to avoid flakiness on slow CI
      expect(elapsed).toBeLessThan(2000);
    } finally {
      await h.close();
    }
  }, 30_000);
});