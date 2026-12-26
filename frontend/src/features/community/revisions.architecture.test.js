import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Batch 20c: the new pieces (history of a post, fail-closed Community mock, candidate-only reconciliation) keep the layering of the app. */
const root = join(import.meta.dirname, '..', '..', '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('the history of a post', () => {
  it('the page piece draws and asks through its hook only: no router, no HTTP, no storage', () => {
    for (const file of ['src/features/community/PostRevisionHistory.jsx', 'src/features/community/usePostRevisions.js']) {
      expect(code(file), file).not.toMatch(/react-router|createHttpClient|\bfetch\s*\(|localStorage|sessionStorage|indexedDB|document\.cookie|console\./);
    }
    expect(code('src/features/community/PostRevisionHistory.jsx')).not.toMatch(/getPostRevisionsApi|services\//);
    expect(code('src/features/community/PostRevisionHistory.jsx')).not.toMatch(/dangerously[S]etInnerHTML|innerHTML|href=/);
    expect(code('src/features/community/usePostRevisions.js')).toMatch(/getPostRevisionsApi/);
  });

  it('the service is GET only on the read transport, and only the hook reaches it', () => {
    expect(code('src/services/postRevisionsApi.js')).not.toMatch(/\.(post|put|patch|delete)\s*\(|fetch\s*\(|createHttpClient/);
    const users = ['src/features/community/usePostRevisions.js', 'src/features/community/PostRevisionHistory.jsx', 'src/app/pages/PostDetailRoute.jsx', 'src/features/community/PostDetailPage.jsx'].filter((file) => /getPostRevisionsApi/.test(code(file)));
    expect(users).toEqual(['src/features/community/usePostRevisions.js']);
  });

  it('the router stays in src/app: the route builds the history, the page only places what it is given', () => {
    expect(code('src/app/pages/PostDetailRoute.jsx')).toMatch(/PostRevisionHistory/);
    expect(code('src/features/community/PostDetailPage.jsx')).not.toMatch(/PostRevisionHistory|usePostRevisions/);
  });
});

describe('the Community mock is fail-closed', () => {
  it('no fallback to the dataset\'s customer remains in the handler, and every route asks the Bearer check first', () => {
    const text = code('src/mocks/handlers/community.js');
    expect(text).not.toMatch(/USER_ID|\?\?\s*USER_ID|callerOf/);
    expect(text).toMatch(/authenticateBearer/);
    expect(text.match(/http\.(get|post|put|delete)\(/g)).toHaveLength(23); // 19 of Batch 20c, the picture upload and read of main (POST /uploads, GET /posts/{id}/attachments/{id}), and the two follow lists
    // every route goes through the caller check (asCaller, onPost, onProfile) or calls the Bearer check itself
    const routes = text.slice(text.indexOf('export const communityHandlers')).split(/\n {2}http\./).slice(1);
    for (const route of routes) expect(route, route.slice(0, 60)).toMatch(/asCaller|onPost\(|onProfile\(|authenticateBearer/);
  });

  it('the ownership gate does not touch the Community any more, and the Community state is per user', () => {
    const gate = code('src/mocks/handlers/ownership.js');
    expect(gate).not.toMatch(/\/me\/profile|'\/posts|\/follow|\/block/);
    const state = code('src/mocks/communityState.js');
    expect(state).toMatch(/written = new Map\(\)/);
    expect(state).not.toMatch(/written\s*\+=\s*1|written\s*>=/);
  });
});

describe('a lost answer is a candidate', () => {
  it('the reconciliation helper never returns a found post as the answer of a create', () => {
    const text = code('src/features/community/writing.js');
    expect(text).not.toMatch(/if \(found\) return found/);
    expect(text).toMatch(/candidatePostId/);
    expect(text).not.toMatch(/Idempotency|idempotencyKey|setTimeout|setInterval/);
  });
});
