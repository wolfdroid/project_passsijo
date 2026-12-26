import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '../i18n/translate.js';
import { SHELL_MESSAGES } from './layouts/messages.js';
import { STAFF_NAV_GROUPS, STAFF_FOOTER_NAV } from './navigation.js';
import { getReadTransport } from '../services/readTransport.js';
import { createStaffReadTransport, STAFF_READ_OPERATIONS } from '../services/staffReadTransport.js';
import { STAFF_MODERATION_WRITE_OPERATIONS, matchStaffModerationOperation } from '../services/staffModerationWritePolicy.js';
import { STAFF_OPS_WRITE_OPERATIONS, matchStaffOpsOperation } from '../services/staffOpsWritePolicy.js';
import { STAFF_RESEARCH_WRITE_OPERATIONS, matchStaffResearchOperation } from '../services/staffResearchWritePolicy.js';
import { STAFF_SUPPORT_WRITE_OPERATIONS, matchStaffSupportOperation } from '../services/staffSupportWritePolicy.js';
import { readStaffGrants, visibleStaffNav, canUseStaffPage } from '../utils/staffPermissions.js';

/**
 * Batch 21g: the INVENTORY of the Staff Console, from the source: the 15 reads, the 17 writes of four separate boundaries (each path belongs to exactly one), the one request that shows a customer's username, the Staff pages by grant, and the layering. A new read, a new write, a path that two
 * boundaries both accept, or a page that opens for the wrong grant fails here.
 */
const root = join(import.meta.dirname, '..', '..');
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const src = walk(join(root, 'src')).map((path) => relative(root, path).split('\\').join('/'));
const read = (file) => readFileSync(join(root, file), 'utf8');
const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const production = (file) => !/\.test\.jsx?$/.test(file);

describe('the 16 Staff reads', () => {
  const SAMPLES = {
    opsStatus: '/staff/ops/status', serviceControls: '/staff/ops/service-controls', deadOutbox: '/staff/ops/outbox/dead', supportCases: '/staff/support/cases', supportCase: '/staff/support/cases/5',
    moderationQueue: '/staff/moderation/queue', moderationRevision: '/staff/moderation/revisions/5', moderationRestrictions: '/staff/moderation/users/5/restrictions', moderationAttachment: '/staff/moderation/revisions/5/attachments/6',
    researchDocuments: '/staff/research/documents', researchDocument: '/staff/research/documents/5', researchGrants: '/staff/research/documents/5/grants', researchAuthors: '/staff/research/authors',
    researchReview: '/staff/research/documents/5/versions/6/download', researchUploadStatus: '/uploads/5', assistantKnowledge: '/staff/ai/knowledge',
  };

  it('are exactly these sixteen, each with its own path shape, and only the two files are read as a file', () => {
    expect(STAFF_READ_OPERATIONS.map((operation) => operation.name)).toEqual(Object.keys(SAMPLES));
    expect(STAFF_READ_OPERATIONS.filter((operation) => operation.binary === true).map((operation) => operation.name)).toEqual(['moderationAttachment', 'researchReview']);
    expect(Object.isFrozen(STAFF_READ_OPERATIONS)).toBe(true);
  });

  it('send each listed read once with the Bearer option and nothing else, and a binary one as a Blob', async () => {
    for (const [name, path] of Object.entries(SAMPLES)) {
      const get = vi.fn().mockResolvedValue({ data: {} });
      await createStaffReadTransport({ get }).get(path);
      const operation = STAFF_READ_OPERATIONS.find((item) => item.name === name);
      expect(get, name).toHaveBeenCalledWith(path, { signal: undefined, auth: 'bearer', ...(operation.binary ? { parseAs: 'blob' } : {}) });
    }
  });

  it('refuse every path that is not one of them: a sibling, a longer path, another method\'s path, a traversal, an odd id, a query that is not listed, another option', () => {
    const transport = createStaffReadTransport({ get: vi.fn().mockResolvedValue({ data: {} }) });
    for (const path of [
      '/staff', '/staff/', '/staff/me', '/staff/audit', '/staff/audit-log', '/staff/roles', '/staff/users', '/staff/users/5', '/staff/ops', '/staff/ops/outbox', '/staff/ops/outbox/5/replay', '/staff/ops/service-controls/AI',
      '/staff/support/cases/5/messages', '/staff/support/cases/5/assign', '/staff/support/cases/0', '/staff/support/cases/01', '/staff/support/cases/-1', '/staff/moderation', '/staff/moderation/actions', '/staff/moderation/revisions/5/actions',
      '/staff/moderation/restrictions/5/revoke', '/staff/moderation/users/5', '/staff/research', '/staff/research/uploads', '/staff/research/documents/5/versions', '/staff/research/documents/5/versions/6', '/staff/research/documents/5/versions/6/workflow',
      '/staff/research/documents/5/grants/6/revoke', '/staff/research/authors/5', '/staff/ai', '/staff/ai/knowledge/1', '/uploads', '/uploads/0', '/uploads/5/extra', '/uploads/abc', '/orders', '/me', '/research/5', '/staff/../orders', '/staff/ops/status/', '//staff/ops/status', 'staff/ops/status',
      '/staff/research/documents/99999999999999999', '/staff/ops/status%2F..', null, 5,
    ]) expect(() => transport.get(path), String(path)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    for (const options of [{ headers: { Authorization: 'x' } }, { body: '{}' }, { method: 'POST' }, { auth: 'none' }, { parseAs: 'blob' }, { query: { page: 1 } }]) expect(() => transport.get('/staff/ops/status', options), JSON.stringify(options)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    expect(() => transport.get('/staff/research/documents', { query: { status: 'IN_REVIEW', search: 'x' } })).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    expect(Object.keys(transport)).toEqual(['get']);
  });

  it('the customer read transport still refuses every Staff path (it only allows the customer\'s own /uploads/{id}, which the backend limits to the caller\'s file)', () => {
    for (const [name, path] of Object.entries(SAMPLES)) {
      if (path.startsWith('/staff')) expect(() => getReadTransport().get(path), name).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    }
    expect(code('src/services/readTransport.js')).toMatch(/\^\\\/staff\(\\\/\|\$\|\\\?\)/);
  });
});

describe('the 17 Staff writes, in four boundaries that do not overlap', () => {
  const DOMAINS = [
    ['ops', matchStaffOpsOperation, STAFF_OPS_WRITE_OPERATIONS, [['PUT', '/staff/ops/service-controls/AI'], ['POST', '/staff/ops/outbox/5/replay']]],
    ['support', matchStaffSupportOperation, STAFF_SUPPORT_WRITE_OPERATIONS, [['POST', '/staff/support/cases/5/assign'], ['POST', '/staff/support/cases/5/messages'], ['POST', '/staff/support/cases/5/resolve']]],
    ['moderation', matchStaffModerationOperation, STAFF_MODERATION_WRITE_OPERATIONS, [['POST', '/staff/moderation/revisions/5/actions'], ['POST', '/staff/moderation/users/5/restrictions'], ['POST', '/staff/moderation/restrictions/5/revoke']]],
    ['research', matchStaffResearchOperation, STAFF_RESEARCH_WRITE_OPERATIONS, [
      ['POST', '/staff/research/uploads'], ['POST', '/staff/research/documents'], ['PATCH', '/staff/research/documents/5'], ['POST', '/staff/research/documents/5/versions'], ['PATCH', '/staff/research/documents/5/versions/6'],
      ['POST', '/staff/research/documents/5/versions/6/workflow'], ['POST', '/staff/research/documents/5/grants'], ['POST', '/staff/research/documents/5/grants/6/revoke'], ['POST', '/staff/research/authors'],
    ]],
  ];

  it('are 2 + 3 + 3 + 9 = 17, frozen, and each domain\'s matcher accepts exactly its own method and path pairs', () => {
    expect(DOMAINS.map(([name, , operations]) => [name, operations.length])).toEqual([['ops', 2], ['support', 3], ['moderation', 3], ['research', 9]]);
    expect(DOMAINS.reduce((sum, [, , operations]) => sum + operations.length, 0)).toBe(17);
    for (const [name, , operations, samples] of DOMAINS) {
      expect(Object.isFrozen(operations), name).toBe(true);
      expect(samples, name).toHaveLength(operations.length);
    }
  });

  it('every one of the 17 pairs is accepted by ONE matcher and by none of the three others', () => {
    for (const [name, , , samples] of DOMAINS) {
      for (const [method, path] of samples) {
        const accepting = DOMAINS.filter(([, matcher]) => matcher(method, path) !== null).map(([domain]) => domain);
        expect(accepting, `${method} ${path}`).toEqual([name]);
      }
    }
  });

  it('no matcher accepts a GET, a DELETE, a method it does not list, a path with a query, an odd id, a customer write path or a path of another Staff area', () => {
    const stray = [
      ['GET', '/staff/research/documents'], ['DELETE', '/staff/research/documents/5'], ['PUT', '/staff/research/documents/5'], ['PATCH', '/staff/support/cases/5/assign'], ['PUT', '/staff/moderation/revisions/5/actions'], ['DELETE', '/staff/ops/service-controls/AI'],
      ['PATCH', '/staff/ops/service-controls/AI'], ['POST', '/staff/ops/service-controls/AI'], ['POST', '/staff/ops/status'], ['POST', '/staff/support/cases'], ['POST', '/staff/support/cases/5/reopen'], ['POST', '/staff/moderation/queue'],
      ['POST', '/staff/research/documents/5/download'], ['POST', '/staff/research/documents/5/versions/6/download'], ['POST', '/staff/audit'], ['POST', '/staff/roles'], ['POST', '/staff/users/5/roles'], ['POST', '/uploads'],
      ['POST', '/staff/support/cases/5/assign?x=1'], ['POST', '/staff/support/cases/0/assign'], ['POST', '/staff/support/cases/05/assign'], ['POST', '/staff/research/documents/0/versions'], ['POST', '/staff/moderation/revisions/-1/actions'],
      ['POST', '/support/cases'], ['POST', '/support/cases/5/messages'], ['POST', '/posts'], ['PUT', '/posts/5'], ['POST', '/posts/5/reports'], ['POST', '/orders'], ['POST', '/me/consents'], ['POST', '/staff/ops/outbox/5/replay/'],
    ];
    for (const [method, path] of stray) expect(DOMAINS.filter(([, matcher]) => matcher(method, path) !== null).map(([name]) => name), `${method} ${path}`).toEqual([]);
  });

  it('every write boundary is a separate module that sends once: replay never, no loop, no header, no Idempotency-Key, no timer, no store', () => {
    for (const file of ['src/services/staffOpsWriteTransport.js', 'src/services/staffSupportWriteTransport.js', 'src/services/staffModerationWriteTransport.js', 'src/services/staffResearchWriteTransport.js']) {
      const text = code(file);
      expect(text, file).toMatch(/replay: 'never'/);
      expect(text, file).not.toMatch(/replay:\s*['"](?:safe|always)|\bwhile\s*\(|for\s*\(\s*let [a-z]+ = 0|headers|Idempotency|idempotency|useAuthStore|localStorage|sessionStorage|\bset(?:Timeout|Interval)\b|FormData/);
      expect(text, file).toMatch(/generation/);
    }
    expect(src.filter((file) => production(file) && /staff(Ops|Support|Moderation|Research)WriteTransport/.test(code(file)) && !/^src\/services\/staff/.test(file))).toEqual([]);
    expect(code('src/services/staffServices.js').match(/createStaff(Ops|Support|Moderation|Research)WriteTransport\(/g)).toHaveLength(4);
  });

  it('a customer\'s full username comes from one request, and only the eye button of the staff pages asks for it', () => {
    expect(src.filter((file) => production(file) && !file.startsWith('src/mocks/') && /staff\/username-reveals/.test(code(file)))).toEqual(['src/services/staffRevealApi.js']);
    expect(src.filter((file) => production(file) && /getStaffRevealApi/.test(code(file))).sort()).toEqual(['src/features/staff/RevealableUsername.jsx', 'src/services/staffServices.js']);
    expect(src.filter((file) => production(file) && /^src\/features\/staff[A-Z]/.test(file) && /MaskedValue|maskUsername/.test(code(file)))).toEqual([]);
  });

  it('the customer write policies hold no Staff path, and no Staff file sits in the customer\'s services', () => {
    for (const file of src.filter((name) => production(name) && /^src\/services\/(support|community|order|account|onboarding|registration|settings)Write/.test(name))) expect(code(file), file).not.toMatch(/\/staff\b/);
    expect(src.filter((file) => production(file) && /^src\/services\//.test(file) && /staff/i.test(file)).every((file) => /^src\/services\/staff/.test(file))).toBe(true);
  });
});

describe('the Staff pages and the grants that open them (independent of the app\'s own table)', () => {
  const user = (...grants) => ({ role: 'STAFF', status: 'ACTIVE', userId: 1, staffRoles: grants.map((code) => (typeof code === 'string' ? { code, expiresAt: null } : code)) });
  const PAGES = { moderation: ['MODERATOR'], support: ['SUPPORT', 'ADMIN'], research: ['RESEARCH_PUBLISHER'], serviceStatus: ['TRADING_OPS', 'SECURITY_OPS', 'ADMIN'], serviceControls: ['TRADING_OPS', 'AI_OPS', 'SECURITY_OPS', 'ADMIN'] };
  const GRANTS = ['SUPPORT', 'MODERATOR', 'RESEARCH_PUBLISHER', 'TRADING_OPS', 'AI_OPS', 'SECURITY_OPS', 'ADMIN'];

  it('a domain page opens when, and only when, an ACTIVE grant of its own is held: every single grant, a pair and all seven', () => {
    const cases = [...GRANTS.map((grant) => [grant]), ['SUPPORT', 'MODERATOR'], ['ADMIN', 'RESEARCH_PUBLISHER'], GRANTS];
    for (const held of cases) {
      for (const [page, accepted] of Object.entries(PAGES)) expect(canUseStaffPage(user(...held), page), `${held.join('+')} ${page}`).toBe(accepted.some((grant) => held.includes(grant)));
    }
  });

  it('ADMIN alone never opens Moderation or Research; an expired, unknown or empty set opens no domain page', () => {
    expect(canUseStaffPage(user('ADMIN'), 'moderation')).toBe(false);
    expect(canUseStaffPage(user('ADMIN'), 'research')).toBe(false);
    for (const staff of [user(), user('COMPLIANCE'), user('SUPERUSER', 'admin', 'Admin'), user({ code: 'ADMIN', expiresAt: '2020-01-01T00:00:00Z' }), user({ code: 'MODERATOR', expiresAt: '2020-01-01T00:00:00Z' }), { ...user('ADMIN'), status: 'SUSPENDED' }, { role: 'CUSTOMER', staffRoles: [{ code: 'ADMIN', expiresAt: null }] }, null]) {
      for (const page of Object.keys(PAGES)) expect(canUseStaffPage(staff, page), page).toBe(false);
    }
    expect(readStaffGrants(user('COMPLIANCE')).known).toEqual([]);
  });

  it('the sidebar of each identity lists exactly the domain pages its grants open (and the pages that need none), never a page it can not open', () => {
    const groups = [...STAFF_NAV_GROUPS, { title: 'Footer', items: STAFF_FOOTER_NAV }];
    const labels = (staff) => visibleStaffNav(groups, staff).flatMap((group) => group.items.map((item) => translate(SHELL_MESSAGES, 'id', item.labelKey)));
    const always = ['Ringkasan Operasional', 'Log Audit', 'Peran dan Akses', 'Panduan Staf', 'Pengaturan'];
    const byPage = { moderation: 'Moderasi Komunitas', support: 'Dukungan Nasabah', research: 'Penerbitan Riset', serviceStatus: 'Status Layanan', serviceControls: 'Kontrol Simulasi' };
    for (const held of [[], ['COMPLIANCE'], ['ADMIN'], ['MODERATOR'], ['RESEARCH_PUBLISHER'], ['SUPPORT', 'MODERATOR'], ['AI_OPS'], GRANTS]) {
      const expected = held.length === 0 ? [] : [...always, ...Object.entries(PAGES).filter(([, accepted]) => accepted.some((grant) => held.includes(grant))).map(([page]) => byPage[page])].sort();
      expect(labels(user(...held)).sort(), held.join('+') || 'none').toEqual(expected);
    }
    expect(labels(user())).toEqual([]); // a member with no grant at all gets no menu: a safe, empty state
    expect(labels(user('ADMIN'))).not.toContain('Moderasi Komunitas');
    expect(labels(user('ADMIN'))).not.toContain('Penerbitan Riset');
  });

  it('every domain route of the app sits behind the grant guard of its own page, and the unavailable pages say so (no business route is added)', () => {
    const routes = code('src/app/routes.jsx');
    for (const page of ['moderation', 'support', 'research', 'serviceControls', 'serviceStatus']) expect(routes, page).toContain(`<RequireStaffGrant page="${page}" />`);
    const staffPaths = [...routes.matchAll(/path="((?:moderasi|dukungan|riset|kontrol-simulasi|status-layanan)[^"]*)"/g)].map((match) => match[1]);
    expect(staffPaths.sort()).toEqual(['dukungan', 'dukungan/:caseId', 'kontrol-simulasi', 'moderasi', 'moderasi/pengguna/:userId', 'moderasi/revisi/:postRevisionId', 'riset', 'riset/:documentId', 'riset/baru', 'riset/pengetahuan', 'riset/penulis', 'status-layanan']);
  });
});

describe('the layering of the Staff Console', () => {
  it('the router is imported only in src/app; the screens of the four domains call their own hooks only', () => {
    expect(src.filter((file) => production(file) && /from ['"]react-router/.test(read(file)) && !file.startsWith('src/app/') && !file.startsWith('src/test/'))).toEqual([]);
    for (const folder of ['staff', 'staffOps', 'staffSupport', 'staffModeration', 'staffResearch']) {
      for (const file of src.filter((name) => production(name) && name.startsWith(`src/features/${folder}/`))) expect(code(file), file).not.toMatch(/react-router|createHttpClient|\bfetch\s*\(|localStorage|sessionStorage|indexedDB|dangerously[S]etInnerHTML|\bset(?:Timeout|Interval)\b|console\./);
    }
  });

  it('only staffServices.js builds the Staff services, and no Staff feature imports another Staff domain\'s feature', () => {
    expect(src.filter((file) => production(file) && /createStaff(Ops|Support|Moderation|Research|Summary)Api\(/.test(code(file)) && file !== 'src/services/staffServices.js' && !/^src\/services\/staff(Ops|Support|Moderation|Research|Summary)Api\.js$/.test(file))).toEqual([]); // the factories themselves are defined in their own files
    for (const [folder, others] of [['staffOps', ['staffSupport', 'staffModeration', 'staffResearch']], ['staffSupport', ['staffOps', 'staffModeration', 'staffResearch']], ['staffModeration', ['staffOps', 'staffSupport', 'staffResearch']], ['staffResearch', ['staffOps', 'staffSupport', 'staffModeration']]]) {
      for (const file of src.filter((name) => production(name) && name.startsWith(`src/features/${folder}/`))) {
        for (const other of others) expect(code(file), file).not.toMatch(new RegExp(`\\.\\./${other}/`));
      }
    }
  });
});
