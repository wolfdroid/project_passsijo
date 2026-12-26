import { describe, expect, it, vi } from 'vitest';
import { describeAttentionLine, describeDashboard, formatCount, formatDateLine, greetingFor } from './overviewModel.js';

/** The Dashboard model (UX-1B.3): every figure is a field of an existing read, `total` is the number of ALL rows (never the length of the page), nothing is a figure before its read is ready. */
const off = { status: 'off', data: null, error: null, retry: undefined, retrying: false };
const loading = { status: 'loading', data: null, error: null, retry: vi.fn(), retrying: false };
const failed = (status = 500) => ({ status: 'error', data: null, error: Object.assign(new Error('x'), { status }), retry: vi.fn(), retrying: false });
const ready = (data) => ({ status: 'ready', data, error: null, retry: vi.fn(), retrying: false });
const none = { supportMine: off, supportQueue: off, moderation: off, draft: off, published: off, withdrawn: off, opsStatus: off, controls: off };
const page = (items, total) => ({ items, page: 1, pageSize: 20, total });
const kase = { caseId: 7, caseNumber: 'SUP-20261201-ABC123', subject: 'Order belum terisi', priority: 'URGENT', firstResponseDueAt: '2026-12-22T04:30:00Z' };
const status = (overrides = {}) => ({ asOf: '2026-12-22T04:00:00Z', attention: [], unknownAttention: [], outbox: { due: 3, dead: 12, expiredClaims: 0 }, validation: { violations: 4 }, settlements: { overdue: 0, oldestDueAgeSeconds: null }, unknownOrders: { count: 0, oldestAgeSeconds: null }, market: { newestQuoteAgeSeconds: null }, databasePool: { open: 2, inUse: 1, max: 10 }, ...overrides });
const sectionOf = (model, key) => model.sections.find((section) => section.key === key);
const figure = (model, key, id) => sectionOf(model, key).metrics.find((metric) => metric.id === id);

describe('no read, no panel: a user without the grant gets nothing to draw', () => {
  it('every read off: no section and an attention line that is off', () => {
    const model = describeDashboard(none);
    expect(model.sections).toEqual([]);
    expect(model.attention).toEqual({ status: 'off' });
  });
});

describe('`total` is the number of all rows of the filter, never the length of the page', () => {
  it('Support: 57 cases in the queue and 2 in the page says 57; "mine" says its own total; the next case is the first of the queue', () => {
    const model = describeDashboard({ ...none, supportMine: ready(page([kase], 4)), supportQueue: ready(page([kase, { ...kase, caseId: 8 }], 57)) });
    expect(figure(model, 'support', 'support-queue').value).toBe('57');
    expect(figure(model, 'support', 'support-mine').value).toBe('4');
    expect(sectionOf(model, 'support').next.rows).toEqual([
      { label: 'Kasus', value: 'SUP-20261201-ABC123 · Order belum terisi' },
      { label: 'Prioritas', value: 'Mendesak' },
      { label: 'Batas balasan pertama', value: expect.stringMatching(/2026|22/) },
    ]);
  });

  it('Moderation: the total of the queue (1.250 is written the Indonesian way), the author and the open reports of the first revision', () => {
    const item = { postRevisionId: 3, authorHandle: 'penulis_a', postStatus: 'HELD_FOR_REVIEW', openReports: 2, waitingSince: '2026-12-21T01:00:00Z' };
    const model = describeDashboard({ ...none, moderation: ready(page([item], 1250)) });
    expect(figure(model, 'moderation', 'moderation-queue').value).toBe(formatCount(1250));
    expect(sectionOf(model, 'moderation').next.rows.map((row) => row.label)).toEqual(['Revisi', 'Status postingan', 'Laporan terbuka', 'Menunggu sejak']);
    expect(sectionOf(model, 'moderation').next.rows.slice(0, 2).map((row) => row.value)).toEqual(['#3 oleh penulis_a', 'Ditahan untuk ditinjau']);
  });

  it('a revision without `postStatus` has no such row and no guess (the field is optional here)', () => {
    const item = { postRevisionId: 4, authorHandle: 'penulis_b', openReports: 0, waitingSince: '2026-12-21T01:00:00Z' };
    const rows = sectionOf(describeDashboard({ ...none, moderation: ready(page([item], 1)) }), 'moderation').next.rows;
    expect(rows.map((row) => row.label)).toEqual(['Revisi', 'Laporan terbuka', 'Menunggu sejak']);
    expect(rows.map((row) => row.value).join(' ')).not.toMatch(/undefined|tidak dikenal/);
  });

  it('Research: each document status has its own total (Draf, Tayang = APPROVED, Ditarik)', () => {
    const model = describeDashboard({ ...none, draft: ready(page([], 6)), published: ready(page([], 11)), withdrawn: ready(page([], 2)) });
    expect(sectionOf(model, 'research').metrics.map((metric) => [metric.label, metric.value])).toEqual([['Dokumen Draf', '6'], ['Dokumen Tayang', '11'], ['Dokumen Ditarik', '2']]);
  });
});

describe('Operations and service controls', () => {
  it('the counts of the status read, the attention count with an unknown code counted but never worded as a guess', () => {
    const model = describeDashboard({ ...none, opsStatus: ready(status({ attention: ['OUTBOX_BACKLOG'], unknownAttention: ['NEW_CODE'] })) });
    expect(sectionOf(model, 'ops').metrics.map((metric) => [metric.label, metric.value])).toEqual([['Perlu Perhatian', '2'], ['Tugas Gagal Permanen', '12'], ['Menunggu Diproses', '3']]);
    expect(figure(model, 'ops', 'ops-attention').tone).toBe('attention');
    expect(model.attention.line.text).toContain('antrean kirim tertunda');
    expect(model.attention.line.text).toContain('belum dikenal');
    expect(model.attention.line.text).not.toContain('NEW_CODE');
  });

  it('SECURITY_OPS adds the data check that the same status read answers; other grants do not get it', () => {
    expect(sectionOf(describeDashboard({ ...none, opsStatus: ready(status()) }, { securityOps: true }), 'ops').metrics.map((metric) => metric.label)).toContain('Pelanggaran Validasi Data');
    expect(sectionOf(describeDashboard({ ...none, opsStatus: ready(status()) }), 'ops').metrics.map((metric) => metric.label)).not.toContain('Pelanggaran Validasi Data');
  });

  it('nothing needs attention: said with the time, tone none', () => {
    const model = describeDashboard({ ...none, opsStatus: ready(status()) });
    expect(model.attention.line.tone).toBe('none');
    expect(describeAttentionLine(status()).text).toMatch(/^Tidak ada yang perlu perhatian per /);
    expect(figure(model, 'ops', 'ops-attention').value).toBe('0');
  });

  it('the service controls: the six services by name with their state in words, the count of those that are off, and no metric of its own', () => {
    const controls = ['ORDER_SUBMISSION', 'SIMULATED_TRANSFERS', 'AI', 'COMMUNITY_POSTING', 'UPLOADS', 'MARKET_DATA'].map((serviceCode) => ({ serviceCode, enabled: serviceCode !== 'AI', lastChange: serviceCode === 'AI' ? { action: 'DISABLE', effectiveAt: '2026-12-20T02:00:00Z', expiresAt: null, reason: 'Latensi tinggi' } : null }));
    const model = describeDashboard({ ...none, controls: ready(controls) });
    expect(model.sections).toEqual([]);
    expect(model.services.summary).toBe('1 layanan mati');
    expect(model.services.rows.map((row) => [row.label, row.enabled])).toEqual([['Pengiriman order', true], ['Transfer simulasi', true], ['Asisten AI', false], ['Posting komunitas', true], ['Unggahan berkas', true], ['Data pasar', true]]);
    expect(describeDashboard({ ...none, controls: ready(controls.map((control) => ({ ...control, enabled: true }))) }).services.summary).toBe('Semua layanan menyala');
  });

  it('the AI switch panel (AI_OPS only) carries the state, the last change, its reason and its expiry from the contract; a switch that never changed says so', () => {
    const base = ['ORDER_SUBMISSION', 'SIMULATED_TRANSFERS', 'AI', 'COMMUNITY_POSTING', 'UPLOADS', 'MARKET_DATA'].map((serviceCode) => ({ serviceCode, enabled: true, lastChange: null }));
    const changed = base.map((control) => (control.serviceCode === 'AI' ? { ...control, enabled: false, lastChange: { action: 'DISABLE', effectiveAt: '2026-12-20T02:00:00Z', expiresAt: '2026-12-21T02:00:00Z', reason: 'Latensi tinggi' } } : control));
    const model = describeDashboard({ ...none, controls: ready(changed) }, { grants: ['AI_OPS'] });
    expect(model.aiSwitch.rows.map((row) => row.label)).toEqual(['Asisten AI', 'Perubahan terakhir', 'Alasan terakhir', 'Batas waktu mati']);
    expect(model.aiSwitch.rows[0].value).toBe('Mati');
    expect(model.aiSwitch.rows[1].value).toMatch(/^Dimatikan /);
    expect(model.aiSwitch.rows[2].value).toBe('Latensi tinggi');
    expect(model.aiSwitch.rows[3].value).not.toBe('Tidak ada');
    expect(model.aiSwitch.note).toBe('Hanya saklar Asisten AI yang dapat Anda ubah. Saklar lain hanya terlihat.');
    const never = describeDashboard({ ...none, controls: ready(base) }, { grants: ['AI_OPS', 'TRADING_OPS'] }).aiSwitch;
    expect(never.rows.map((row) => row.value)).toEqual(['Menyala', 'Belum pernah diubah', 'Tidak dicatat', 'Tidak ada']);
    expect(never.note).toBeNull(); // another grant may change other switches: the sentence would be untrue
    expect(describeDashboard({ ...none, controls: ready(base) }, { grants: ['TRADING_OPS'] }).aiSwitch).toBeNull(); // no AI_OPS: no panel
    expect(describeDashboard({ ...none, controls: ready([]) }, { grants: ['AI_OPS'] }).aiSwitch.status).toBe('error'); // a missing AI service is never "Menyala"
  });

  it('SECURITY_OPS: one latest change per switch that has one, newest first; no one else gets the list', () => {
    const controls = ['ORDER_SUBMISSION', 'SIMULATED_TRANSFERS', 'AI', 'COMMUNITY_POSTING', 'UPLOADS', 'MARKET_DATA'].map((serviceCode) => ({
      serviceCode,
      enabled: true,
      lastChange: { AI: { action: 'DISABLE', effectiveAt: '2026-12-22T02:12:00Z', expiresAt: null, reason: 'r1' }, UPLOADS: { action: 'ENABLE', effectiveAt: '2026-12-21T02:00:00Z', expiresAt: null, reason: 'r2' } }[serviceCode] ?? null,
    }));
    const model = describeDashboard({ ...none, controls: ready(controls) }, { grants: ['SECURITY_OPS'] });
    expect(model.lastChanges.rows.map((row) => row.label)).toEqual(['Asisten AI dimatikan', 'Unggahan berkas dinyalakan']);
    expect(model.lastChanges.note).toBe('Satu perubahan terakhir per saklar, bukan riwayat lengkap.');
    expect(JSON.stringify(model.lastChanges)).not.toMatch(/r1|r2/); // the reason is not part of this list
    expect(describeDashboard({ ...none, controls: ready(controls) }, { grants: ['AI_OPS'] }).lastChanges).toBeNull();
  });
});

describe('queue and data health (TRADING_OPS) comes from the status answer only', () => {
  const full = status({
    outbox: { due: 12, oldestDueAgeSeconds: 240, expiredClaims: 0, dead: 1 },
    settlements: { overdue: 0, oldestDueAgeSeconds: null },
    unknownOrders: { count: 2, oldestAgeSeconds: 30 },
    market: { newestQuoteAgeSeconds: 8 },
    databasePool: { open: 5, inUse: 3, max: 10 },
  });
  it('the five rows and the sentence that says it is the present, not history', () => {
    const model = describeDashboard({ ...none, opsStatus: ready(full) }, { grants: ['TRADING_OPS'] });
    expect(model.health.rows.map((row) => [row.label, row.value])).toEqual([
      ['Menunggu diproses tertua', '4 menit'],
      ['Penyelesaian terlambat', '0'],
      ['Order dengan hasil belum pasti', '2'],
      ['Harga pasar terbaru', '8 detik lalu'],
      ['Koneksi database terpakai', '3 dari 10'],
    ]);
    expect(model.health.note).toMatch(/^Keadaan saat ini per .*, bukan riwayat\.$/);
  });
  it('an age the server does not give is said so, never a zero; other grants have no such panel', () => {
    const quiet = { ...full, outbox: { ...full.outbox, oldestDueAgeSeconds: null }, market: { newestQuoteAgeSeconds: null } };
    const rows = describeDashboard({ ...none, opsStatus: ready(quiet) }, { grants: ['TRADING_OPS'] }).health.rows;
    expect(rows[0].value).toBe('Tidak ada');
    expect(rows[3].value).toBe('Belum ada harga');
    expect(describeDashboard({ ...none, opsStatus: ready(full) }, { grants: ['SECURITY_OPS'] }).health).toBeNull();
    expect(describeDashboard({ ...none, opsStatus: loading }, { grants: ['TRADING_OPS'] }).health).toMatchObject({ status: 'loading', rows: [] });
  });
  it('SECURITY_OPS without TRADING_OPS gets the pool as a metric; with TRADING_OPS it is in the health panel instead', () => {
    const pool = (grants) => sectionOf(describeDashboard({ ...none, opsStatus: ready(full) }, { securityOps: true, grants }), 'ops').metrics.map((metric) => metric.label);
    expect(pool(['SECURITY_OPS'])).toContain('Koneksi Database Terpakai');
    expect(pool(['SECURITY_OPS', 'TRADING_OPS'])).not.toContain('Koneksi Database Terpakai');
  });
});

describe('ADMIN: which modules open, which need another role', () => {
  it('ADMIN opens Support and Operations only; Moderation and Research say which role they need, and the note says ADMIN is not full access', () => {
    const model = describeDashboard(none, { grants: ['ADMIN'], pages: ['support', 'serviceStatus', 'serviceControls'] });
    expect(model.modules.rows.map((row) => [row.title, row.available, row.need])).toEqual([
      ['Dukungan Nasabah', true, null],
      ['Moderasi Komunitas', false, 'Perlu peran Moderator'],
      ['Penerbitan Riset', false, 'Perlu peran Penerbit riset'],
      ['Status Layanan', true, null],
      ['Kontrol Simulasi', true, null],
    ]);
    expect(model.modules.note).toBe('Admin bukan akses penuh: Moderasi Komunitas dan Penerbitan Riset memerlukan peran Moderator atau Penerbit riset.');
  });
  it('no ADMIN grant, no panel; ADMIN who also holds Moderator no longer needs that role', () => {
    expect(describeDashboard(none, { grants: ['SUPPORT'], pages: ['support'] }).modules).toBeNull();
    const both = describeDashboard(none, { grants: ['ADMIN', 'MODERATOR'], pages: ['support', 'moderation', 'serviceStatus', 'serviceControls'] }).modules;
    expect(both.rows.find((row) => row.page === 'moderation').available).toBe(true);
    expect(both.note).not.toContain('Moderator atau');
  });
});

describe('"Pekerjaan menunggu", "Peran aktif" and the research shortcuts follow the session, and say what the reads say', () => {
  it('one row per page the grants open, in the order of the design, each with the route', () => {
    const model = describeDashboard(none, { grants: ['SUPPORT', 'MODERATOR'], pages: ['support', 'moderation'] });
    expect(model.work.map((row) => [row.title, row.to])).toEqual([['Dukungan Nasabah', '/staff/dukungan'], ['Moderasi Komunitas', '/staff/moderasi']]);
  });
  it('a failed read is never "nothing is waiting": 403 says access, another failure says it could not load, one of two says partial', () => {
    const line = (reads) => describeDashboard({ ...none, ...reads }, { grants: ['SUPPORT'], pages: ['support'] }).work[0];
    expect(line({ supportMine: failed(403), supportQueue: failed(403) })).toMatchObject({ tone: 'error', text: 'Akses tidak tersedia' });
    expect(line({ supportMine: failed(500), supportQueue: failed(500) })).toMatchObject({ tone: 'error', text: 'Belum bisa dimuat' });
    expect(line({ supportMine: failed(500), supportQueue: ready(page([], 3)) })).toMatchObject({ tone: 'error', text: 'Sebagian angka belum bisa dimuat' });
    expect(line({ supportMine: loading, supportQueue: ready(page([], 3)) })).toMatchObject({ tone: 'loading', text: 'Memuat…' });
    expect(line({ supportMine: ready(page([], 0)), supportQueue: ready(page([], 0)) })).toMatchObject({ tone: 'none', text: 'Tidak ada yang menunggu' });
  });
  it('the roles are in words (ADMIN with the warning), only the known ones; none, no panel', () => {
    expect(describeDashboard(none, { grants: ['SUPPORT', 'ADMIN'], pages: [] }).roles).toEqual({ labels: ['Dukungan', 'Admin (bukan akses penuh)'], link: { to: '/staff/peran-akses', label: 'Lihat Peran dan Akses' } });
    expect(describeDashboard(none).roles).toBeNull();
  });
  it('the research shortcuts exist only when the research page is open to the user, with the two real routes', () => {
    expect(describeDashboard(none, { grants: ['RESEARCH_PUBLISHER'], pages: ['research'] }).shortcuts.links).toEqual([{ label: 'Buat dokumen baru', to: '/staff/riset/baru' }, { label: 'Kelola penulis', to: '/staff/riset/penulis' }]);
    expect(describeDashboard(none, { grants: ['SUPPORT'], pages: ['support'] }).shortcuts).toBeNull();
  });
  it('`busy` is true while any read loads and false when all have answered (an error is an answer)', () => {
    expect(describeDashboard({ ...none, supportMine: loading }).busy).toBe(true);
    expect(describeDashboard({ ...none, supportMine: failed(), supportQueue: ready(page([], 1)) }).busy).toBe(false);
  });
});

describe('loading, empty and error never look like a figure', () => {
  it('while a read loads there is NO value (not a zero), and an error has none either', () => {
    const model = describeDashboard({ ...none, supportMine: loading, supportQueue: failed() });
    expect(figure(model, 'support', 'support-mine')).toMatchObject({ status: 'loading', value: null });
    expect(figure(model, 'support', 'support-queue')).toMatchObject({ status: 'error', value: null });
    expect(sectionOf(model, 'support').next).toMatchObject({ status: 'error', rows: [] });
  });

  it('an empty queue is a real zero with a sentence; it is "ready", not "loading"', () => {
    const model = describeDashboard({ ...none, supportMine: ready(page([], 0)), supportQueue: ready(page([], 0)) });
    expect(figure(model, 'support', 'support-queue')).toMatchObject({ status: 'ready', value: '0' });
    expect(sectionOf(model, 'support').next).toMatchObject({ status: 'ready', empty: true, emptyText: 'Antrean kosong. Tidak ada kasus yang menunggu.' });
  });

  it('a failed read does not erase the figures of the other reads (partial error)', () => {
    const model = describeDashboard({ ...none, supportMine: failed(403), supportQueue: ready(page([kase], 9)), moderation: ready(page([], 3)) });
    expect(figure(model, 'support', 'support-mine').status).toBe('error');
    expect(figure(model, 'support', 'support-queue').value).toBe('9');
    expect(figure(model, 'moderation', 'moderation-queue').value).toBe('3');
  });

  it('the line of attention is loading while the status loads, and says nothing of an error (the panel says it once)', () => {
    expect(describeDashboard({ ...none, opsStatus: loading }).attention).toEqual({ status: 'loading' });
    expect(describeDashboard({ ...none, opsStatus: failed() }).attention).toEqual({ status: 'error' });
  });
});

describe('the date and the greeting follow the clock of the device', () => {
  it('the date is written in Indonesian on the Jakarta calendar (22 Desember 2026 is a Selasa); 23:30 UTC is already the next day in Jakarta', () => {
    expect(formatDateLine(new Date('2026-12-22T03:00:00Z'))).toBe('Selasa, 22 Desember 2026');
    expect(formatDateLine(new Date('2026-12-22T23:30:00Z'))).toBe('Rabu, 23 Desember 2026');
  });
});

describe('the greeting follows the Jakarta clock', () => {
  it.each([['2026-12-22T00:30:00Z', 'Selamat pagi'], ['2026-12-22T05:00:00Z', 'Selamat siang'], ['2026-12-22T09:00:00Z', 'Selamat sore'], ['2026-12-22T13:00:00Z', 'Selamat malam']])('%s is "%s"', (instant, words) => {
    expect(greetingFor(new Date(instant))).toBe(words);
  });
});
