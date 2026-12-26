// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const text = readFileSync(join(import.meta.dirname, 'VerifyDevicePage.jsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('Batch 8e-2 scope of the verification screen', () => {
  it('does not use the router (only src/app does), imports no service that sends a request, no transport and no mock; it only reads the store', () => {
    const imports = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual([
      '../../components/index.js', '../../i18n/index.js', '../../services/authErrors.js', '../../stores/useAuthStore.js', '../../utils/dates.js', './messages.js', 'react',
    ]);
    expect(text).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|getAuthApi|authServices|authApi|authTransport|httpClient|mocks\//);
  });

  it('never writes to the auth store and creates no session', () => {
    expect(text).not.toMatch(/getState\(|setSession|requireVerification|updateAttemptsLeft|markAnonymous|clearSession|acceptBootstrappedSession|endSession/);
  });

  it('stores nothing in the browser, starts no timers and never logs the code', () => {
    expect(text).not.toMatch(/localStorage|sessionStorage|document\.cookie|indexedDB/);
    expect(text).not.toMatch(/\bset(Timeout|Interval)\s*\(/);
    expect(text).not.toMatch(/console\./);
  });

  it('has no resend, no sign-out and no password recovery', () => {
    expect(text).not.toMatch(/resend|signOut|logout|verifyCode|\/me\b/i);
  });
});
