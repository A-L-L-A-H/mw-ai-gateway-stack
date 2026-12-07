import { randomBytes } from 'node:crypto';

export interface AppConfig {
  readonly isProduction: boolean;
  readonly isTest: boolean;
  readonly port: number;
  readonly host: string;
  readonly dbPath: string;
  readonly redisUrl: string | null;
  readonly corsOrigins: readonly string[];
  readonly jwtSecret: string;
  readonly webhookSecret: string | null;
  readonly bootstrapSecret: string | null;
  readonly adminEmail: string | null;
  readonly adminPassword: string | null;
  readonly devSandbox: boolean;
  readonly engineBaseUrl: string;
  readonly engineApiKey: string | null;
  readonly engineEncryptionKey: string | null;
  readonly engineTimeoutMs: number;
  readonly engineMaxRetries: number;
  readonly midtransClientKey: string | null;
  readonly midtransServerKey: string | null;
  readonly midtransSignatureKey: string | null;
  readonly midtransIsProduction: boolean;
  readonly publicBaseUrl: string;
  readonly engineHealthWebhookUrl: string | null;
  readonly identityJwksUrl: string | null;
  readonly identityIssuer: string;
  readonly identityAudience: string;
  readonly identityTenantClaim: string;
  readonly mwPayBaseUrl: string | null;
  readonly mwPayToken: string | null;
  readonly mwPayWebhookSecret: string | null;
}

export function loadConfig(envSource: NodeJS.ProcessEnv = process.env): AppConfig {
  const mode = envSource.NODE_ENV ?? 'development';
  const isProduction = mode === 'production';
  const isTest = mode === 'test';
  const secret = envSource.JWT_SECRET ?? (isProduction ? null : randomBytes(32).toString('base64url'));
  if (isProduction && !secret) throw new Error('JWT_SECRET is required in production');

  return {
    isProduction,
    isTest,
    port: Number(envSource.PORT ?? 4000),
    host: envSource.HOST ?? '0.0.0.0',
    dbPath: envSource.DB_PATH ?? './calo-edge.db',
    redisUrl: envSource.REDIS_URL ?? null,
    corsOrigins: (envSource.CORS_ORIGINS ?? 'https://calo.e-isp.id').split(',').map((s) => s.trim()).filter(Boolean),
    jwtSecret: secret as string,
    webhookSecret: envSource.PAYMENT_WEBHOOK_SECRET ?? null,
    bootstrapSecret: envSource.BOOTSTRAP_HMAC_SECRET ?? null,
    adminEmail: envSource.CALO_ADMIN_EMAIL ?? null,
    adminPassword: envSource.CALO_ADMIN_PASSWORD ?? null,
    devSandbox: envSource.DEV_SANDBOX_ENABLED === 'true',
    engineBaseUrl: envSource.ENGINE_URL ?? envSource.MAGPIE_URL ?? envSource.OMNIROUTE_URL ?? 'http://magpie:3430',
    engineApiKey: envSource.ENGINE_API_KEY ?? envSource.OMNIROUTE_API_KEY ?? envSource.MAGPIE_WEB_KEY ?? null,
    engineEncryptionKey: envSource.ENCRYPTION_KEY ?? envSource.CALO_ENCRYPTION_KEY ?? envSource.ENGINE_CONFIG_ENCRYPTION_KEY ?? null,
    engineTimeoutMs: Number(envSource.ENGINE_TIMEOUT_MS ?? 60_000),
    engineMaxRetries: Number(envSource.ENGINE_MAX_RETRIES ?? 2),
    midtransClientKey: envSource.MIDTRANS_CLIENT_KEY ?? null,
    midtransServerKey: envSource.MIDTRANS_SERVER_KEY ?? null,
    midtransSignatureKey: envSource.MIDTRANS_SIGNATURE_SECRET_KEY ?? null,
    midtransIsProduction: envSource.MIDTRANS_IS_PRODUCTION === 'true',
    publicBaseUrl: envSource.PUBLIC_BASE_URL ?? (isProduction ? 'https://calo-api.e-isp.id' : 'http://localhost:4000'),
    engineHealthWebhookUrl: envSource.ENGINE_HEALTH_WEBHOOK_URL ?? null,
    identityJwksUrl: envSource.IDENTITY_JWKS_URL ?? null,
    identityIssuer: envSource.IDENTITY_ISSUER ?? 'mw-identity',
    identityAudience: envSource.IDENTITY_AUDIENCE ?? 'mw-identity',
    identityTenantClaim: envSource.IDENTITY_TENANT_CLAIM ?? 'tenant_id',
    mwPayBaseUrl: envSource.MW_PAY_BASE_URL ?? 'https://pay.e-isp.id',
    mwPayToken: envSource.MW_PAY_TOKEN ?? '',
    mwPayWebhookSecret: envSource.MW_PAY_WEBHOOK_SECRET ?? null,
  };
}
