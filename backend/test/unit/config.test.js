import { loadConfig } from '../../src/config.js';
import { TEST_ENV } from '../helpers/testConfig.js';

describe('loadConfig', () => {
  test('reads a valid environment', () => {
    const config = loadConfig(TEST_ENV);
    expect(config.bionsEnv).toBe('TEST');
    expect(config.http.port).toBe(3000);
    expect(config.http.corsOrigins).toEqual(['http://localhost:5173']);
    expect(config.auth.jwtSecret).toHaveLength(32);
    expect(config.auth.accessTokenTtlSeconds).toBe(900);
    expect(Object.isFrozen(config)).toBe(true);
  });

  test('lists every missing required value at once', () => {
    const { DB_USER: _u, DB_PASSWORD: _p, JWT_SECRET_HEX: _s, ...env } = TEST_ENV;
    expect(() => loadConfig(env)).toThrow(/DB_USER is required[\s\S]*DB_PASSWORD is required[\s\S]*JWT_SECRET_HEX/);
  });

  test('rejects a short JWT secret', () => {
    expect(() => loadConfig({ ...TEST_ENV, JWT_SECRET_HEX: 'abcd' })).toThrow(/at least 32 bytes/);
  });

  test('runs in UTC: TZ may be left out or UTC, nothing else', () => {
    expect(loadConfig(TEST_ENV).timeZone).toBe('UTC');
    expect(loadConfig({ ...TEST_ENV, TZ: 'UTC' }).timeZone).toBe('UTC');
    expect(loadConfig({ ...TEST_ENV, TZ: 'Etc/UTC' }).timeZone).toBe('UTC');
    expect(() => loadConfig({ ...TEST_ENV, TZ: 'Asia/Jakarta' })).toThrow(/TZ must be UTC/);
  });

  test('rejects a wildcard CORS origin', () => {
    expect(() => loadConfig({ ...TEST_ENV, CORS_ORIGINS: '*' })).toThrow(/exact origins/);
  });

  test('PAPER_PROD must use production mode', () => {
    expect(() => loadConfig({ ...TEST_ENV, BIONS_ENV: 'PAPER_PROD', NODE_ENV: 'development' })).toThrow(/NODE_ENV=production/);
  });

  test('sign-in code settings have safe defaults and limits', () => {
    const config = loadConfig(TEST_ENV);
    expect(config.auth).toMatchObject({ codeTtlSeconds: 600, codesPer15Min: 5 });
    expect(() => loadConfig({ ...TEST_ENV, SIGN_IN_CODE_TTL_SECONDS: '30' })).toThrow(/SIGN_IN_CODE_TTL_SECONDS/);
  });

  test('production turns off API docs and turns on secure cookies', () => {
    const config = loadConfig({ ...TEST_ENV, NODE_ENV: 'production', BIONS_ENV: 'TEST' });
    expect(config.http.docsEnabled).toBe(false);
    expect(config.auth.secureCookies).toBe(true);
  });

  test('TRUST_PROXY accepts false, true or a hop count', () => {
    expect(loadConfig({ ...TEST_ENV, TRUST_PROXY: '1' }).http.trustProxy).toBe(1);
    expect(() => loadConfig({ ...TEST_ENV, TRUST_PROXY: 'maybe' })).toThrow(/TRUST_PROXY/);
  });
});
