import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { ErrorCode, ErrorEnvelope } from '@calo/core';
import { buildErrorEnvelope } from '@calo/core';
import type { Db } from './db.ts';
import { newId, nowIso } from './db.ts';
import type { AppConfig } from './config.ts';
import { resolveIdentityUser, verifyIdentityToken } from './identity.ts';

export const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');

/** SHA-256 both sides so timingSafeEqual always compares 32-byte buffers. */
export function safeEqualHex(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
}

export function fail(status: number, code: ErrorCode, message: string, requestId = newId(), messageKey = `error.${code.toLowerCase()}`): never {
  throw new HttpError(status, buildErrorEnvelope({ code, message, messageKey, requestId }));
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly envelope: ErrorEnvelope) {
    super(envelope.error.message);
  }
}

export function envelope(code: ErrorCode, message: string, requestId = newId()): ErrorEnvelope {
  return buildErrorEnvelope({ code, message, messageKey: `error.${code.toLowerCase()}`, requestId });
}

export interface SessionClaims {
  sub: string;
  role: string;
  scope?: string;
  tenant_id?: string;
}

function secret(config: { jwtSecret: string }): Uint8Array {
  return new TextEncoder().encode(config.jwtSecret);
}

const ISSUER = 'calo';
const AUDIENCE = 'calo-studio';

export async function signSession(claims: SessionClaims, config: { jwtSecret: string }, ttl = '7d'): Promise<string> {
  // jti keeps concurrent logins from minting identical tokens (same sub/role/iat within one second).
  return new SignJWT({ role: claims.role, ...(claims.scope ? { scope: claims.scope } : {}) })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setJti(randomBytes(16).toString('hex'))
    .setIssuedAt()
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime(ttl)
    .sign(secret(config));
}

export async function verifyToken(token: string, config: { jwtSecret: string }): Promise<SessionClaims> {
  const { payload } = await jwtVerify(token, secret(config), { issuer: ISSUER, audience: AUDIENCE });
  if (!payload.sub) throw new Error('invalid subject');
  return {
    sub: payload.sub,
    role: typeof payload.role === 'string' ? payload.role : 'USER',
    ...(typeof payload.scope === 'string' ? { scope: payload.scope } : {}),
  };
}

export function sessionCookie(token: string, isProduction: boolean): string {
  const parts = [`calo_session=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=604800'];
  if (isProduction) parts.push('Secure');
  return parts.join('; ');
}

export const clearSessionCookie = 'calo_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';

export function storeSession(db: Db, token: string, userId: string): void {
  db.prepare('INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), userId, Date.now() + 7 * 24 * 3600 * 1000);
}

export async function requireUser(request: { headers: Record<string, unknown> }, db: Db, config: AppConfig): Promise<SessionClaims> {
  const header = request.headers.authorization;
  const cookie = request.headers.cookie;
  let token: string | null = null;
  if (typeof header === 'string' && header.startsWith('Bearer ')) token = header.slice(7);
  if (!token && typeof cookie === 'string') {
    token = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('calo_session='))?.slice(13) ?? null;
  }
  if (!token) fail(401, 'AUTH_UNAUTHORIZED', 'Authentication required');

  // mw-identity RS256 tokens take precedence; CALO's HS256 sessions remain valid.
  const identityClaims = await verifyIdentityToken(token, config).catch(() => null);
  if (identityClaims) {
    if (identityClaims.machine || identityClaims.tokenType === 'id') {
      fail(401, 'AUTH_UNAUTHORIZED', 'Authentication required');
    }
    let local: { userId: string; tenantId: string };
    try {
      local = resolveIdentityUser(db, identityClaims);
    } catch {
      fail(401, 'AUTH_UNAUTHORIZED', 'Invalid identity binding');
    }
    // mw-identity roles are tenant-scoped. Only its platform-admin flag grants
    // CALO's global ADMIN role; owner/admin in one tenant stay regular users here.
    const role = identityClaims.platformAdmin ? 'ADMIN' : 'USER';
    return { sub: local.userId, role, tenant_id: local.tenantId };
  }

  try {
    const claims = await verifyToken(token, config);
    const found = db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
      .get(sha256(token), Date.now()) as { user_id: string } | undefined;
    if (!found || found.user_id !== claims.sub) fail(401, 'AUTH_UNAUTHORIZED', 'Session expired');
    return claims;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail(401, 'AUTH_UNAUTHORIZED', 'Invalid session');
  }
}

export function requireAdmin(claims: SessionClaims): void {
  if (claims.role !== 'ADMIN') fail(403, 'AUTH_FORBIDDEN', 'Administrator access required');
}

export function hashApiKey(raw: string): string {
  return sha256(raw);
}

export function newApiKey(): { raw: string; hash: string; prefix: string; last4: string } {
  const raw = `calo_live_sk_${randomBytes(32).toString('base64url')}`;
  return { raw, hash: hashApiKey(raw), prefix: raw.slice(0, 16), last4: raw.slice(-4) };
}

export function signBootstrapMac(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function claimBootstrapLock(db: Db): boolean {
  const insert = db.transaction(() => {
    const existing = db.prepare("SELECT value FROM schema_meta WHERE key = 'bootstrap_claimed'").get() as { value: string } | undefined;
    if (existing) return false;
    db.prepare("INSERT INTO schema_meta (key, value) VALUES ('bootstrap_claimed', ?)").run(nowIso());
    return true;
  });
  return insert.immediate();
}

export async function ensureAdminFromEnv(db: Db, email: string | null, password: string | null): Promise<void> {
  if (!email || !password) return;
  if (password.length < 12) throw new Error('CALO_ADMIN_PASSWORD must be at least 12 characters');
  const hash = await Bun.password.hash(password, { algorithm: 'argon2id', memoryCost: 65536, timeCost: 3 });
  const upsert = db.transaction(() => {
    db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at)
      VALUES (?, ?, ?, 'ADMIN', 'SINDIKAT', ?)
      ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role = 'ADMIN'`)
      .run(newId(), email.toLowerCase(), hash, nowIso());
  });
  upsert.immediate();
}
