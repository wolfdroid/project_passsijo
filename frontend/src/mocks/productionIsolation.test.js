// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createServer } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { WORKER_FILE_NAME, assertDemoBuild, assertNoMockInBuild, readMswWorker } from '../../tools/mswWorkerPlugin.js';
import { parseConfig } from '../config.js';

const root = join(import.meta.dirname, '..', '..');
const outDirs = [];
// Batch 15d (RUN-15): this test builds and starts a Vite server IN-PROCESS under vitest (NODE_ENV=test). Sharing the project's default `node_modules/.vite` with a developer's running `npm run dev`, its dependency optimizer saw another config hash,
// removed the dev server's `node_modules/.vite/deps` and left a `deps_temp_*` folder behind (reproduced: deps present -> missing after only this test; the dev server then answered 504 "Outdated Optimize Dep"). A cache directory of its own keeps the two apart.
const cacheDir = mkdtempSync(join(tmpdir(), 'bions-vite-cache-'));

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

async function runBuild(env, mode = 'production') {
  const saved = { mode: process.env.VITE_API_MODE, base: process.env.VITE_API_BASE_URL, appEnv: process.env.VITE_APP_ENV };
  Object.assign(process.env, env);
  const outDir = mkdtempSync(join(tmpdir(), 'bions-build-'));
  outDirs.push(outDir);
  try {
    await build({ root, mode, logLevel: 'silent', build: { outDir, emptyOutDir: true } });
    return outDir;
  } finally {
    for (const [key, name] of [['mode', 'VITE_API_MODE'], ['base', 'VITE_API_BASE_URL'], ['appEnv', 'VITE_APP_ENV']]) {
      if (saved[key] === undefined) delete process.env[name];
      else process.env[name] = saved[key];
    }
  }
}

afterAll(() => [...outDirs, cacheDir].forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('production build with VITE_API_MODE=real', () => {
  it('builds, and holds no MSW, worker file, mock data or developer controls (Batch 18e: nor the consent, application or registration test hooks, the synthetic questionnaire, a fake legal text, or the synthetic Support cases (Batch 19b))', async () => {
    const outDir = await runBuild({ VITE_API_MODE: 'real', VITE_API_BASE_URL: '/api/v1', VITE_APP_ENV: 'production' });
    const all = files(outDir);
    expect(all.some((path) => path.endsWith(WORKER_FILE_NAME))).toBe(false);
    expect(all.some((path) => /browser-[\w-]+\.js$/.test(path))).toBe(false);
    for (const path of all.filter((p) => /\.(js|html|css)$/.test(p))) {
      const text = readFileSync(path, 'utf8');
      expect(text, path).not.toMatch(/\bconsole\.(log|info|warn|error|debug)\(/); // vite.config.js: the console of the public site stays empty
      expect(text, path).not.toMatch(/mockServiceWorker|setupWorker|bionsMock|raka_demo|bions-demo-sintetis|@mswjs|mock-only-sign-in-phrase|pengguna_baru|sinta_ops|mock-access\.|mock-refresh\.|SIM-INDEX-1\.0|Nadia P\.|Tim Riset BIONS|TICKET_PREVIEW|REVIEW_PREVIEW|reviewPreview|OrderReviewPreview|2754125|Situs demo|submissionMock|mock-stored|resultPreview|SubmissionResultPreview|RESULT_PREVIEW|2750000|Kelipatan 25|Dihitung setelah order dikirim|5\.075 sampai|MOCK_NEW_USER_UNSUPPORTED|publishPolicyVersion|setApplicationReview|approvePendingApplicationFor|expireAssessmentsFor|recordConsentFor|STARTING_CASH_FIXTURE|SIM-RQ-3|setRegistrationResponseLost|Dokumen uji, bukan teks hukum|RESEARCH_DOCUMENTS|data\/researchFiles|RESEARCH_GRANTS|seedResearchDocuments|grantResearchTo|withdrawResearch|setResearchDownloadFailure|LISENSI-SINTETIS|Catatan internal pengungkapan|BNSA: kas naik|data contoh\)\.|Versi sebelumnya \(isi lama|pastRevisions|listRevisions\(userId|CUSTOMERS_ONLY.*Staff use the moderation|Tiga angka yang saya baca lebih dulu|moderator_dina|penerbit_hadi|ops_trading_aji|ops_keamanan_tio|admin_bayu|staf_semua_peran|staf_lain|STAFF_FIXTURES|setStaffGrantsForTests|authenticateStaff|OPS_STATUS|QUEUE_SEEDS|DEMO_ASSIGNEE|staffSupportWritesForTests|setStaffSupportFaultForTests|setStaffModerationFaultForTests|setStaffResearchFaultForTests|staffResearchWritesForTests|researchStaffForTests|setUploadsDisabledForTests|setUploadLimitForTests|setResearchStaffDirectory|setResearchGrantResolver|registerUploadedPdf|researchForStaff|BIONS-MOCK-BLOCKED|BIONS-MOCK-HOLD|Mock-Test-Signature|penerbit_hadi|penerbit_rina|Dokumen tanpa versi|Menunggu tinjauan orang kedua|Draf dengan file diblokir|SCAN_DELAY_MS|staffModerationWritesForTests|moderationEventsForTests|setModerationDirectory|onCommunityReset|setCommunityWriteGuard|communityForModeration|SIM-GUARANTEE|moderator_dina|Contoh tulisan yang sudah dihapus|Saham TLNK pasti|Klaim keuntungan pasti berulang|Sudah meminta maaf, dicabut|Pembatasan singkat yang sudah berakhir|Versi sebelumnya \(isi lama|staffListCases|staffAssignCase|staffResolveCase|seededCustomerName|nasabah_contoh_a|Tidak bisa melihat portofolio setelah masuk|DEAD_OUTBOX_EVENTS|RETRYING_OUTBOX_EVENT|initialServiceControls|setStaffOpsFaultForTests|setOutboxEventStatusForTests|setServiceControlForTests|staffOpsWritesForTests|commitServiceChange|commitReplay|resetStaffOpsMock|Gelombang spam sedang dibersihkan|Pemeriksaan model selesai|MOCK_STAFF, margin masih tipis|DEMO_SUPPORT_CASES|seedSupportCasesFor|staffRepliesFor|resolveSupportCaseFor|setSupportResponseLost|openSupportCase|MAX_OPEN_CASES_MOCK|SUP-20261203-4KQ2MX|SUP-20261209-7HZ9RT|Saldo simulasi tidak berubah setelah ganti run|Order BNSA belum terisi semua/);
    }
  }, 60_000);
});

describe('order submission in a build (Batch 17b-PM)', () => {
  it('a real production build whose environment does not mention the switch bakes no "true" for VITE_ENABLE_ORDER_SUBMISSION: submission is OFF in it', async () => {
    const outDir = await runBuild({ VITE_API_MODE: 'real', VITE_API_BASE_URL: '/api/v1', VITE_APP_ENV: 'production' });
    for (const path of files(outDir).filter((p) => /\.(js|html)$/.test(p))) {
      expect(readFileSync(path, 'utf8'), path).not.toMatch(/VITE_ENABLE_ORDER_SUBMISSION\s*:\s*[`"']?(true|1)\b/);
    }
  }, 60_000);

  it('the public demo, which has no backend, switches it on explicitly (.env.demo) and is mock only', async () => {
    const demo = readFileSync(join(root, '.env.demo'), 'utf8');
    expect(demo).toMatch(/^VITE_API_MODE=mock$/m);
    expect(demo).toMatch(/^VITE_ENABLE_ORDER_SUBMISSION=true$/m);
    expect(readFileSync(join(root, '.env.example'), 'utf8')).toMatch(/^VITE_ENABLE_ORDER_SUBMISSION=false$/m);
  });
});

describe('a build with VITE_API_MODE=mock is refused', () => {
  it('fails with a clear message and writes nothing', async () => {
    await expect(runBuild({ VITE_API_MODE: 'mock', VITE_APP_ENV: 'production' })).rejects.toThrow(/VITE_API_MODE=mock is not allowed in a build/);
  }, 60_000);

  it.each([['mock'], [' MOCK '], ['Mock']])('assertNoMockInBuild rejects %j', (value) => {
    expect(() => assertNoMockInBuild({ VITE_API_MODE: value })).toThrow(/not allowed/);
  });

  it.each([['real'], [''], [undefined]])('assertNoMockInBuild accepts %j', (value) => {
    expect(() => assertNoMockInBuild({ VITE_API_MODE: value })).not.toThrow();
  });
});

describe('a build without its settings is refused', () => {
  it('names every missing setting, before anything is built', async () => {
    const error = await runBuild({ VITE_API_MODE: '', VITE_API_BASE_URL: '', VITE_APP_ENV: '' }).catch((reason) => reason);
    expect(error).toBeInstanceOf(Error);
    for (const name of ['VITE_API_MODE is required', 'VITE_APP_ENV is required']) expect(error.message).toContain(name);
    await expect(runBuild({ VITE_API_MODE: 'real', VITE_API_BASE_URL: '', VITE_APP_ENV: 'production' })).rejects.toThrow(/VITE_API_BASE_URL/);
  }, 60_000);

  it.each(['gateway', 'aws', 'demo'])('the settings of "npm run build:%s" are complete', (mode) => {
    const file = join(root, `.env.${mode}`);
    const env = Object.fromEntries([...readFileSync(file, 'utf8').matchAll(/^(VITE_\w+)=(.*?)\r?$/gm)].map((m) => [m[1], m[2]]));
    expect(() => parseConfig({ ...env, DEV: false })).not.toThrow();
  });
});

describe('the demo build (npm run build:demo)', () => {
  it('holds the mock API and its worker file, is not indexed, and sends every address to index.html', async () => {
    const outDir = await runBuild({ VITE_API_MODE: 'mock', VITE_API_BASE_URL: '/api/v1', VITE_APP_ENV: 'staging' }, 'demo');
    expect(readFileSync(join(outDir, WORKER_FILE_NAME), 'utf8')).toBe(readMswWorker());
    expect(readFileSync(join(outDir, 'index.html'), 'utf8')).toMatch(/<meta name="robots" content="noindex, nofollow"/);
    expect(readFileSync(join(outDir, '_redirects'), 'utf8')).toMatch(/^\/\*\s+\/index\.html\s+200\s*$/m);
    const code = files(outDir).filter((p) => p.endsWith('.js')).map((p) => readFileSync(p, 'utf8')).join('\n');
    expect(code).toMatch(/Demo tidak bisa dimulai/);
    expect(code).toMatch(/raka_demo/);
  }, 60_000);

  it('refuses the real API and the name production', () => {
    expect(() => assertDemoBuild({ VITE_API_MODE: 'real', VITE_APP_ENV: 'staging' })).toThrow(/VITE_API_MODE=mock/);
    expect(() => assertDemoBuild({ VITE_API_MODE: 'mock', VITE_APP_ENV: 'production' })).toThrow(/must not use/);
    expect(() => assertDemoBuild({ VITE_API_MODE: 'mock', VITE_APP_ENV: 'staging' })).not.toThrow();
  });
});

describe('the development server', () => {
  it('serves MSW\'s unmodified worker file from node_modules, and it is in no public folder', async () => {
    const server = await createServer({ root, cacheDir, logLevel: 'silent', server: { port: 5188, strictPort: false } });
    try {
      await server.listen();
      const address = server.httpServer.address();
      const response = await fetch(`http://localhost:${address.port}/${WORKER_FILE_NAME}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/javascript/);
      expect(await response.text()).toBe(readMswWorker());
      expect(readMswWorker()).toMatch(/INTEGRITY_CHECKSUM/);
    } finally {
      await server.close();
    }
  }, 60_000);
});
