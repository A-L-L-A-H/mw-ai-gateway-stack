import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { SignJWT, exportJWK, importPKCS8, importSPKI } from "jose";
import { verifyIdentityToken } from "../identity.ts";
import type { AppConfig } from "../config.ts";

const BASE: AppConfig = {
  isProduction: false, isTest: true, port: 0, host: "127.0.0.1", dbPath: ":memory:", redisUrl: null,
  corsOrigins: [], jwtSecret: "test-jwt-secret-that-is-long-enough-32", webhookSecret: null,
  bootstrapSecret: null, adminEmail: null, adminPassword: null, devSandbox: true,
  engineBaseUrl: "http://localhost", engineApiKey: null, engineEncryptionKey: null,
  engineTimeoutMs: 1000, engineMaxRetries: 0, midtransClientKey: null, midtransServerKey: null,
  midtransSignatureKey: null, midtransIsProduction: false, publicBaseUrl: "http://localhost:4000",
  engineHealthWebhookUrl: null, identityJwksUrl: null, identityIssuer: "mw-identity",
  identityAudience: "mw-identity", identityTenantClaim: "tenant_id", mwPayBaseUrl: null,
  mwPayToken: null, mwPayWebhookSecret: null,
};

async function setup() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const publicJwk = await exportJWK(await importSPKI(publicKey, "RS256"));
  let jwksBody: unknown = { keys: [{ ...publicJwk, kid: "k1", alg: "RS256", use: "sig" }] };
  const server = Bun.serve({ port: 0, fetch: () => Response.json(jwksBody) });
  const port = server.port ?? 1;
  const signingKey = await importPKCS8(privateKey, "RS256");
  const token = await new SignJWT({ tenant_id: "t1", role: "member", typ: "access", email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject("s1").setIssuer("mw-identity")
    .setAudience("mw-identity").setIssuedAt().setExpirationTime("5m").sign(signingKey);
  return { server, token, url: `http://127.0.0.1:${port}/jwks`, setBody: (b: unknown) => { jwksBody = b; } };
}

describe("jwks fail-closed", () => {
  test("unset JWKS rejects RS256 token", async () => {
    const { token } = await setup();
    expect(verifyIdentityToken(token, BASE)).rejects.toThrow("IDENTITY_JWKS_URL not configured");
  });
  test("valid JWKS verifies RS256 kid lookup", async () => {
    const { token, url, server } = await setup();
    const claims = await verifyIdentityToken(token, { ...BASE, identityJwksUrl: url });
    expect(claims?.sub).toBe("s1");
    expect(claims?.tenantId).toBe("t1");
    server.stop(true);
  });
  test("malformed JWKS rejects token", async () => {
    const { token, url, setBody, server } = await setup();
    setBody({ keys: [] });
    expect(verifyIdentityToken(token, { ...BASE, identityJwksUrl: url })).rejects.toThrow("JWKS verification failed");
    server.stop(true);
  });
  test("unreachable JWKS rejects token", async () => {
    const { token, server } = await setup();
    server.stop(true);
    expect(verifyIdentityToken(token, { ...BASE, identityJwksUrl: "http://127.0.0.1:1/jwks" })).rejects.toThrow();
  });
  test("non-RS256 token still returns null", async () => {
    expect(await verifyIdentityToken("a.b.c", BASE)).toBeNull();
  });
});
