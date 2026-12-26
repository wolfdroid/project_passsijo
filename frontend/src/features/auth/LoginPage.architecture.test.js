// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const text = readFileSync(join(import.meta.dirname, 'LoginPage.jsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('Batch 8e-1 scope of the login screen', () => {
  it('imports no authentication service, store, transport or mock, and starts no request', () => {
    const imports = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['../../components/index.js', '../../i18n/index.js', '../../i18n/translate.js', '../../services/authErrors.js', '../../utils/dates.js', './AuthArt.jsx', './PasswordField.jsx', './messages.js', 'react']);
    expect(text).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|getAuthApi|useAuthStore|mocks\//);
  });

  it('stores nothing in the browser and starts no timers', () => {
    expect(text).not.toMatch(/localStorage|sessionStorage|document\.cookie|indexedDB/);
    expect(text).not.toMatch(/\bset(Timeout|Interval)\s*\(/);
  });

  it('has no OTP screen, no sign-out and no bypass', () => {
    expect(text).not.toMatch(/verify-device|verifyCode|signOut|logout|setSession|markAnonymous|requireVerification/i);
  });
});

describe('the sign-in and registration pages show the same illustration', () => {
  const source = (name) => readFileSync(join(import.meta.dirname, name), 'utf8');
  it('both draw it through AuthPage (the picture and a card of its height), and neither names the picture itself', () => {
    for (const page of ['LoginPage.jsx', 'RegisterPage.jsx']) {
      expect(source(page), page).toMatch(/<AuthPage /);
      expect(source(page), page).not.toMatch(/masuk-panel/);
    }
  });
  it('keeps its own proportions: never stretched to the card or cropped', () => {
    const art = source('AuthArt.jsx');
    expect(art).toMatch(/aspect-\[1200\/1161\] h-auto w-full/);
    expect(art).not.toMatch(/object-cover|h-full/);
  });
});
