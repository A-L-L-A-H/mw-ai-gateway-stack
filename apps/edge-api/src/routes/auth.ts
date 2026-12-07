import type { FastifyInstance } from 'fastify';
import { AuthLoginSchema, AuthRegisterSchema, CALO_MODELS, isTierId } from '@calo/core';
import type { AppConfig } from '../config.ts';
import type { Db } from '../db.ts';
import { newId, nowIso } from '../db.ts';
import { HttpError, claimBootstrapLock, clearSessionCookie, envelope, fail, requireAdmin, requireUser, safeEqualHex, sessionCookie, sha256, signBootstrapMac, signSession, storeSession, verifyToken } from '../security.ts';

export function registerAuthRoutes(app: FastifyInstance, db: Db, config: AppConfig): void {
  app.post('/api/auth/register', { schema: { body: AuthRegisterSchema } }, async (request, reply) => {
    const body = request.body as { email: string; password: string; language?: 'id' | 'en' };
    const hash = await Bun.password.hash(body.password, { algorithm: 'argon2id', memoryCost: 65536, timeCost: 3 });
    const id = newId();
    try {
      db.prepare(`INSERT INTO users (id, email, password_hash, language, tier, created_at) VALUES (?, ?, ?, ?, 'PENGANGGURAN', ?)`)
        .run(id, body.email.toLowerCase(), hash, body.language ?? 'id', nowIso());
    } catch {
      fail(409, 'VALIDATION_ERROR', 'Email already registered');
    }
    const token = await signSession({ sub: id, role: 'USER' }, config);
    storeSession(db, token, id);
    reply.header('set-cookie', sessionCookie(token, config.isProduction));
    return { user: { id, email: body.email.toLowerCase(), tier: 'PENGANGGURAN' } };
  });

  app.post('/api/auth/login', { schema: { body: AuthLoginSchema } }, async (request, reply) => {
    const body = request.body as { email: string; password: string };
    const user = db.prepare('SELECT id, email, password_hash, role, tier, language FROM users WHERE email = ?')
      .get(body.email.toLowerCase()) as { id: string; email: string; password_hash: string; role: string; tier: string; language: string } | undefined;
    if (!user || !(await Bun.password.verify(body.password, user.password_hash))) {
      fail(401, 'AUTH_UNAUTHORIZED', 'Invalid email or password');
    }
    const token = await signSession({ sub: user.id, role: user.role }, config);
    storeSession(db, token, user.id);
    reply.header('set-cookie', sessionCookie(token, config.isProduction));
    return { user: { id: user.id, email: user.email, role: user.role, tier: user.tier, language: user.language } };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const cookie = request.headers.cookie ?? '';
    const token = cookie.split(';').map((s) => s.trim()).find((s) => s.startsWith('calo_session='))?.slice(13);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    reply.header('set-cookie', clearSessionCookie);
    return { ok: true };
  });

  app.get('/api/auth/session', async (request) => {
    const claims = await requireUser(request, db, config);
    const user = db.prepare('SELECT id, email, role, tier, language, tenant_id FROM users WHERE id = ?')
      .get(claims.sub) as { id: string; email: string; role: string; tier: string; language: string; tenant_id: string | null } | undefined;
    return { user };
  });

  app.post('/api/auth/playground-token', async (request) => {
    const claims = await requireUser(request, db, config);
    const token = await signSession({ sub: claims.sub, role: claims.role, scope: 'playground' }, config, '5m');
    return { token, scope: 'playground', expiresInSeconds: 300 };
  });

  app.post('/api/auth/bootstrap', { config: { rawBootstrapBody: true } as never }, async (request) => {
    if (!config.bootstrapSecret) {
      throw new HttpError(404, envelope('AUTH_BOOTSTRAP_DISABLED', 'Bootstrap is disabled'));
    }
    const raw = request.body as Buffer;
    const provided = (request.headers['x-bootstrap-signature'] ?? '') as string;
    const expected = signBootstrapMac(raw.toString('utf8'), config.bootstrapSecret);
    if (!provided || !safeEqualHex(provided, expected)) {
      fail(401, 'AUTH_UNAUTHORIZED', 'Invalid bootstrap signature');
    }
    const body = JSON.parse(raw.toString('utf8')) as { email: string; password: string };
    if (typeof body.password !== 'string' || body.password.length < 12) {
      fail(400, 'VALIDATION_ERROR', 'Bootstrap password must be at least 12 characters');
    }
    if (!claimBootstrapLock(db)) {
      throw new HttpError(409, envelope('AUTH_BOOTSTRAP_LOCKED', 'Bootstrap already claimed'));
    }
    const hash = await Bun.password.hash(body.password, { algorithm: 'argon2id', memoryCost: 65536, timeCost: 3 });
    const id = newId();
    db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at) VALUES (?, ?, ?, 'ADMIN', 'SINDIKAT', ?)
      ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role = 'ADMIN'`)
      .run(id, body.email.toLowerCase(), hash, nowIso());
    return { ok: true, email: body.email.toLowerCase() };
  });

  // Admin upsert at startup; the password is never logged.
  if (config.adminEmail && config.adminPassword) {
    if (config.adminPassword.length < 12) throw new Error('CALO_ADMIN_PASSWORD must be at least 12 characters');
    const hash = Bun.password.hashSync(config.adminPassword, { algorithm: 'argon2id', memoryCost: 65536, timeCost: 3 });
    db.prepare(`INSERT INTO users (id, email, password_hash, role, tier, created_at) VALUES (?, ?, ?, 'ADMIN', 'SINDIKAT', ?)
      ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role = 'ADMIN'`)
      .run(newId(), config.adminEmail.toLowerCase(), hash, nowIso());
  }

  app.get('/api/admin/tenants', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    return db.prepare(`SELECT id, email, role, tier, balance_micro_idr, overdraft_flagged, created_at FROM users ORDER BY created_at DESC`)
      .all();
  });

  app.put('/api/admin/tenants/:id/status', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const { id } = request.params as { id: string };
    const body = request.body as { tier?: string };
    if (body.tier && !isTierId(body.tier)) fail(400, 'VALIDATION_ERROR', 'Unknown tier');
    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!user) fail(404, 'VALIDATION_ERROR', 'Tenant not found');
    if (body.tier) db.prepare('UPDATE users SET tier = ? WHERE id = ?').run(body.tier, id);
    return { ok: true };
  });

  app.post('/api/admin/keys/:id/ban', async (request) => {
    requireAdmin(await requireUser(request, db, config));
    const { id } = request.params as { id: string };
    db.prepare('UPDATE api_keys SET banned = 1 WHERE id = ?').run(id);
    return { ok: true };
  });
}

export function requireScopedToken(token: string, config: AppConfig): Promise<{ sub: string; scope?: string }> {
  return verifyToken(token, config).then((claims) => {
    if (claims.scope !== 'playground') fail(403, 'AUTH_FORBIDDEN', 'Playground scope required');
    return { sub: claims.sub, scope: claims.scope };
  });
}

export { CALO_MODELS };
