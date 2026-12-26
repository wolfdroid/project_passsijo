import { describe, expect, it, vi } from 'vitest';
import { describeAttentionLine, describeDashboard, formatDateLine, greetingFor } from './overviewModel.js';

/** The Dashboard model (UX-1B.3): every figure is a field of an existing read, `total` is the number of ALL rows (never the length of the page), nothing is a figure before its read is ready. */
const off = { status: 'off', data: null, error: null, retry: undefined, retrying: false };
const loading = { status: 'loading', data: null, error: null, retry: vi.fn(), retrying: false };
const failed = (status = 500) => ({ status: 'error', data: null, error: Object.assign(new Error('x'), { status }), retry: vi.fn(), retrying: false });
const ready = (data) => ({ status: 'ready', data, error: null, retry: vi.fn(), retrying: false });
const none = { supportMine: off, supportQueue: off, moderation: off, draft: off, published: off, withdrawn: off, opsStatus: off, controls: off };
const page = (items, total) => ({ items, page: 1, pageSize: 6, total });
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
    expect(figure(model, 'support', 'queue').value).toBe('57');
    expect(figure(model, 'support', 'mine').value).toBe('4');
    expect(sectionOf(model, 'support').next.item).toEqual({
      title: 'SUP-20261201-ABC123 · Order belum terisi',
      meta: [
        { icon: 'priority-high', label: 'Prioritas', value: 'Mendesak' },
        { icon: 'schedule', label: 'Batas balasan pertama', value: 'Balas sebelum 22 Des 2026, 11.30 WIB' },
      ],
    });
  });

  it('Moderation: the total of the queue (1.250 is written the Indonesian way), the author and the open reports of the first revision', () => {
    const item = { postRevisionId: 3, authorHandle: 'penulis_a', postStatus: 'HELD_FOR_REVIEW', openReports: 2, waitingSince: '2026-12-21T01:00:00Z' };
    const model = describeDashboard({ ...none, moderation: ready(page([item], 1250)) });
    expect(figure(model, 'moderation', 'revisions').value).toBe('1.250');
    expect(sectionOf(model, 'moderation').next.item.title).toBe('#3 oleh penulis_a');
    expect(sectionOf(model, 'moderation').next.item.meta.slice(0, 2).map((fact) => [fact.label, fact.value])).toEqual([['Status postingan', 'Ditahan untuk ditinjau'], ['Laporan terbuka', '2 laporan terbuka']]);
  });

  it('a revision without `postStatus` has no such fact and no guess (the field is optional here)', () => {
    const item = { postRevisionId: 4, authorHandle: 'penulis_b', openReports: 0, waitingSince: '2026-12-21T01:00:00Z' };
    const meta = sectionOf(describeDashboard({ ...none, moderation: ready(page([item], 1)) }), 'moderation').next.item.meta.filter(Boolean);
    expect(meta.map((fact) => fact.label)).toEqual(['Laporan terbuka', 'Menunggu sejak']);
    expect(meta.map((fact) => fact.value).join(' ')).not.toMatch(/undefined|tidak dikenal/);
  });

  it('Research: each document status has its own total (Draf, Tayang = APPROVED, Ditarik)', () => {
    const model = describeDashboard({ ...none, draft: ready(page([], 6)), published: ready(page([], 11)), withdrawn: ready(page([], 2)) });
    expect(sectionOf(model, 'research').metrics.map((metric) => [metric.label, metric.value])).toEqual([['Dokumen Draf', '6'], ['Dokumen Tayang', '11'], ['Dokumen Ditarik', '2']]);
  });
});

describe('Operations and service controls', () => {
  it('the counts of the status read, the attention count with an unknown code counted but never worded as a guess', () => {
    const model = describeDashboard({ ...none, opsStatus: ready(status({ attention: ['OUTBOX_BACKLOG'], unknownAttention: ['NEW_CODE'] })) });
    expect(sectionOf(model, 'serviceStatus').metrics.map((metric) => [metric.label, metric.value])).toEqual([['Perlu Perhatian', '2'], ['Tugas Gagal Permanen', '12'], ['Menunggu Diproses', '3']]);
    expect(figure(model, 'serviceStatus', 'attention').tone).toBe('attention');
    expect(model.attention.line.text).toContain('antrean kirim tertunda');
    expect(model.attention.line.text).toContain('belum dikenal');
    expect(model.attention.line.text).not.toContain('NEW_CODE');
  });

  it('SECURITY_OPS adds the data check that the same status read answers; other grants do not get it', () => {
    expect(sectionOf(describeDashboard({ ...none, opsStatus: ready(status()) }, { securityOps: true }), 'serviceStatus').metrics.map((metric) => metric.label)).toContain('Pelanggaran Validasi Data');
    expect(sectionOf(describeDashboard({ ...none, opsStatus: ready(status()) }), 'serviceStatus').metrics.map((metric) => metric.label)).not.toContain('Pelanggaran Validasi Data');
  });

  it('nothing needs attention: said with the time, tone none', () => {
    const model = describeDashboard({ ...none, opsStatus: ready(status()) });
    expect(model.attention.line.tone).toBe('none');
    expect(describeAttentionLine(status()).text).toMatch(/^Tidak ada yang perlu perhatian per /);
    expect(figure(model, 'serviceStatus', 'attention').value).toBe('0');
  });

  it('the service controls: the six services by name with their state in words, the count of those that are off, and no metric of its own', () => {
    const controls = ['ORDER_SUBMISSION', 'SIMULATED_TRANSFERS', 'AI', 'COMMUNITY_POSTING', 'UPLOADS', 'MARKET_DATA'].map((serviceCode) => ({ serviceCode, enabled: serviceCode !== 'AI', lastChange: serviceCode === 'AI' ? { action: 'DISABLE', effectiveAt: '2026-12-20T02:00:00Z', expiresAt: null, reason: 'Latensi tinggi' } : null }));
    const model = describeDashboard({ ...none, controls: ready(controls) });
    expect(model.sections).toEqual([]);
    expect(model.services.summary).toBe('1 layanan mati');
    expect(model.services.rows.map((row) => [row.label, row.enabled])).toEqual([['Pengiriman order', true], ['Transfer simulasi', true], ['Asisten AI', false], ['Posting komunitas', true], ['Unggahan berkas', true], ['Data pasar', true]]);
    expect(describeDashboard({ ...none, controls: ready(controls.map((control) => ({ ...control, enabled: true }))) }).services.summary).toBe('Semua layanan menyala');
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
  it('the five rows, in the operations section, and the sentence that says it is the present, not history', () => {
    const { health } = sectionOf(describeDashboard({ ...none, opsStatus: ready(full) }, { grants: ['TRADING_OPS'] }), 'serviceStatus');
    expect(health.rows.map((row) => [row.label, row.value])).toEqual([
      ['Menunggu diproses tertua', '4 menit'],
      ['Penyelesaian terlambat', '0'],
      ['Order dengan hasil belum pasti', '2'],
      ['Harga pasar terbaru', '8 detik lalu'],
      ['Koneksi database terpakai', '3 dari 10'],
    ]);
    expect(health.note).toMatch(/^Keadaan saat ini per .*, bukan riwayat\.$/);
  });
  it('an age the server does not give is said so, never a zero; other grants have no such list', () => {
    const quiet = { ...full, outbox: { ...full.outbox, oldestDueAgeSeconds: null }, market: { newestQuoteAgeSeconds: null } };
    const rows = describeDashboard({ ...none, opsStatus: ready(quiet) }, { grants: ['TRADING_OPS'] }).sections[0].health.rows;
    expect(rows[0].value).toBe('Tidak ada');
    expect(rows[3].value).toBe('Belum ada harga');
    expect(describeDashboard({ ...none, opsStatus: ready(full) }, { grants: ['SECURITY_OPS'] }).sections[0].health).toBeNull();
    expect(describeDashboard({ ...none, opsStatus: loading }, { grants: ['TRADING_OPS'] }).sections[0].health).toBeNull();
  });
  it('SECURITY_OPS without TRADING_OPS gets the pool as a metric; with TRADING_OPS it is in the health list instead', () => {
    const pool = (grants) => sectionOf(describeDashboard({ ...none, opsStatus: ready(full) }, { securityOps: true, grants }), 'serviceStatus').metrics.map((metric) => metric.label);
    expect(pool(['SECURITY_OPS'])).toContain('Koneksi Database Terpakai');
    expect(pool(['SECURITY_OPS', 'TRADING_OPS'])).not.toContain('Koneksi Database Terpakai');
  });
});

describe('"Peran aktif" follows the session, the research shortcuts follow the reads', () => {
  it('the roles are in words (ADMIN with the warning), only the known ones; none, no panel', () => {
    expect(describeDashboard(none, { grants: ['SUPPORT', 'ADMIN'] }).roles).toEqual(['Dukungan', 'Admin (bukan akses penuh)']);
    expect(describeDashboard(none).roles).toBeNull();
  });
  it('the research shortcuts exist only when the research page is open to the user, with the two real routes', () => {
    const model = describeDashboard({ ...none, draft: loading, supportMine: loading });
    expect(sectionOf(model, 'research').links.map((link) => [link.label, link.to])).toEqual([['Buat dokumen baru', '/staff/riset/baru'], ['Kelola penulis', '/staff/riset/penulis']]);
    expect(sectionOf(model, 'support').links).toEqual([]);
  });
  it('`busy` is true while any read loads and false when all have answered (an error is an answer)', () => {
    expect(describeDashboard({ ...none, supportMine: loading }).busy).toBe(true);
    expect(describeDashboard({ ...none, supportMine: failed(), supportQueue: ready(page([], 1)) }).busy).toBe(false);
  });
});

describe('loading, empty and error never look like a figure', () => {
  it('while a read loads there is NO value (not a zero), and an error has none either', () => {
    const model = describeDashboard({ ...none, supportMine: loading, supportQueue: failed() });
    expect(figure(model, 'support', 'mine')).toMatchObject({ status: 'loading', value: null });
    expect(figure(model, 'support', 'queue')).toMatchObject({ status: 'error', value: null });
    expect(sectionOf(model, 'support').next).toMatchObject({ status: 'error', item: null });
  });

  it('an empty queue is a real zero with a sentence; it is "ready", not "loading"', () => {
    const model = describeDashboard({ ...none, supportMine: ready(page([], 0)), supportQueue: ready(page([], 0)) });
    expect(figure(model, 'support', 'queue')).toMatchObject({ status: 'ready', value: '0' });
    expect(sectionOf(model, 'support').next).toMatchObject({ status: 'ready', empty: true, emptyText: 'Antrean kosong. Tidak ada kasus yang menunggu.' });
  });

  it('a failed read does not erase the figures of the other reads (partial error)', () => {
    const model = describeDashboard({ ...none, supportMine: failed(403), supportQueue: ready(page([kase], 9)), moderation: ready(page([], 3)) });
    expect(figure(model, 'support', 'mine').status).toBe('error');
    expect(figure(model, 'support', 'queue').value).toBe('9');
    expect(figure(model, 'moderation', 'revisions').value).toBe('3');
  });

  it('the line of attention is loading while the status loads, and says nothing of an error (the panel says it once)', () => {
    expect(describeDashboard({ ...none, opsStatus: loading }).attention).toEqual({ status: 'loading' });
    expect(describeDashboard({ ...none, opsStatus: failed() }).attention).toEqual({ status: 'error' });
  });
});

describe('English, when the language is given', () => {
  it('the figures, the next case, the services and the roles', () => {
    const model = describeDashboard({ ...none, supportMine: ready(page([], 1250)), supportQueue: ready(page([kase], 1)) }, { grants: ['ADMIN'] }, 'en');
    expect(figure(model, 'support', 'mine')).toMatchObject({ label: 'My Cases', value: '1,250' });
    expect(sectionOf(model, 'support').next.item.meta.map((fact) => fact.value)).toEqual(['Urgent', 'Reply before 22 Dec 2026, 11:30 WIB']);
    expect(model.roles).toEqual(['Admin (not full access)']);
    expect(describeAttentionLine(status({ attention: ['OUTBOX_BACKLOG'] }), 'en').text).not.toMatch(/antrean|perhatian/);
    expect(formatDateLine(new Date('2026-12-22T03:00:00Z'), 'en')).toMatch(/^Tuesday,? 22 December 2026$/);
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
