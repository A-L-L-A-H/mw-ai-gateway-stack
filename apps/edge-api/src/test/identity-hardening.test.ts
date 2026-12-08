import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { SignJWT, exportJWK, importPKCS8, importSPKI } from "jose";
import { buildApp } from "../server.ts";
import { openDatabase } from "../db.ts";
import type { AppConfig } from "../config.ts";
import { resolveIdentityUser } from "../identity.ts";
import type { Db } from "../db.ts";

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

async function makeJwksServer() {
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
  const signingKey = await importPKCS8(privateKey, "RS256");
  return { jwksServer, signingKey, url: `http://127.0.0.1:${jwksServer.port}/jwks` };
}

function signToken(signingKey: CryptoKey, claims: Record<string, unknown>, typ = "access") {
  return new SignJWT({ tenant_id: "tenant-acme", role: "member", typ, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "kid-test" })
    .setSubject("identity-sub-test")
    .setIssuer("mw-identity")
    .setAudience("mw-identity")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(signingKey);
}

describe("identity hardening: ADMIN email hijack & unverified bind rejection", () => {
  test("ADMIN account cannot be taken over via unverified email auto-bind", async () => {
    const { jwksServer, signingKey, url } = await makeJwksServer();
    const h = await buildApp({
      config: { ...BASE, identityJwksUrl: url },
      db: openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`),
    });
    await h.app.ready();
    try {
      // First, create a local ADMIN user with email admin@example.com
      const adminId = "admin-local-id";
      h.db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
        VALUES (?, ?, 'dummy', 'ADMIN', 'SINDIKAT', datetime('now'))`)
        .run(adminId, "admin@example.com");

      // Now attempt to bind an identity token with the same email but different sub
      const token = await signToken(signingKey, {
        email: "admin@example.com",
        role: "owner",
        padmin: false,
      });

      const res = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${token}` },
      });

      // Should be rejected with 401
      expect(res.statusCode).toBe(401);

      // The ADMIN user should still have their original identity_subject (null) and not be bound
      const admin = h.db
        .prepare("SELECT id, identity_subject, tenant_id FROM users WHERE email = ?")
        .get("admin@example.com") as { id: string; identity_subject: string | null; tenant_id: string | null };
      expect(admin.id).toBe(adminId);
      expect(admin.identity_subject).toBeNull();
    } finally {
      await h.close();
      jwksServer.stop(true);
    }
  });

  test("non-admin local user requires emailVerified=true before bind", async () => {
    const { jwksServer, signingKey, url } = await makeJwksServer();
    const h = await buildApp({
      config: { ...BASE, identityJwksUrl: url },
      db: openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`),
    });
    await h.app.ready();
    try {
      // Create a local non-admin user
      const userId = "user-local-id";
      h.db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
        VALUES (?, ?, 'dummy', 'USER', 'PENGANGGURAN', datetime('now'))`)
        .run(userId, "user@example.com");

      // Attempt to bind with email but email_verified = false (or missing)
      const token = await signToken(signingKey, {
        email: "user@example.com",
        role: "member",
        email_verified: false,
      });

      const res = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${token}` },
      });

      // Should be rejected with 401
      expect(res.statusCode).toBe(401);

      // The user should not be bound to the identity subject
      const user = h.db
        .prepare("SELECT id, identity_subject FROM users WHERE email = ?")
        .get("user@example.com") as { id: string; identity_subject: string | null };
      expect(user.id).toBe(userId);
      expect(user.identity_subject).toBeNull();
    } finally {
      await h.close();
      jwksServer.stop(true);
    }
  });

  test("non-admin local user CAN bind when emailVerified=true", async () => {
    const { jwksServer, signingKey, url } = await makeJwksServer();
    const h = await buildApp({
      config: { ...BASE, identityJwksUrl: url },
      db: openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`),
    });
    await h.app.ready();
    try {
      // Create a local non-admin user
      const userId = "user-local-id-2";
      h.db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
        VALUES (?, ?, 'dummy', 'USER', 'PENGANGGURAN', datetime('now'))`)
        .run(userId, "verified@example.com");

      // Bind with email_verified = true
      const token = await signToken(signingKey, {
        email: "verified@example.com",
        role: "member",
        email_verified: true,
      });

      const res = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${token}` },
      });

      // Should succeed
      expect(res.statusCode).toBe(200);
      expect(res.json().user.email).toBe("verified@example.com");
      expect(res.json().user.tenant_id).toBe("tenant-acme");

      // User should now be bound
      const user = h.db
        .prepare("SELECT id, identity_subject FROM users WHERE email = ?")
        .get("verified@example.com") as { id: string; identity_subject: string | null };
      expect(user.id).toBe(userId);
      expect(user.identity_subject).toBe("identity-sub-test");
    } finally {
      await h.close();
      jwksServer.stop(true);
    }
  });

  test("tenant mismatch error on existing user bind", async () => {
    const { jwksServer, signingKey, url } = await makeJwksServer();
    const h = await buildApp({
      config: { ...BASE, identityJwksUrl: url },
      db: openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`),
    });
    await h.app.ready();
    try {
      // Create a local user with tenant_id = tenant-original
      const userId = "user-tenant-id";
      h.db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, tenant_id, created_at)
        VALUES (?, ?, 'dummy', 'USER', 'PENGANGGURAN', 'tenant-original', datetime('now'))`)
        .run(userId, "tenant@example.com");

      // Override tenant_id in the token by signing with different claim
      const tokenDifferentTenant = await new SignJWT({
        tenant_id: "tenant-different",
        email: "tenant@example.com",
        role: "member",
        email_verified: true,
        typ: "access",
      })
        .setProtectedHeader({ alg: "RS256", kid: "kid-test" })
        .setSubject("identity-sub-test")
        .setIssuer("mw-identity")
        .setAudience("mw-identity")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(signingKey);

      const res = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${tokenDifferentTenant}` },
      });

      // Should be rejected with 401
      expect(res.statusCode).toBe(401);
    } finally {
      await h.close();
      jwksServer.stop(true);
    }
  });

  test("fast JIT creation (no per-request 64 MiB blocking hash)", async () => {
    const { jwksServer, signingKey, url } = await makeJwksServer();
    const h = await buildApp({
      config: { ...BASE, identityJwksUrl: url },
      db: openDatabase(`./.test-${Math.random().toString(36).slice(2)}.db`),
    });
    await h.app.ready();
    try {
      // No existing user with this email - should create new JIT user
      const token = await signToken(signingKey, {
        email: "jit-new@example.com",
        role: "member",
      });

      const start = performance.now();
      const res = await h.app.inject({
        method: "GET",
        url: "/api/auth/session",
        headers: { authorization: `Bearer ${token}` },
      });
      const elapsed = performance.now() - start;

      // Should succeed quickly (well under 100ms, no 64 MiB hash)
      expect(res.statusCode).toBe(200);
      expect(res.json().user.email).toBe("jit-new@example.com");
      expect(res.json().user.tenant_id).toBe("tenant-acme");
      expect(elapsed).toBeLessThan(100);

      // Verify the user was created with dummy password hash
      const user = h.db
        .prepare("SELECT password_hash FROM users WHERE email = ?")
        .get("jit-new@example.com") as { password_hash: string };
      expect(user.password_hash).toContain("$argon2id$");
    } finally {
      await h.close();
      jwksServer.stop(true);
    }
  });

  test("resolveIdentityUser throws on ADMIN role bind attempt", () => {
    const db = openDatabase(":memory:") as Db;
    // Create an ADMIN user
    db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
      VALUES ('admin-1', 'admin@test.com', 'dummy', 'ADMIN', 'SINDIKAT', datetime('now'))`).run();

    const claims = {
      sub: "identity-sub-admin",
      tenantId: "tenant-acme",
      email: "admin@test.com",
      role: "owner",
      scope: "",
      identityRole: "owner",
      platformAdmin: false,
      machine: false,
      tokenType: "access",
      emailVerified: true,
    };

    expect(() => resolveIdentityUser(db, claims)).toThrow("ADMIN account cannot be bound via identity provider email");
  });

  test("resolveIdentityUser throws on unverified email for non-admin", () => {
    const db = openDatabase(":memory:") as Db;
    // Create a non-admin user
    db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
      VALUES ('user-1', 'user@test.com', 'dummy', 'USER', 'PENGANGGURAN', datetime('now'))`).run();

    const claims = {
      sub: "identity-sub-user",
      tenantId: "tenant-acme",
      email: "user@test.com",
      role: "member",
      scope: "",
      identityRole: "member",
      platformAdmin: false,
      machine: false,
      tokenType: "access",
      emailVerified: false,
    };

    expect(() => resolveIdentityUser(db, claims)).toThrow("Email not verified by identity provider; cannot bind to existing account");
  });

  test("resolveIdentityUser allows bind when emailVerified=true for non-admin", () => {
    const db = openDatabase(":memory:") as Db;
    // Create a non-admin user
    db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
      VALUES ('user-2', 'verified@test.com', 'dummy', 'USER', 'PENGANGGURAN', datetime('now'))`).run();

    const claims = {
      sub: "identity-sub-verified",
      tenantId: "tenant-acme",
      email: "verified@test.com",
      role: "member",
      scope: "",
      identityRole: "member",
      platformAdmin: false,
      machine: false,
      tokenType: "access",
      emailVerified: true,
    };

    const result = resolveIdentityUser(db, claims);
    expect(result.userId).toBe("user-2");
    expect(result.tenantId).toBe("tenant-acme");

    // Verify identity_subject was set
    const user = db.prepare("SELECT identity_subject FROM users WHERE id = ?").get("user-2") as { identity_subject: string };
    expect(user.identity_subject).toBe("identity-sub-verified");
  });

  test("resolveIdentityUser creates JIT user with dummy hash when no local user exists", () => {
    const db = openDatabase(":memory:") as Db;

    const claims = {
      sub: "identity-sub-jit",
      tenantId: "tenant-acme",
      email: "jit@test.com",
      role: "member",
      scope: "",
      identityRole: "member",
      platformAdmin: false,
      machine: false,
      tokenType: "access",
      emailVerified: true,
    };

    const result = resolveIdentityUser(db, claims);
    expect(result.userId).toBeDefined();
    expect(result.tenantId).toBe("tenant-acme");

    // Verify user was created with dummy hash
    const user = db.prepare("SELECT email, password_hash, identity_subject FROM users WHERE id = ?").get(result.userId) as { email: string; password_hash: string; identity_subject: string };
    expect(user.email).toBe("jit@test.com");
    expect(user.identity_subject).toBe("identity-sub-jit");
    expect(user.password_hash).toContain("$argon2id$");
  });

  test("resolveIdentityUser throws on tenant mismatch for existing email", () => {
    const db = openDatabase(":memory:") as Db;
    // Create a user with tenant_id
    db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, tenant_id, created_at)
      VALUES ('user-3', 'tenant@test.com', 'dummy', 'USER', 'PENGANGGURAN', 'tenant-original', datetime('now'))`).run();

    const claims = {
      sub: "identity-sub-tenant",
      tenantId: "tenant-different",
      email: "tenant@test.com",
      role: "member",
      scope: "",
      identityRole: "member",
      platformAdmin: false,
      machine: false,
      tokenType: "access",
      emailVerified: true,
    };

    expect(() => resolveIdentityUser(db, claims)).toThrow("identity tenant does not match the existing user binding");
  });
});