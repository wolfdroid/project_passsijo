import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { listResearch, downloadResearchPdf } = await import('../src/services/researchService.js');
const { researchByline, researchVersionLine, researchTypeLabel, formatFileSize } =
  await import('../src/utils/research.js');
const { notificationTarget } = await import('../src/utils/notifications.js');
const { errorMessage } = await import('../src/utils/errors.js');

const realFetch = globalThis.fetch;
let calls;
beforeEach(() => {
  calls = [];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1 } });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
function fakeFetch(handler) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init.headers });
    return handler(String(url), init);
  };
}

test('byline and version line follow L1/L2 wording (WIB dates)', () => {
  const item = { publisher: 'Tim Riset BIONS', currentVersion: { versionNo: 1, publishedAt: '2026-12-04T20:00:00Z' } };
  assert.equal(researchByline(item), 'Tim Riset BIONS, 5 Des 2026, versi 1');
  const doc = {
    currentVersion: { versionNo: 2, publishedAt: '2026-12-09T03:00:00Z' },
    versions: [{ publishedAt: '2026-12-09T03:00:00Z' }, { publishedAt: '2026-12-08T03:00:00Z' }],
  };
  assert.equal(researchVersionLine(doc), 'Terbit 8 Des 2026. Versi 2, diperbarui 9 Des 2026');
  assert.equal(
    researchVersionLine({ currentVersion: { versionNo: 1, publishedAt: '2026-12-08T03:00:00Z' }, versions: [] }),
    'Terbit 8 Des 2026. Versi 1',
  );
  assert.equal(researchTypeLabel('EDUCATION'), 'Edukasi');
  assert.equal(formatFileSize(120345), '118 KB');
  assert.equal(formatFileSize(2.5 * 1024 * 1024), '2,5 MB');
  assert.equal(formatFileSize(null), null);
});

test('notification link /research/{id} opens research detail; bad shapes are refused', () => {
  assert.deepEqual(notificationTarget('/research/12'), { route: 'researchDetail', documentId: 12 });
  assert.equal(notificationTarget('/research/0'), null);
  assert.equal(notificationTarget('/research/12/versions/1'), null);
});

test('listResearch sends page, pageSize, and the picked type', async () => {
  fakeFetch(
    async () =>
      new Response(JSON.stringify({ data: [{ documentId: 1 }], page: 2, pageSize: 20, total: 21 }), { status: 200 }),
  );
  const result = await listResearch({ page: 2 });
  assert.equal(calls[0].url, 'http://api.test/api/v1/research?page=2&pageSize=20');
  assert.equal(result.total, 21);
  await listResearch({ documentType: 'COMPANY' });
  assert.equal(calls.at(-1).url, 'http://api.test/api/v1/research?page=1&pageSize=20&documentType=COMPANY');
});

test('PDF download: bytes with token; failure is read as a JSON error', async () => {
  fakeFetch(
    async () =>
      new Response(new Uint8Array([37, 80, 68, 70]), { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
  );
  const { bytes } = await downloadResearchPdf(5, 2);
  assert.deepEqual([...bytes], [37, 80, 68, 70]);
  assert.equal(calls[0].url, 'http://api.test/api/v1/research/5/versions/2/download');
  assert.equal(calls[0].headers.Authorization, 'Bearer tok');
  assert.match(calls[0].headers.Accept, /^application\/pdf/);

  fakeFetch(async () => new Response(JSON.stringify({ error: { code: 'FILE_NOT_AVAILABLE' } }), { status: 409 }));
  await assert.rejects(downloadResearchPdf(5, 2), (error) => error.code === 'FILE_NOT_AVAILABLE');
  assert.match(errorMessage({ code: 'FILE_NOT_AVAILABLE' }), /belum lolos pemeriksaan/);
});
