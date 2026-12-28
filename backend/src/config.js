/**
 * Application settings.
 *
 * All settings come from environment variables. They are read and checked once, when the
 * process starts. If something required is missing or wrong, the process stops with a clear
 * message instead of failing later on the first customer request.
 *
 * The rest of the code receives the plain `config` object returned by `loadConfig` and never
 * reads `process.env` directly. This keeps the code easy to test.
 */
import { hostname } from 'node:os';
import { resolve } from 'node:path';
import { z } from 'zod';

const ONE_DAY_SECONDS = 24 * 60 * 60;

// Helpers for environment variables, which are always strings.
// An empty value ("DATA_CHECK_EVERY_MINUTES=") counts as not set, so it gets the default.
// Without this, Number("") is 0, which switches some jobs off without a word.
const unsetIfEmpty = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const int = (min, max, fallback) => z.preprocess(unsetIfEmpty, z.coerce.number().int().min(min).max(max).default(fallback));
const bool = (fallback) =>
  z.enum(['true', 'false']).default(String(fallback)).transform((value) => value === 'true');
const required = (name) => z.string({ error: `${name} is required` }).trim().min(1, `${name} is required`);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BIONS_ENV: z.enum(['DEV', 'TEST', 'PAPER_PROD']).default('DEV'),
  HOST: z.string().default('0.0.0.0'),
  PORT: int(1, 65535, 3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  // The process runs in UTC (developer guide 5.1). Leave TZ out, or set UTC. Times for people are
  // still shown in Asia/Jakarta, but always on purpose (shared/time.js), never by the machine's zone.
  TZ: z
    .enum(['UTC', 'Etc/UTC'], { error: 'TZ must be UTC (or left out): the API and the worker run in UTC' })
    .optional(),

  DB_USER: required('DB_USER'),
  DB_PASSWORD: required('DB_PASSWORD'),
  DB_CONNECT_STRING: required('DB_CONNECT_STRING'),
  DB_POOL_MIN: int(0, 50, 1),
  DB_POOL_MAX: int(1, 100, 10),
  DB_QUEUE_TIMEOUT_MS: int(100, 120000, 5000),
  DB_CALL_TIMEOUT_MS: int(100, 300000, 10000),

  JWT_SECRET_HEX: z
    .string({ error: 'JWT_SECRET_HEX is required' })
    .regex(/^[0-9a-fA-F]+$/, 'JWT_SECRET_HEX must be hex characters only')
    .min(64, 'JWT_SECRET_HEX must be at least 32 bytes (64 hex characters)'),
  // Only while the key changes: the old key, so tokens signed with it stay valid until they expire.
  JWT_PREVIOUS_SECRET_HEX: z
    .string()
    .regex(/^[0-9a-fA-F]+$/, 'JWT_PREVIOUS_SECRET_HEX must be hex characters only')
    .min(64, 'JWT_PREVIOUS_SECRET_HEX must be at least 32 bytes (64 hex characters)')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  JWT_ISSUER: z.string().min(1).default('bions-api'),
  JWT_AUDIENCE: z.string().min(1).default('bions-app'),
  ACCESS_TOKEN_TTL_SECONDS: int(60, 3600, 900),
  SESSION_TTL_SECONDS: int(3600, 30 * ONE_DAY_SECONDS, 7 * ONE_DAY_SECONDS),

  BCRYPT_COST: int(4, 15, 12),
  PASSWORD_MIN_LENGTH: int(8, 64, 15),
  LOGIN_MAX_FAILED_ATTEMPTS: int(1, 50, 5),
  LOGIN_LOCK_SECONDS: int(1, ONE_DAY_SECONDS, 900),
  LOGIN_RATE_LIMIT_PER_15_MIN: int(1, 10000, 20),
  USER_WRITES_PER_MIN: int(1, 100000, 120),
  USER_READS_PER_MIN: int(1, 100000, 1200),

  CORS_ORIGINS: z.string().default(''),
  // A size like "256kb" or "1mb", at most 10mb (body-parser would read anything else differently).
  JSON_BODY_LIMIT: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^\d+(b|kb|mb)$/, 'Use a size like "256kb" or "1mb".')
    .refine((value) => sizeInBytes(value) >= 1024 && sizeInBytes(value) <= 10 * 1024 * 1024, 'Use 1kb to 10mb.')
    .default('256kb'),
  TRUST_PROXY: z.string().default('false'),

  // One-time sign-in codes (slice E1): new devices, and every staff sign-in.
  SIGN_IN_CODE_TTL_SECONDS: int(60, 3600, 600),
  SIGN_IN_CODES_PER_15_MIN: int(1, 1000, 5),

  MARKET_VENUE_ID: int(1, Number.MAX_SAFE_INTEGER, 1),
  MARKET_DATASET_ID: int(1, Number.MAX_SAFE_INTEGER, 1),

  // Background worker (src/worker.js)
  WORKER_ID: z.string().trim().min(1).max(100).optional(),
  WORKER_TICK_MS: int(200, 60000, 1000),
  WORKER_BATCH_SIZE: int(1, 1000, 50),
  // The worker's own health endpoints (/health/live, /health/ready, /health/worker). 0 = off.
  WORKER_HEALTH_PORT: int(0, 65535, 3101),
  OUTBOX_LEASE_SECONDS: int(5, 3600, 30),
  OUTBOX_MAX_ATTEMPTS: int(1, 100, 10),
  // How often the worker runs the business data checks (bns_cek_validasi + the JS checks). 0 = off.
  DATA_CHECK_EVERY_MINUTES: int(0, 1440, 60),

  // Private folder for generated documents (src/shared/fileStorage.js). Never served directly.
  // Default: var/files, or var/files-test for the tests (see `storage` below).
  FILE_STORAGE_DIR: z.string().trim().min(1).optional(),
  // Orphaned-file cleanup (files no row points to, left by a crash). Files younger than the grace
  // time are never touched. The worker looks every ORPHAN_SWEEP_EVERY_MINUTES; 0 = off.
  ORPHAN_FILE_GRACE_HOURS: int(1, 720, 24),
  ORPHAN_SWEEP_EVERY_MINUTES: int(0, 10080, 360),

  // E-mail (slice C2). Off by default; in DEV it goes to a local Mailpit inbox.
  EMAIL_ENABLED: bool(false),
  // Push notifications (push.service.js). Only a log sender exists, so not allowed in PAPER_PROD.
  PUSH_ENABLED: bool(false),
  SMTP_HOST: z.string().trim().min(1).default('127.0.0.1'),
  SMTP_PORT: int(1, 65535, 1025),
  SMTP_SECURE: bool(false),
  // STARTTLS on a plain port (587): the connection must be upgraded to TLS before anything is sent.
  SMTP_REQUIRE_TLS: bool(false),
  // A real mail server's sign-in. Both or neither; never over an unencrypted connection.
  SMTP_USER: z.string().trim().optional().transform((value) => value || undefined),
  SMTP_PASSWORD: z.string().optional().transform((value) => value || undefined),
  // Demo users have made-up addresses. With a real mail server above, their mail goes to this test mailbox (Mailpit) instead.
  TEST_MAILBOX_HOST: z.string().trim().default(''),
  MAIL_FROM: z.string().trim().min(3).default('BIONS Simulasi <no-reply@bions.example>'),

  // Uploads (slice D2). Off by default, and only allowed with a virus scanner (ClamAV's clamd).
  UPLOADS_ENABLED: bool(false),
  CLAMAV_HOST: z.string().trim().default(''),
  CLAMAV_PORT: int(1, 65535, 3310),
  SCAN_TIMEOUT_MS: int(1000, 300000, 60000),
  UPLOAD_PDF_MAX_BYTES: int(1024, 50 * 1024 * 1024, 10 * 1024 * 1024),
  UPLOAD_IMAGE_MAX_BYTES: int(1024, 20 * 1024 * 1024, 5 * 1024 * 1024),
  UPLOADS_PER_HOUR: int(1, 1000, 20),
  // Files never attached to a post or research version are deleted after this many hours.
  UPLOAD_RETENTION_HOURS: int(1, 720, 24),

  // Education chatbot (Gemini). Without a key the API still starts, and a question that
  // needs Gemini answers 503 CAPABILITY_DISABLED.
  GEMINI_API_KEY: z.string().trim().optional().transform((value) => value || undefined),
  GEMINI_MODEL: z.preprocess(unsetIfEmpty, z.string().trim().regex(/^[\w.-]+$/, 'Use a model name like "gemini-helium".').default('gemini-helium')),
  // Below the 30 seconds after which the web app gives up.
  GEMINI_TIMEOUT_MS: int(1000, 120000, 25000),
  EDUCATION_MAX_QUESTION_CHARS: int(3, 2000, 300),
  EDUCATION_DAILY_LIMIT: int(1, 1000, 20),
  EDUCATION_TOTAL_DAILY_LIMIT: int(1, 100_000, 300),
  EDUCATION_CONCURRENT_LIMIT: int(1, 20, 2),
});

/** Turns "a, b" into ["a", "b"] and drops empty items. */
function splitList(text) {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** This computer itself: the one place where a web origin may use http in production mode. */
const isLocalOrigin = (origin) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

/** "256kb" -> 262144. */
function sizeInBytes(text) {
  const match = /^(\d+)(b|kb|mb)$/.exec(text);
  return match ? Number(match[1]) * { b: 1, kb: 1024, mb: 1024 * 1024 }[match[2]] : Number.NaN;
}

/**
 * TRUST_PROXY accepts "false" or the number of proxies in front of the API. "true" is refused: it
 * trusts every X-Forwarded-For value, so a client could send a new fake address with each request
 * and never meet the sign-in limit per IP (guide 12).
 */
function parseTrustProxy(text) {
  if (text === 'false') return false;
  const hops = Number(text);
  if (text.trim() !== '' && Number.isInteger(hops) && hops >= 0) return hops;
  throw new Error('TRUST_PROXY must be "false" or the number of proxies in front of the API (for example 1); "true" is not allowed');
}

/**
 * Reads and checks the settings.
 * @param {Record<string, string | undefined>} env usually `process.env`
 * @returns the frozen config object used by the whole application
 * @throws Error with a list of every problem found
 */
export function loadConfig(env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `- ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n${problems.join('\n')}`);
  }
  const e = parsed.data;
  const corsOrigins = splitList(e.CORS_ORIGINS);
  const isProduction = e.NODE_ENV === 'production';

  // Rules that involve more than one variable.
  const problems = [];
  if (corsOrigins.includes('*')) problems.push('CORS_ORIGINS must list exact origins; "*" is not allowed');
  if (e.BIONS_ENV === 'PAPER_PROD' && !isProduction) problems.push('PAPER_PROD must run with NODE_ENV=production');
  if (isProduction) {
    // Lower values are for tests; here they would weaken every new password without a word.
    if (e.BCRYPT_COST < 12) problems.push('BCRYPT_COST must be at least 12 with NODE_ENV=production');
    if (e.PASSWORD_MIN_LENGTH < 15) problems.push('PASSWORD_MIN_LENGTH must be at least 15 with NODE_ENV=production');
    if (corsOrigins.some((origin) => !origin.startsWith('https://') && !isLocalOrigin(origin))) {
      problems.push('CORS_ORIGINS must use https with NODE_ENV=production (only localhost may use http)');
    }
    // DEV is the default, so a server that forgot BIONS_ENV would run as DEV. The local gateway (infra/compose.yml) does so on purpose.
    if (e.BIONS_ENV === 'DEV' && !(corsOrigins.length > 0 && corsOrigins.every(isLocalOrigin))) {
      problems.push('BIONS_ENV=DEV with NODE_ENV=production is only for the local gateway (CORS_ORIGINS on localhost): set TEST or PAPER_PROD');
    }
  }
  if (e.DB_POOL_MIN > e.DB_POOL_MAX) problems.push('DB_POOL_MIN must not be larger than DB_POOL_MAX');
  if (e.ACCESS_TOKEN_TTL_SECONDS >= e.SESSION_TTL_SECONDS) {
    problems.push('ACCESS_TOKEN_TTL_SECONDS must be shorter than SESSION_TTL_SECONDS');
  }
  if (Boolean(e.SMTP_USER) !== Boolean(e.SMTP_PASSWORD)) problems.push('SMTP_USER and SMTP_PASSWORD go together: set both or neither');
  if (e.SMTP_USER && !e.SMTP_SECURE && !e.SMTP_REQUIRE_TLS) {
    problems.push('An SMTP password is only sent over TLS: set SMTP_SECURE=true (port 465) or SMTP_REQUIRE_TLS=true (STARTTLS, port 587)');
  }
  if (e.PUSH_ENABLED && e.BIONS_ENV === 'PAPER_PROD') {
    problems.push('PUSH_ENABLED=true is not allowed in PAPER_PROD yet: only a log sender exists (no FCM sender)');
  }
  if (e.UPLOADS_ENABLED && !e.CLAMAV_HOST) {
    problems.push('UPLOADS_ENABLED=true needs CLAMAV_HOST: uploads are only allowed with a virus scanner');
  }
  let trustProxy = false;
  try {
    trustProxy = parseTrustProxy(e.TRUST_PROXY);
  } catch (error) {
    problems.push(error.message);
  }
  if (problems.length > 0) throw new Error(`Invalid configuration:\n${problems.map((p) => `- ${p}`).join('\n')}`);

  return Object.freeze({
    nodeEnv: e.NODE_ENV,
    bionsEnv: e.BIONS_ENV,
    isProduction,
    logLevel: e.LOG_LEVEL,
    // server.js and worker.js set process.env.TZ to this at startup.
    timeZone: 'UTC',
    http: Object.freeze({
      host: e.HOST,
      port: e.PORT,
      corsOrigins,
      jsonBodyLimit: e.JSON_BODY_LIMIT,
      trustProxy,
      // Swagger UI is only shown outside production.
      docsEnabled: !isProduction,
      userRateLimit: Object.freeze({ writesPerMin: e.USER_WRITES_PER_MIN, readsPerMin: e.USER_READS_PER_MIN }),
    }),
    db: Object.freeze({
      user: e.DB_USER,
      password: e.DB_PASSWORD,
      connectString: e.DB_CONNECT_STRING,
      poolMin: e.DB_POOL_MIN,
      poolMax: e.DB_POOL_MAX,
      queueTimeoutMs: e.DB_QUEUE_TIMEOUT_MS,
      callTimeoutMs: e.DB_CALL_TIMEOUT_MS,
    }),
    auth: Object.freeze({
      jwtSecret: Buffer.from(e.JWT_SECRET_HEX, 'hex'),
      jwtPreviousSecret: e.JWT_PREVIOUS_SECRET_HEX ? Buffer.from(e.JWT_PREVIOUS_SECRET_HEX, 'hex') : null,
      jwtIssuer: e.JWT_ISSUER,
      jwtAudience: e.JWT_AUDIENCE,
      accessTokenTtlSeconds: e.ACCESS_TOKEN_TTL_SECONDS,
      sessionTtlSeconds: e.SESSION_TTL_SECONDS,
      bcryptCost: e.BCRYPT_COST,
      passwordMinLength: e.PASSWORD_MIN_LENGTH,
      maxFailedLogins: e.LOGIN_MAX_FAILED_ATTEMPTS,
      lockSeconds: e.LOGIN_LOCK_SECONDS,
      loginRateLimitPer15Min: e.LOGIN_RATE_LIMIT_PER_15_MIN,
      codeTtlSeconds: e.SIGN_IN_CODE_TTL_SECONDS,
      codesPer15Min: e.SIGN_IN_CODES_PER_15_MIN,
      // The refresh-token cookie is only sent over HTTPS in production.
      secureCookies: isProduction,
    }),
    market: Object.freeze({
      venueId: e.MARKET_VENUE_ID,
      datasetId: e.MARKET_DATASET_ID,
    }),
    worker: Object.freeze({
      // Written on claimed outbox events, so operators can see which process holds a claim.
      workerId: e.WORKER_ID ?? `${hostname()}-${process.pid}`,
      tickMs: e.WORKER_TICK_MS,
      batchSize: e.WORKER_BATCH_SIZE,
      healthPort: e.WORKER_HEALTH_PORT,
      outboxLeaseSeconds: e.OUTBOX_LEASE_SECONDS,
      outboxMaxAttempts: e.OUTBOX_MAX_ATTEMPTS,
      dataCheckEveryMinutes: e.DATA_CHECK_EVERY_MINUTES,
    }),
    storage: Object.freeze({
      // Relative paths are taken from the folder the process starts in (backend/).
      // The tests get a folder of their own: the orphan clean-up deletes every file its own database does not know,
      // so in a shared folder a test run deleted the uploads of the DEV database.
      root: resolve(e.FILE_STORAGE_DIR ?? (e.NODE_ENV === 'test' ? 'var/files-test' : 'var/files')),
      orphanGraceHours: e.ORPHAN_FILE_GRACE_HOURS,
      orphanSweepEveryMinutes: e.ORPHAN_SWEEP_EVERY_MINUTES,
    }),
    push: Object.freeze({ enabled: e.PUSH_ENABLED }),
    email: Object.freeze({
      enabled: e.EMAIL_ENABLED,
      // In DEV the SMTP server is Mailpit (no sign-in). A real server takes SMTP_USER/SMTP_PASSWORD over TLS.
      smtp: Object.freeze({
        host: e.SMTP_HOST,
        port: e.SMTP_PORT,
        secure: e.SMTP_SECURE,
        requireTls: e.SMTP_REQUIRE_TLS,
        auth: e.SMTP_USER ? Object.freeze({ user: e.SMTP_USER, pass: e.SMTP_PASSWORD }) : null,
      }),
      from: e.MAIL_FROM,
      testMailboxHost: e.TEST_MAILBOX_HOST,
    }),
    uploads: Object.freeze({
      enabled: e.UPLOADS_ENABLED,
      maxBytes: Object.freeze({ pdf: e.UPLOAD_PDF_MAX_BYTES, image: e.UPLOAD_IMAGE_MAX_BYTES }),
      perHour: e.UPLOADS_PER_HOUR,
      retentionHours: e.UPLOAD_RETENTION_HOURS,
    }),
    gemini: Object.freeze({
      apiKey: e.GEMINI_API_KEY ?? null,
      model: e.GEMINI_MODEL,
      timeoutMs: e.GEMINI_TIMEOUT_MS,
    }),
    education: Object.freeze({
      maxQuestionChars: e.EDUCATION_MAX_QUESTION_CHARS,
      dailyLimit: e.EDUCATION_DAILY_LIMIT,
      totalDailyLimit: e.EDUCATION_TOTAL_DAILY_LIMIT,
      concurrentLimit: e.EDUCATION_CONCURRENT_LIMIT,
    }),
    // null when no scanner is configured: then the worker scans nothing and every upload stays quarantined.
    scanner: e.CLAMAV_HOST
      ? Object.freeze({ host: e.CLAMAV_HOST, port: e.CLAMAV_PORT, timeoutMs: e.SCAN_TIMEOUT_MS })
      : null,
  });
}
