// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const src = join(root, 'src');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const rel = (path) => relative(root, path).split(sep).join('/');
const files = walk(src);
const isTest = (path) => /\.test\.jsx?$/.test(path) || rel(path).startsWith('src/test/');
const production = files.filter((path) => !isTest(path) && !rel(path).startsWith('src/mocks/'));

describe('the mock layer stays separate from the app', () => {
  it('only main.jsx imports it, and only dynamically', () => {
    const offenders = [];
    for (const path of production) {
      if (!/\.jsx?$/.test(path)) continue;
      const text = readFileSync(path, 'utf8');
      if (/from\s+['"][^'"]*\/mocks\//.test(text) || /import\s+['"][^'"]*\/mocks\//.test(text)) offenders.push(`${rel(path)} (static import)`);
      if (/\bmsw\b/.test(text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''))) offenders.push(`${rel(path)} (msw)`);
    }
    expect(offenders).toEqual([]);
    const main = readFileSync(join(src, 'main.jsx'), 'utf8');
    expect(main).toMatch(/await import\('\.\/mocks\/browser\.js'\)/);
    expect(main).toMatch(/VITE_API_MODE === 'mock'/);
  });

  it('msw is a devDependency only, pinned exactly', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.devDependencies.msw).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.dependencies?.msw).toBeUndefined();
  });

  it('the project is JavaScript only (no TypeScript files or setup)', () => {
    expect(files.filter((path) => /\.tsx?$/.test(path))).toEqual([]);
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.devDependencies.typescript).toBeUndefined();
    expect(pkg.scripts.typecheck).toBeUndefined();
  });

  it('the MSW service worker is not kept in public/ (everything there is copied into every build)', () => {
    expect(files.some((path) => rel(path).endsWith('mockServiceWorker.js'))).toBe(false);
    expect(() => statSync(join(root, 'public', 'mockServiceWorker.js'))).toThrow();
  });

  it('no mock source holds a credential or a real-looking address', () => {
    for (const path of files.filter((p) => rel(p).startsWith('src/mocks/') && !isTest(p))) {
      const text = readFileSync(path, 'utf8');
      expect(text, rel(path)).not.toMatch(/(?:password|secret|api[_-]?key)\s*[:=]\s*['"][^'"]+['"]/i);
      expect(text, rel(path)).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{10,}/);
      // The assistant's sources link to the public OJK and IDX pages that its lessons summarise; nothing is ever sent there.
      const addresses = rel(path) === 'src/mocks/handlers/education.js' ? text.replace(/https:\/\/(sikapiuangmu\.ojk\.go|(www|idxislamic)\.idx\.co)\.id\//g, '') : text;
      expect(addresses, rel(path)).not.toMatch(/https?:\/\/(?!localhost|example\.)/);
    }
  });

  it('every mock handler is a GET, except the sign-in steps, the four trading writes (placing and cancelling an order, starting a new run, a virtual transfer), the customer\'s own community changes, the three non-trading watchlist writes and the two notification reads-as-read', () => {
    // handlers/auth.js (Batch 8b) and handlers/orders.js (Batch 14e) may answer POST, and only the paths listed here. Batch 17b: handlers/watchlists.js may answer the watchlist writes (two POST and one DELETE, named
    // below; none is trading, none takes an Idempotency-Key).
    // handlers/community.js also answers PUT and DELETE for the community screens (profile, follow, block, reaction, writing and editing a post or a reply), and the upload of a post's picture. The contract has no route that deletes a post. They stay forbidden everywhere else, and PATCH everywhere.
    const COMMUNITY_WRITES = ['delete /posts/:postId', 'delete /posts/:postId/reaction', 'delete /profiles/:handle/block', 'delete /profiles/:handle/follow', 'post /posts', 'post /posts/:postId/replies', 'post /posts/:postId/reports', 'post /uploads', 'put /me/profile', 'put /posts/:postId', 'put /posts/:postId/reaction', 'put /profiles/:handle/block', 'put /profiles/:handle/follow'];
    const SIGN_IN_POST_PATHS = ['/auth/register', '/auth/login', '/auth/login/verify', '/auth/refresh', '/auth/logout', '/auth/password', '/auth/password/forgot', '/auth/password/reset']; // Batch 18b added /auth/register (public, creates a mock customer, no token); /auth/password changes the own password, the two below it reset a forgotten one
    const WATCHLIST_POST_PATHS = ['/watchlists', '/watchlists/:watchlistId/items'];
    const WATCHLIST_DELETE_PATHS = ['/watchlists/:watchlistId', '/watchlists/:watchlistId/items/:instrumentId'];
    const NOTIFICATION_POST_PATHS = ['/notifications/:notificationId/read', '/notifications/read-all']; // Batch 17c: marking as read; not trading, no Idempotency-Key
    const ONBOARDING_POST_PATHS = ['/risk-assessments', '/applications']; // Batch 18d: the risk answers and the account application; onboarding writes, not trading (the application needs an Idempotency-Key)
    const CONSENT_POST_PATHS = ['/me/consents']; // Batch 18c: recording a decision on a policy; not trading, no Idempotency-Key
    const SUPPORT_POST_PATHS = ['/support/cases', '/support/cases/:caseId/messages']; // Batch 19c: the customer opens a case and replies; not trading, no Idempotency-Key
    const SETTINGS_POST_PATHS = ['/me/devices/:deviceId/revoke']; // Batch 17d: removing a device; not trading, no Idempotency-Key
    for (const path of files.filter((p) => rel(p).startsWith('src/mocks/handlers/') && !isTest(p))) {
      const text = readFileSync(path, 'utf8');
      if (rel(path) === 'src/mocks/handlers/community.js') {
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort()).toEqual(COMMUNITY_WRITES);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(COMMUNITY_WRITES.length);
        continue;
      }
      if (rel(path) === 'src/mocks/handlers/staffReveal.js') {
        // The one request that shows a customer's full username to staff, behind the staff gate.
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(['post /staff/username-reveals']);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(1);
        continue;
      }
      if (rel(path) === 'src/mocks/handlers/staffSupport.js') {
        // Batch 21d: the staff support mock answers the three staff support writes, all POST, each named here, all behind the staff gate. No PUT, PATCH or DELETE.
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort()).toEqual(['post /staff/support/cases/:caseId/assign', 'post /staff/support/cases/:caseId/messages', 'post /staff/support/cases/:caseId/resolve']);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(3);
        continue;
      }
      if (rel(path) === 'src/mocks/handlers/staffModeration.js') {
        // Batch 21e: the staff moderation mock answers the three staff moderation writes, all POST, each named here, all behind the staff gate (MODERATOR only). No PUT, PATCH or DELETE.
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort()).toEqual(['post /staff/moderation/restrictions/:restrictionId/revoke', 'post /staff/moderation/revisions/:postRevisionId/actions', 'post /staff/moderation/users/:userId/restrictions']);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(3);
        continue;
      }
      if (rel(path) === 'src/mocks/handlers/staffResearch.js') {
        // Batch 21f: the staff research mock answers the nine staff research writes (the raw PDF upload, document, version, workflow, grant, revoke, author), behind the staff gate (RESEARCH_PUBLISHER only). No PUT, no DELETE.
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort()).toEqual(['patch /staff/research/documents/:documentId', 'patch /staff/research/documents/:documentId/versions/:versionNo', 'post /staff/research/authors', 'post /staff/research/documents', 'post /staff/research/documents/:documentId/grants', 'post /staff/research/documents/:documentId/grants/:grantId/revoke', 'post /staff/research/documents/:documentId/versions', 'post /staff/research/documents/:documentId/versions/:versionNo/workflow', 'post /staff/research/uploads']);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(9);
        continue;
      }
      if (rel(path) === 'src/mocks/handlers/staffOps.js') {
        // Batch 21c: the staff ops mock answers the two staff ops writes and nothing else that changes data: one PUT (a service switch) and one POST (a replay), each named here, both behind the staff gate. No PATCH, no DELETE.
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort()).toEqual(['post /staff/ops/outbox/:outboxEventId/replay', 'put /staff/ops/service-controls/:serviceCode']);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(2);
        continue;
      }
      if (rel(path) === 'src/mocks/handlers/legal.js') {
        // The terms: one write, the approval by an ADMIN, behind the staff gate.
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(['post /staff/legal/approval']);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(1);
        continue;
      }
      if (rel(path) === 'src/mocks/handlers/staffConsole.js') {
        // The role revoke, the status and sessions of an account, the incidents and the learning assistant: seven writes, each named here, all behind the staff gate.
        expect([...text.matchAll(/http\.(post|put|patch|delete)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`).sort()).toEqual(['post /staff/ai/capabilities/EDUCATION/approval', 'post /staff/ops/incidents', 'post /staff/ops/incidents/:incidentId/events', 'post /staff/users/:userId/roles/:userRoleId/revoke', 'post /staff/users/:userId/sessions/revoke', 'put /staff/ai/capabilities/EDUCATION', 'put /staff/users/:userId/status']);
        expect(text.match(/http\.(post|put|patch|delete)\(/g)).toHaveLength(7);
        continue;
      }
      const changes = [...text.matchAll(/http\.(put|patch)\(\s*apiPath\('([^']+)'\)/g)].map((m) => `${m[1]} ${m[2]}`);
      expect(text.match(/http\.(put|patch)\(/g)?.length ?? 0, rel(path)).toBe(changes.length);
      expect(changes.sort(), rel(path)).toEqual(rel(path) === 'src/mocks/handlers/settings.js' ? ['patch /me/devices/:deviceId', 'put /me/notification-preferences', 'put /me/preferences'] : []);
      const deletes = [...text.matchAll(/http\.delete\(\s*apiPath\('([^']+)'\)/g)].map((m) => m[1]);
      expect(text.match(/http\.delete\(/g)?.length ?? 0, `${rel(path)}: every DELETE must use apiPath('...') with a literal path`).toBe(deletes.length);
      if (rel(path) === 'src/mocks/handlers/watchlists.js') expect(deletes.sort()).toEqual([...WATCHLIST_DELETE_PATHS].sort());
      else expect(deletes, rel(path)).toEqual([]);
      const posts = [...text.matchAll(/http\.post\(\s*apiPath\('([^']+)'\)/g)].map((m) => m[1]);
      expect(text.match(/http\.post\(/g)?.length ?? 0, `${rel(path)}: every POST must use apiPath('...') with a literal path`).toBe(posts.length);
      if (rel(path) === 'src/mocks/handlers/auth.js') expect(posts.sort()).toEqual([...SIGN_IN_POST_PATHS].sort());
      else if (rel(path) === 'src/mocks/handlers/orders.js') expect(posts.sort()).toEqual(['/orders', '/orders/:orderId/cancel']); // the cancel: after Batch 15, behind VITE_ENABLE_ORDER_CANCEL in the app
      else if (rel(path) === 'src/mocks/handlers/accounts.js') expect(posts).toEqual(['/accounts/:accountId/runs']); // "Mulai run baru": behind VITE_ENABLE_RUN_RESET in the app
      else if (rel(path) === 'src/mocks/handlers/transfers.js') expect(posts).toEqual(['/accounts/:accountId/transfers']); // "Tambah dana" and "Tarik dana": behind VITE_ENABLE_TRANSFERS in the app
      else if (rel(path) === 'src/mocks/handlers/watchlists.js') expect(posts.sort()).toEqual([...WATCHLIST_POST_PATHS].sort());
      else if (rel(path) === 'src/mocks/handlers/notifications.js') expect(posts.sort()).toEqual([...NOTIFICATION_POST_PATHS].sort());
      else if (rel(path) === 'src/mocks/handlers/settings.js') expect(posts.sort()).toEqual([...SETTINGS_POST_PATHS].sort());
      else if (rel(path) === 'src/mocks/handlers/documents.js') expect(posts).toEqual(['/accounts/:accountId/statements']); // a monthly statement; not trading, no Idempotency-Key
      else if (rel(path) === 'src/mocks/handlers/ownership.js') expect(posts).toEqual(['/notifications/read-all']); // Batch 18c: the ownership gate answers "nothing to mark" for a customer who owns no notifications; it submits nothing
      else if (rel(path) === 'src/mocks/handlers/onboarding.js') expect(posts.sort()).toEqual([...ONBOARDING_POST_PATHS].sort());
      else if (rel(path) === 'src/mocks/handlers/support.js') expect(posts.sort()).toEqual([...SUPPORT_POST_PATHS].sort());
      else if (rel(path) === 'src/mocks/handlers/education.js') expect(posts).toEqual(['/ai/education/questions']); // a question to the learning assistant: it changes nothing
      else if (rel(path) === 'src/mocks/handlers/consents.js') expect(posts.sort()).toEqual([...CONSENT_POST_PATHS].sort());
      else expect(posts, rel(path)).toEqual([]);
    }
  });

  it('no handler answers another business POST: at /orders/{id} only the cancel, at /accounts only the new run, the virtual transfer and a statement, nothing at /instruments', () => {
    const all = files.filter((p) => rel(p).startsWith('src/mocks/handlers/') && !isTest(p)).map((p) => readFileSync(p, 'utf8')).join('\n');
    const business = [...all.matchAll(/http\.post\(\s*apiPath\('(\/(?:orders\/|accounts|instruments)[^']*)'/g)].map((m) => m[1]);
    expect(business.sort()).toEqual(['/accounts/:accountId/runs', '/accounts/:accountId/statements', '/accounts/:accountId/transfers', '/orders/:orderId/cancel']);
  });
});
