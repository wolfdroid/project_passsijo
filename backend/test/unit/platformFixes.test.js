/**
 * Small platform fixes from the fourth check (developer guide 4.4, 5.1, 8, 11.3 and 12):
 * settings, error mapping and text that must fit the Oracle columns in bytes.
 */
import { loadConfig } from '../../src/config.js';
import { isDatabaseUnavailable } from '../../src/db/oracleErrors.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { tooManyRequests } from '../../src/shared/errors.js';
import { cleanLabel } from '../../src/modules/identity/device.rules.js';
import { boundedText } from '../../src/shared/schemas.js';
import { truncateToBytes, utf8Bytes } from '../../src/shared/text.js';
import { TEST_ENV } from '../helpers/testConfig.js';

describe('settings', () => {
  test('an empty number setting gets its default instead of 0 (which switches some jobs off)', () => {
    const config = loadConfig({ ...TEST_ENV, DATA_CHECK_EVERY_MINUTES: '', DB_POOL_MIN: ' ' });
    expect(config).toEqual(loadConfig(TEST_ENV));
    expect(() => loadConfig({ ...TEST_ENV, DATA_CHECK_EVERY_MINUTES: 'often' })).toThrow(/DATA_CHECK_EVERY_MINUTES/);
  });

  test('TRUST_PROXY=true is refused: it would let a fake X-Forwarded-For skip the sign-in limit', () => {
    expect(() => loadConfig({ ...TEST_ENV, TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
    expect(() => loadConfig({ ...TEST_ENV, TRUST_PROXY: '' })).toThrow(/TRUST_PROXY/);
    expect(loadConfig({ ...TEST_ENV, TRUST_PROXY: 'false' }).http.trustProxy).toBe(false);
    expect(loadConfig({ ...TEST_ENV, TRUST_PROXY: '2' }).http.trustProxy).toBe(2);
  });

  test('JSON_BODY_LIMIT must be a size from 1kb to 10mb', () => {
    expect(loadConfig({ ...TEST_ENV, JSON_BODY_LIMIT: '1MB' }).http.jsonBodyLimit).toBe('1mb');
    for (const bad of ['lots', '256', '0kb', '11mb', '1gb']) {
      expect(() => loadConfig({ ...TEST_ENV, JSON_BODY_LIMIT: bad })).toThrow(/JSON_BODY_LIMIT/);
    }
  });
});

describe('error mapping', () => {
  const run = (error) => {
    const logged = [];
    const res = {
      headers: {},
      headersSent: false,
      setHeader(name, value) {
        this.headers[name] = value;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    errorHandler({ error: (entry) => logged.push(entry) })(error, { id: 'req-1' }, res, () => {});
    return { res, logged };
  };

  test('a body the client stopped sending is a 400 and is not logged as a server error', () => {
    for (const type of ['request.aborted', 'request.size.invalid']) {
      const { res, logged } = run(Object.assign(new Error('request aborted'), { type, status: 400 }));
      expect(res.statusCode).toBe(400);
      expect(res.body.error.code).toBe('BODY_INCOMPLETE');
      expect(logged).toEqual([]);
    }
  });

  test('a 429 for a time window carries Retry-After (sign-in codes, posts, uploads)', () => {
    const { res } = run(tooManyRequests('TOO_MANY_POSTS', 'At most 10 per hour.', 3600));
    expect(res.statusCode).toBe(429);
    expect(res.headers['Retry-After']).toBe('3600');
  });

  test('"database is restarting" errors are 503, not 500', () => {
    for (const code of ['NJS-510', 'NJS-518', 'NJS-530', 'ORA-01109', 'ORA-01034', 'ORA-12528']) expect(isDatabaseUnavailable({ code })).toBe(true);
    expect(isDatabaseUnavailable({ code: 'ORA-00001' })).toBe(false);
  });
});

describe('text that must fit a column in bytes', () => {
  test('truncateToBytes never splits a character', () => {
    expect(truncateToBytes('abc', 2)).toBe('ab');
    expect(truncateToBytes('ééé', 5)).toBe('éé'); // 2 bytes each
    expect(truncateToBytes('a😀b', 4)).toBe('a'); // the emoji takes 4 bytes and does not fit
  });

  test('a device label from sign-in is cut to 60 bytes, so sign-in never fails on it', () => {
    const iosName = `${'x'.repeat(59)}’s iPhone`; // ’ takes 3 bytes
    const label = cleanLabel(iosName);
    expect(utf8Bytes(label)).toBeLessThanOrEqual(60);
    expect(label).toBe('x'.repeat(59));
    expect(utf8Bytes(cleanLabel('😀'.repeat(30)))).toBe(60);
  });

  test('boundedText checks characters and bytes, and can clean the text first', () => {
    const name = boundedText({ max: 80 });
    expect(name.safeParse('é'.repeat(40)).success).toBe(true);
    expect(name.safeParse('é'.repeat(41)).error.issues[0].message).toMatch(/80 bytes/);
    expect(name.safeParse('  ').success).toBe(false);
    expect(boundedText({ min: 5, max: 400, clean: true }).parse('  Halo​ dunia  ')).toBe('Halo dunia');
  });
});

describe('SMTP sign-in (a real mail server)', () => {
  test('user and password go together, and only over TLS', async () => {
    const { smtpTransportOptions } = await import('../../src/shared/mailer.js');
    const secret = 'x'.repeat(20);
    expect(() => loadConfig({ ...TEST_ENV, SMTP_USER: 'mailer' })).toThrow(/SMTP_USER and SMTP_PASSWORD go together/);
    expect(() => loadConfig({ ...TEST_ENV, SMTP_USER: 'mailer', SMTP_PASSWORD: secret })).toThrow(/only sent over TLS/);
    const config = loadConfig({ ...TEST_ENV, SMTP_USER: 'mailer', SMTP_PASSWORD: secret, SMTP_PORT: '587', SMTP_REQUIRE_TLS: 'true' });
    expect(smtpTransportOptions(config.email.smtp)).toMatchObject({ port: 587, secure: false, requireTLS: true, auth: { user: 'mailer', pass: secret } });
    // Mailpit in DEV: no sign-in at all.
    expect(smtpTransportOptions(loadConfig(TEST_ENV).email.smtp).auth).toBeUndefined();
  });
});

describe('request id on every log line', () => {
  test('a line written inside a request carries its id; outside, none', async () => {
    const { createLogger } = await import('../../src/shared/logger.js');
    const { runWithRequest } = await import('../../src/shared/requestContext.js');
    const lines = [];
    const logger = createLogger({ write: (line) => lines.push(JSON.parse(line)) });
    logger.info({ event: 'outside' });
    await runWithRequest({ requestId: 'req-1' }, async () => {
      await Promise.resolve();
      logger.child({ module: 'trading' }).warn({ event: 'deep_inside' });
    });
    expect(lines[0].requestId).toBeUndefined();
    expect(lines[1]).toMatchObject({ requestId: 'req-1', module: 'trading', event: 'deep_inside' });
  });
});

describe('push setting', () => {
  test('push is off by default and refused in PAPER_PROD (only a log sender exists)', () => {
    expect(loadConfig(TEST_ENV).push.enabled).toBe(false);
    expect(loadConfig({ ...TEST_ENV, PUSH_ENABLED: 'true' }).push.enabled).toBe(true);
    expect(() => loadConfig({ ...TEST_ENV, PUSH_ENABLED: 'true', BIONS_ENV: 'PAPER_PROD', NODE_ENV: 'production' })).toThrow(/PUSH_ENABLED=true is not allowed in PAPER_PROD/);
  });
});
