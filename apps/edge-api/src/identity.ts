import { createRemoteJWKSet, jwtVerify } from 'jose';
import { randomBytes } from 'node:crypto';
import type { AppConfig } from './config.ts';
import type { Db } from './db.ts';
import { newId, nowIso } from './db.ts';

export interface IdentityClaims {
  sub: string;
  tenantId: string;
  email: string | null;
  role: string;
  scope: string;
  /** Tenant-scoped role from mw-identity: owner/admin/member/viewer or service. */
  identityRole: string;
  /** Only the identity platform-admin flag grants cross-tenant administrator rights. */
  platformAdmin: boolean;
  /** True for client_credentials tokens; these never become a human user session. */
  machine: boolean;
  /** typ claim from the issuer: access, id or session. */
  tokenType: string | null;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function remoteJwks(url: string) {
  let set = jwksCache.get(url);
  if (!set) {
    set = createRemoteJWKSet(new URL(url));
    jwksCache.set(url, set);
  }
  return set;
}

/**
 * Verifies an RS256 access token minted by mw-identity.
 * Returns null when identity is not configured or the token is not an RS256 JWT,
 * so CALO's own HS256 sessions and API keys keep working unchanged.
 */
export async function verifyIdentityToken(token: string, config: AppConfig): Promise<IdentityClaims | null> {
  if (!config.identityJwksUrl) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')) as { alg?: string };
    if (header.alg !== 'RS256') return null;
  } catch {
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, remoteJwks(config.identityJwksUrl), {
      issuer: config.identityIssuer,
      audience: config.identityAudience,
      algorithms: ['RS256'],
    });
    const sub = typeof payload.sub === 'string' ? payload.sub : null;
    const tenantId = payload[config.identityTenantClaim];
    if (!sub || typeof tenantId !== 'string' || tenantId.length === 0) return null;
    return {
      sub,
      tenantId,
      email: typeof payload.email === 'string' ? payload.email : null,
      role: typeof payload.role === 'string' ? payload.role : 'member',
      scope: typeof payload.scope === 'string' ? payload.scope : '',
      identityRole: typeof payload.role === 'string' ? payload.role : 'member',
      platformAdmin: payload.padmin === true,
      machine: payload.m2m === true || payload.role === 'service',
      tokenType: typeof payload.typ === 'string' ? payload.typ : null,
    };
  } catch {
    return null;
  }
}

/** Maps an mw-identity subject onto a local CALO user row, storing tenant_id. */
export function resolveIdentityUser(db: Db, claims: IdentityClaims): { userId: string; tenantId: string } {
  const bySubject = db.prepare('SELECT id, tenant_id FROM users WHERE identity_subject = ?').get(claims.sub) as { id: string; tenant_id: string | null } | undefined;
  if (bySubject) {
    if (bySubject.tenant_id && bySubject.tenant_id !== claims.tenantId) {
      throw new Error('identity tenant does not match the existing user binding');
    }
    db.prepare('UPDATE users SET tenant_id = ? WHERE id = ?').run(claims.tenantId, bySubject.id);
    return { userId: bySubject.id, tenantId: claims.tenantId };
  }

  if (claims.email) {
    const byEmail = db.prepare('SELECT id, tenant_id FROM users WHERE email = ?').get(claims.email.toLowerCase()) as { id: string; tenant_id: string | null } | undefined;
    if (byEmail) {
      if (byEmail.tenant_id && byEmail.tenant_id !== claims.tenantId) {
        throw new Error('identity tenant does not match the existing user binding');
      }
      db.prepare('UPDATE users SET identity_subject = ?, tenant_id = ? WHERE id = ?')
        .run(claims.sub, claims.tenantId, byEmail.id);
      return { userId: byEmail.id, tenantId: claims.tenantId };
    }
  }

  const id = newId();
  const email = (claims.email ?? `${claims.sub}@identity.local`).toLowerCase();
  const passwordHash = Bun.password.hashSync(randomBytes(24).toString('base64url'), {
    algorithm: 'argon2id',
    memoryCost: 65536,
    timeCost: 3,
  });
  db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, tenant_id, identity_subject, created_at)
    VALUES (?, ?, ?, 'USER', 'PENGANGGURAN', ?, ?, ?)`)
    .run(id, email, passwordHash, claims.tenantId, claims.sub, nowIso());
  return { userId: id, tenantId: claims.tenantId };
}
