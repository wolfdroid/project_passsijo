import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { matchSupportOperation } from '../../services/supportWritePolicy.js';
import { getReadTransport } from '../../services/readTransport.js';
import { STAFF_READ_OPERATIONS } from '../../services/staffReadTransport.js';
import { STAFF_OPS_WRITE_OPERATIONS } from '../../services/staffOpsWritePolicy.js';

/** Batch 21c: Staff Operations keep the layering, write only through the one closed boundary of two, and stay apart from every customer service. */
const root = join(import.meta.dirname, '..', '..', '..');
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const src = walk(join(root, 'src')).map((path) => relative(root, path).split('\\').join('/'));
const read = (file) => readFileSync(join(root, file), 'utf8');
const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const production = (file) => !/\.test\.jsx?$/.test(file);
const feature = src.filter((file) => file.startsWith('src/features/staffOps/') && production(file));
const HOOKS = ['src/features/staffOps/useStaffOpsReads.js', 'src/features/staffOps/useStaffOpsWrites.js'];
const SCREENS = ['src/features/staffOps/OpsStatusScreen.jsx', 'src/features/staffOps/ServiceControlsScreen.jsx'];
const importsOf = (file) => [...code(file).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);

describe('layers', () => {
  it('the screens draw and ask through their hooks: no router, no HTTP client, no storage, no console, no timer, no store, no service', () => {
    for (const file of feature.filter((name) => !HOOKS.includes(name))) {
      expect(code(file), file).not.toMatch(/react-router|createHttpClient|\bfetch\s*\(|localStorage|sessionStorage|indexedDB|document\.cookie|console\.|\bset(?:Timeout|Interval)\b|useAuthStore|getStaffOps|staffServices|authServices/);
    }
  });

  it('only the two hooks reach the Staff Ops services, each its own; only they and staffServices.js name them', () => {
    expect(src.filter((file) => production(file) && /getStaffOpsApi/.test(code(file))).sort()).toEqual(['src/features/staffOps/useStaffOpsReads.js', 'src/services/staffServices.js']);
    expect(src.filter((file) => production(file) && /getStaffOpsWriteApi/.test(code(file))).sort()).toEqual(['src/features/staffOps/useStaffOpsWrites.js', 'src/services/staffServices.js']);
    expect(src.filter((file) => production(file) && /staffOpsWrite(Transport|Policy|Api)/.test(code(file)) && !/^src\/services\/staffOpsWrite/.test(file)).sort()).toEqual(['src/services/staffServices.js']);
  });

  it('the hooks do not poll, keep no timer and use no browser storage; the reads and the writes are in separate hooks', () => {
    for (const file of HOOKS) expect(code(file), file).not.toMatch(/\bset(?:Timeout|Interval)\b|usePolling|localStorage|sessionStorage|indexedDB|react-router|createHttpClient|\bfetch\s*\(/);
    expect(code('src/features/staffOps/useStaffOpsReads.js')).not.toMatch(/getStaffOpsWriteApi/);
    expect(code('src/features/staffOps/useStaffOpsWrites.js')).not.toMatch(/getStaffOpsApi|useReadResource/);
  });

  it('the router stays in src/app: the screens are drawn by the routes of StaffRoutes.jsx', () => {
    expect(src.filter((file) => production(file) && /staffOps/i.test(file) && /from ['"]react-router/.test(read(file)))).toEqual([]);
    expect(importsOf('src/app/pages/StaffRoutes.jsx')).toEqual(expect.arrayContaining(['../../features/staffOps/OpsStatusScreen.jsx', '../../features/staffOps/ServiceControlsScreen.jsx']));
    for (const file of SCREENS) expect(importsOf(file).filter((spec) => /services\//.test(spec))).toEqual([]);
  });

  it('the permission model and the contract are pure: no React, store, service or network', () => {
    for (const file of ['src/utils/staffOpsPermissions.js', 'src/utils/staffOpsContract.js', 'src/services/staffOpsWritePolicy.js']) {
      expect(read(file), file).not.toMatch(/from ['"](react|\.\.\/(stores|hooks|components|features|app))/);
      expect(code(file), file).not.toMatch(/fetch\s*\(|localStorage|sessionStorage|import\.meta\.env|\bset(?:Timeout|Interval)\b/);
    }
  });
});

describe('the write boundary', () => {
  it('has exactly two operations: PUT a service control, POST a replay', () => {
    expect(STAFF_OPS_WRITE_OPERATIONS.map((operation) => `${operation.method} ${operation.name}`)).toEqual(['PUT changeServiceControl', 'POST replayOutboxEvent']);
  });

  it('the transport imports only the error type and the policy; it has no store, no storage, no timer, no retry loop, no header, no Idempotency-Key and replays nothing', () => {
    expect(importsOf('src/services/staffOpsWriteTransport.js').sort()).toEqual(['./appError.js', './staffOpsWritePolicy.js']);
    const text = code('src/services/staffOpsWriteTransport.js');
    expect(text).not.toMatch(/useAuthStore|localStorage|sessionStorage|\bset(?:Timeout|Interval)\b|\bwhile\s*\(|for\s*\(\s*let [a-z]+ = 0|headers|Idempotency|idempotency|replay:\s*['"](?:safe|always)/);
    expect(text).toMatch(/replay: 'never'/);
    expect(code('src/services/staffOpsWritePolicy.js')).not.toMatch(/Idempotency|idempotency|headers/);
    expect(code('src/services/staffOpsWriteApi.js')).not.toMatch(/Idempotency|idempotency|headers|\bset(?:Timeout|Interval)\b/);
  });

  it('the write API sends once: no loop and no second call of the transport per function', () => {
    const text = code('src/services/staffOpsWriteApi.js');
    expect(text.match(/writeTransport\.request\(/g)).toHaveLength(2);
    expect(text).not.toMatch(/\bwhile\s*\(|\bfor\s*\(|\.catch\(|retry/);
  });

  it('the screens never call a write: the buttons call hooks, and only the write hook sends', () => {
    for (const file of feature.filter((name) => !HOOKS.includes(name))) expect(code(file), file).not.toMatch(/changeServiceControl|replayOutboxEvent|\.request\(|writeTransport/);
  });

  it('the Staff read list has exactly the sixteen GETs of Ops (three), Support (two), Moderation (four), Research (six) and the assistant (one), and the customer read transport refuses all of them', () => {
    expect(STAFF_READ_OPERATIONS.map((operation) => operation.name)).toEqual(['opsStatus', 'serviceControls', 'deadOutbox', 'supportCases', 'supportCase', 'moderationQueue', 'moderationRevision', 'moderationRestrictions', 'moderationAttachment', 'researchDocuments', 'researchDocument', 'researchGrants', 'researchAuthors', 'researchReview', 'researchUploadStatus', 'assistantKnowledge']);
    for (const operation of STAFF_READ_OPERATIONS) expect(String(operation.pattern)).toMatch(/\\\/staff\\\/(ops|support|moderation|research|ai)\\\/|\\\/uploads\\\//);
    for (const path of ['/staff/ops/status', '/staff/ops/service-controls', '/staff/ops/outbox/dead']) expect(() => getReadTransport().get(path), path).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
  });
});

describe('apart from the customer', () => {
  it('no customer service or write policy names a staff ops route, and the customer write policies do not allow one', () => {
    const customer = src.filter((file) => production(file) && /^src\/services\//.test(file) && !/staff/i.test(file) && !/(authServices|authApi|authTransport|authRefreshSetup|readTransport)/.test(file));
    for (const file of customer) expect(code(file), file).not.toMatch(/['"`]\/staff\b/);
    expect(matchSupportOperation('PUT', '/staff/ops/service-controls/AI')).toBeNull();
    expect(matchSupportOperation('POST', '/staff/ops/outbox/5/replay')).toBeNull();
  });

  it('the Staff Ops files do not import the customer services', () => {
    for (const file of ['src/services/staffOpsApi.js', 'src/services/staffOpsWritePolicy.js', 'src/services/staffOpsWriteTransport.js', 'src/services/staffOpsWriteApi.js']) {
      expect(importsOf(file).filter((spec) => /\/(support|community|order|account|onboarding|registration|research|settings|dashboard|market)/i.test(spec)), file).toEqual([]);
    }
  });

  it('the mock keeps the staff gate on every Staff Ops route and has no route beyond the four', () => {
    const handlers = code('src/mocks/handlers/staffOps.js');
    expect(handlers.match(/http\.(get|post|put|patch|delete)\(/g)).toEqual(['http.get(', 'http.put(', 'http.get(', 'http.post(']);
    expect(handlers.match(/authenticateStaff\(request/g)).toHaveLength(4);
  });
});
