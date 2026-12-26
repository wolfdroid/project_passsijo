import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getReadTransport } from '../../services/readTransport.js';

/** Batch 21b: the staff foundation keeps the layering, reads with GET only, and stays apart from the customer services. */
const root = join(import.meta.dirname, '..', '..', '..');
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const src = walk(join(root, 'src')).map((path) => relative(root, path).split('\\').join('/'));
const read = (file) => readFileSync(join(root, file), 'utf8');
const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const production = (file) => !/\.test\.jsx?$/.test(file);
const staffFeature = src.filter((file) => file.startsWith('src/features/staff/') && production(file));

describe('layers', () => {
  it('the staff screens draw and ask through their hook: no router, no HTTP client, no storage, no console', () => {
    for (const file of staffFeature) expect(code(file), file).not.toMatch(/react-router|createHttpClient|\bfetch\s*\(|localStorage|sessionStorage|indexedDB|document\.cookie|console\./);
  });

  it('only the hook reaches the staff service; the service reaches the transport; the router stays in src/app', () => {
    expect(src.filter((file) => production(file) && /getStaffSummaryApi/.test(code(file))).sort()).toEqual(['src/services/staffServices.js']);
    expect(src.filter((file) => production(file) && /staffReadTransport/.test(code(file))).sort()).toEqual(['src/services/staffServices.js']);
    expect(src.filter((file) => production(file) && /from ['"]react-router/.test(read(file)) && /staff/i.test(file)).sort()).toEqual(['src/app/StaffGrantGuard.jsx', 'src/app/layouts/StaffLayout.jsx', 'src/app/pages/StaffRoutes.jsx'].sort());
  });

  it('the permission model and the contract are pure: no React, store, service or network', () => {
    for (const file of ['src/utils/staffPermissions.js', 'src/utils/staffContract.js']) {
      expect(read(file), file).not.toMatch(/from ['"](react|\.\.\/(stores|services|hooks|components|features|app))/);
      expect(code(file), file).not.toMatch(/fetch\s*\(|localStorage|sessionStorage|import\.meta\.env/);
    }
  });
});

describe('the foundation reads only; the only staff writes are the two of Staff Ops (Batch 21c, in their own files)', () => {
  it('no staff file of the app can write: no post, put, patch or delete, and no write transport', () => {
    for (const file of [...staffFeature, 'src/services/staffReadTransport.js', 'src/services/staffSummaryApi.js', 'src/services/staffOpsApi.js', 'src/app/pages/StaffRoutes.jsx', 'src/app/StaffGrantGuard.jsx']) {
      expect(code(file), file).not.toMatch(/\.(post|put|patch|delete)\s*\(|method:\s*['"](POST|PUT|PATCH|DELETE)|WriteTransport|writePolicy/i);
    }
    expect(src.filter((file) => /staff.*write|write.*staff/i.test(file) && production(file) && file.startsWith('src/services/')).sort()).toEqual(['src/services/staffModerationWriteApi.js', 'src/services/staffModerationWritePolicy.js', 'src/services/staffModerationWriteTransport.js', 'src/services/staffOpsWriteApi.js', 'src/services/staffOpsWritePolicy.js', 'src/services/staffOpsWriteTransport.js', 'src/services/staffResearchWriteApi.js', 'src/services/staffResearchWritePolicy.js', 'src/services/staffResearchWriteTransport.js', 'src/services/staffSupportWriteApi.js', 'src/services/staffSupportWritePolicy.js', 'src/services/staffSupportWriteTransport.js']);
  });

  it('the mock of the foundation (handlers/staff.js) has one staff route, a GET, and every staff route goes through the gate', () => {
    const handlers = code('src/mocks/handlers/staff.js');
    expect(handlers.match(/http\.(get|post|put|patch|delete)\(/g)).toEqual(['http.get(']);
    expect(handlers).toMatch(/authenticateStaff\(request/);
  });
});

describe('apart from the customer', () => {
  it('the customer read transport refuses every staff path before any request', () => {
    const transport = getReadTransport();
    for (const path of ['/staff/ops/status', '/staff', '/staff?x=1', '/staff/support/cases']) expect(() => transport.get(path), path).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
  });

  it('no customer service or write policy names a staff route, and the staff files do not import them', () => {
    const customer = src.filter((file) => production(file) && /^src\/services\//.test(file) && !/staff/i.test(file) && !/(authServices|authApi|authTransport|authRefreshSetup)/.test(file));
    for (const file of customer) {
      const text = code(file).replace(/\/\*[\s\S]*?\*\//g, '');
      if (file === 'src/services/readTransport.js') continue; // the guard that REFUSES the staff paths names them
      expect(text, file).not.toMatch(/['"`]\/staff\b/);
    }
    for (const file of ['src/services/staffReadTransport.js', 'src/services/staffSummaryApi.js']) {
      expect(read(file), file).not.toMatch(/from ['"]\.\/(support|community|order|account|onboarding|registration|research|settings)/);
    }
  });

  it('the staff pages are not reachable from the customer navigation, and the customer layout does not know the staff model', () => {
    expect(read('src/app/layouts/CustomerLayout.jsx')).not.toMatch(/staffPermissions|StaffGrantGuard/);
    expect(read('src/app/navigation.js')).toMatch(/STAFF_NAV_GROUPS/);
  });
});
