import { formatInstant } from '../../utils/dates.js';
import { ATTENTION_WORDS } from '../../utils/staffContract.js';
import { SERVICE_CODES } from '../../utils/staffOpsContract.js';
import { describeGrant, STAFF_DOMAIN_PAGES, STAFF_PAGES } from '../../utils/staffPermissions.js';
import { describeAge, SERVICE_INFO } from '../staffOps/staffOpsModel.js';
import { statusWord } from '../staffModeration/staffModerationModel.js';
import { PRIORITY_WORDS } from '../staffSupport/staffSupportModel.js';
import { STAFF_CARDS } from './staffModel.js';

/**
 * The Staff Dashboard model (UX-1B.3): PURE functions that turn the answers of the EXISTING staff reads into what the Dashboard draws. No React, no store, no network, no figure of its own: every number below is a field of an answer
 * of an existing domain read (support list `total`, moderation queue `total`, research list `total` per document status, ops status counts, service controls), and nothing is guessed when a read is not ready.
 *
 * A "read" is the object the domain hooks already return: `{ status: 'off' | 'loading' | 'error' | 'ready', data, error, retry, retrying }`. `off` means the user holds no grant for it: it is never shown and never asked.
 *
 * `total` follows the contract of each list: the number of ALL rows of the filter that was asked (not the length of the page): support `scope=queue` is the open cases nobody has taken, `scope=mine` the cases assigned to the caller;
 * the moderation queue is every revision waiting for a decision; the research list is the documents of one DOCUMENT status (DRAFT, APPROVED = "Tayang", WITHDRAWN).
 */

/** The greeting of the banner, from the hour of the day on the Jakarta clock of the app. */
export function greetingFor(date = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(date));
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

const dateLineFormat = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
/** Today's date in words on the Jakarta clock of the app ("Selasa, 22 Desember 2026"); it is the clock of the device, never a date copied from a design. */
export const formatDateLine = (date = new Date()) => dateLineFormat.format(date);

const countFormat = new Intl.NumberFormat('id-ID');
export const formatCount = (value) => countFormat.format(value);

/** One metric from one read. `status`: 'loading' | 'error' | 'ready'. A value exists ONLY when the read is ready (no zero stands in for "not loaded"). */
function metric(id, label, read, pick, { hint = null, tone = null } = {}) {
  const ready = read.status === 'ready' && read.data !== null;
  const resolve = (item) => (ready && typeof item === 'function' ? item(read.data) : (typeof item === 'function' ? null : item));
  return {
    id,
    label,
    status: ready ? 'ready' : read.status === 'error' ? 'error' : 'loading',
    value: ready ? pick(read.data) : null,
    hint: resolve(hint),
    tone: resolve(tone) ?? 'none',
    error: read.error ?? null,
    retry: read.retry,
    retrying: Boolean(read.retrying),
  };
}

/** The "next in the queue" block of one list read. */
function nextBlock(read, describeItem, emptyText) {
  if (read.status === 'ready' && read.data !== null) {
    const first = read.data.items[0];
    return { status: 'ready', empty: first === undefined, emptyText, rows: first === undefined ? [] : describeItem(first), error: null, retry: read.retry, retrying: false };
  }
  return { status: read.status === 'error' ? 'error' : 'loading', empty: false, emptyText, rows: [], error: read.error ?? null, retry: read.retry, retrying: Boolean(read.retrying) };
}

const supportNext = (item) => [
  { label: 'Kasus', value: `${item.caseNumber} · ${item.subject}` },
  { label: 'Prioritas', value: PRIORITY_WORDS[item.priority] ?? item.priority },
  { label: 'Batas balasan pertama', value: item.firstResponseDueAt === null ? 'Tidak ada batas' : formatInstant(item.firstResponseDueAt) },
];
/** `postStatus` is optional here: a revision whose status is missing simply has no such row (never a guess). */
const moderationNext = (item) => [
  { label: 'Revisi', value: `#${item.postRevisionId} oleh ${item.authorHandle}` },
  ...(typeof item.postStatus === 'string' && item.postStatus !== '' ? [{ label: 'Status postingan', value: statusWord(item.postStatus) }] : []),
  { label: 'Laporan terbuka', value: formatCount(item.openReports) },
  { label: 'Menunggu sejak', value: formatInstant(item.waitingSince) },
];

/** What the dashboard says about the attention list of the status read: known codes in words, an unknown code only as "something else". */
export function describeAttentionLine(status) {
  const known = status.attention.map((code) => ATTENTION_WORDS[code]);
  const unknown = status.unknownAttention.length;
  if (known.length === 0 && unknown === 0) return { tone: 'none', text: `Tidak ada yang perlu perhatian per ${formatInstant(status.asOf)}.` };
  const parts = [...known, ...(unknown > 0 ? [`ada ${unknown} hal lain yang belum dikenal aplikasi ini`] : [])];
  return { tone: 'attention', text: `Perlu perhatian: ${parts.join('; ')}. Per ${formatInstant(status.asOf)}.` };
}

const attentionCount = (status) => status.attention.length + status.unknownAttention.length;

/** The state of one panel that has no figure of its own: it is `ready` only when its read is. `error` and `retry` come from the read. */
const panelOf = (read) => ({
  status: read.status === 'ready' && read.data !== null ? 'ready' : read.status === 'error' ? 'error' : 'loading',
  error: read.error ?? null,
  retry: read.retry,
  retrying: Boolean(read.retrying),
});

/** "Status per layanan": the six switches of the service-controls answer, each with its name and whether it is on (never a count alone). */
function describeServices(read) {
  const panel = panelOf(read);
  if (panel.status !== 'ready') return { ...panel, rows: [], summary: null };
  const rows = read.data.map((control) => ({ code: control.serviceCode, label: SERVICE_INFO[control.serviceCode].label, enabled: control.enabled }));
  const off = rows.filter((row) => !row.enabled).length;
  return { ...panel, rows, summary: off === 0 ? 'Semua layanan menyala' : `${formatCount(off)} layanan mati`, on: rows.length - off, total: rows.length };
}

/** "Kesehatan antrean dan data": the current state the status answer reports (no history, no threshold of our own). */
function describeHealth(read) {
  const panel = panelOf(read);
  if (panel.status !== 'ready') return { ...panel, rows: [], note: null };
  const data = read.data;
  return {
    ...panel,
    rows: [
      { label: 'Menunggu diproses tertua', value: data.outbox.oldestDueAgeSeconds === null ? 'Tidak ada' : describeAge(data.outbox.oldestDueAgeSeconds) },
      { label: 'Penyelesaian terlambat', value: formatCount(data.settlements.overdue) },
      { label: 'Order dengan hasil belum pasti', value: formatCount(data.unknownOrders.count) },
      { label: 'Harga pasar terbaru', value: data.market.newestQuoteAgeSeconds === null ? 'Belum ada harga' : `${describeAge(data.market.newestQuoteAgeSeconds)} lalu` },
      { label: 'Koneksi database terpakai', value: `${formatCount(data.databasePool.inUse)} dari ${formatCount(data.databasePool.max)}` },
    ],
    note: `Keadaan saat ini per ${formatInstant(data.asOf)}, bukan riwayat.`,
  };
}

const ACTION_DONE = { ENABLE: 'dinyalakan', DISABLE: 'dimatikan' };

/** "Saklar Asisten AI": what the server says about the AI switch, as it says it. `onlyAi`: the person may change no other switch. */
function describeAiSwitch(read, onlyAi) {
  const panel = panelOf(read);
  const control = panel.status === 'ready' ? (read.data.find((item) => item.serviceCode === 'AI') ?? null) : null;
  if (panel.status !== 'ready' || control === null) return { ...panel, status: panel.status === 'ready' ? 'error' : panel.status, rows: [], note: null };
  const change = control.lastChange;
  return {
    ...panel,
    enabled: control.enabled,
    rows: [
      { label: 'Asisten AI', value: control.enabled ? 'Menyala' : 'Mati' },
      { label: 'Perubahan terakhir', value: change === null ? 'Belum pernah diubah' : `${ACTION_DONE[change.action][0].toUpperCase()}${ACTION_DONE[change.action].slice(1)} ${formatInstant(change.effectiveAt)}` },
      { label: 'Alasan terakhir', value: change === null || change.reason.trim() === '' ? 'Tidak dicatat' : change.reason },
      { label: 'Batas waktu mati', value: change === null || change.expiresAt === null ? 'Tidak ada' : formatInstant(change.expiresAt) },
    ],
    note: onlyAi ? 'Hanya saklar Asisten AI yang dapat Anda ubah. Saklar lain hanya terlihat.' : null,
  };
}

/** "Perubahan terakhir tiap saklar": one latest change per switch that has one, newest first (the answer holds no more than that). */
function describeLastChanges(read) {
  const panel = panelOf(read);
  if (panel.status !== 'ready') return { ...panel, rows: [], note: null };
  const rows = read.data
    .filter((control) => control.lastChange !== null)
    .sort((left, right) => Date.parse(right.lastChange.effectiveAt) - Date.parse(left.lastChange.effectiveAt))
    .map((control) => ({ code: control.serviceCode, label: `${SERVICE_INFO[control.serviceCode].label} ${ACTION_DONE[control.lastChange.action]}`, value: formatInstant(control.lastChange.effectiveAt) }));
  return { ...panel, rows, note: 'Satu perubahan terakhir per saklar, bukan riwayat lengkap.' };
}

/** "Modul yang dapat Anda buka" (ADMIN): every module with whether the grants of the session open it, and the role it needs when they do not. ADMIN opens Support and Operations only. */
function describeModules(pages) {
  const rows = STAFF_DOMAIN_PAGES.map((page) => {
    const available = pages.includes(page);
    return { page, title: STAFF_CARDS[page].title, available, need: available ? null : `Perlu peran ${STAFF_PAGES[page].grants.map(describeGrant).join(' atau ')}` };
  });
  const missing = rows.filter((row) => !row.available);
  const roles = [...new Set(missing.flatMap((row) => STAFF_PAGES[row.page].grants.map(describeGrant)))];
  return {
    rows,
    note: missing.length === 0 ? null : `Admin bukan akses penuh: ${missing.map((row) => row.title).join(' dan ')} memerlukan peran ${roles.join(' atau ')}.`,
  };
}

/** What one row of "Pekerjaan menunggu" says: the answers of its reads in one short line (a failed read never reads as "nothing waiting"). */
function workLine(reads, readyText) {
  if (reads.some((read) => read.status === 'error')) {
    if (reads.every((read) => read.status === 'error')) return { tone: 'error', text: reads.every((read) => read.error?.status === 403) ? 'Akses tidak tersedia' : 'Belum bisa dimuat' };
    return { tone: 'error', text: 'Sebagian angka belum bisa dimuat' };
  }
  if (reads.some((read) => read.status !== 'ready' || read.data === null)) return { tone: 'loading', text: 'Memuat…' };
  return { tone: 'none', text: readyText() };
}

function describeWork(pages, reads) {
  const lines = {
    support: () => workLine([reads.supportMine, reads.supportQueue], () => (reads.supportQueue.data.total > 0 ? `${formatCount(reads.supportQueue.data.total)} kasus menunggu di antrean` : 'Tidak ada yang menunggu')),
    moderation: () => workLine([reads.moderation], () => (reads.moderation.data.total > 0 ? `${formatCount(reads.moderation.data.total)} revisi menunggu keputusan` : 'Tidak ada yang menunggu')),
    research: () => workLine([reads.draft, reads.published, reads.withdrawn], () => (reads.draft.data.total > 0 ? `${formatCount(reads.draft.data.total)} dokumen masih draf` : 'Tidak ada dokumen draf')),
    serviceStatus: () => workLine([reads.opsStatus], () => (attentionCount(reads.opsStatus.data) > 0 ? `${formatCount(attentionCount(reads.opsStatus.data))} hal perlu perhatian` : 'Tidak ada yang perlu perhatian')),
    serviceControls: () => workLine([reads.controls], () => {
      const off = reads.controls.data.filter((control) => !control.enabled).length;
      return off === 0 ? 'Semua layanan menyala' : `${formatCount(off)} layanan mati`;
    }),
  };
  return pages.map((page) => ({ page, title: STAFF_CARDS[page].title, to: STAFF_PAGES[page].path, ...lines[page]() }));
}

/**
 * @param {{ supportMine: object, supportQueue: object, moderation: object, draft: object, published: object, withdrawn: object, opsStatus: object, controls: object }} reads
 * @param {{ securityOps?: boolean, grants?: string[], pages?: string[] }} access `grants`: the KNOWN active grants of the session (never an unknown code); `pages`: the domain pages those grants open. Both come from the session, never from an answer.
 */
export function describeDashboard(reads, { securityOps = false, grants = [], pages = [] } = {}) {
  const sections = [];
  const on = (read) => read.status !== 'off';
  const tradingOps = grants.includes('TRADING_OPS');

  if (on(reads.supportMine) || on(reads.supportQueue)) {
    sections.push({
      key: 'support',
      title: 'Dukungan Nasabah',
      metrics: [
        metric('support-mine', 'Kasus Saya', reads.supportMine, (data) => formatCount(data.total), { hint: 'Kasus yang Anda tangani sekarang' }),
        metric('support-queue', 'Kasus Antrean', reads.supportQueue, (data) => formatCount(data.total), { hint: 'Kasus baru yang belum diambil siapa pun' }),
      ],
      next: nextBlock(reads.supportQueue, supportNext, 'Antrean kosong. Tidak ada kasus yang menunggu.'),
      nextNote: 'Urutan dari server: batas balasan pertama paling awal di atas.',
    });
  }

  if (on(reads.moderation)) {
    sections.push({
      key: 'moderation',
      title: 'Moderasi Komunitas',
      metrics: [metric('moderation-queue', 'Revisi Menunggu', reads.moderation, (data) => formatCount(data.total), { hint: 'Revisi tulisan yang menunggu keputusan' })],
      next: nextBlock(reads.moderation, moderationNext, 'Antrean kosong. Tidak ada revisi yang menunggu.'),
      nextNote: null,
    });
  }

  if (on(reads.draft) || on(reads.published) || on(reads.withdrawn)) {
    sections.push({
      key: 'research',
      title: 'Penerbitan Riset',
      metrics: [
        metric('research-draft', 'Dokumen Draf', reads.draft, (data) => formatCount(data.total), { hint: 'Belum ada versi terbit' }),
        metric('research-published', 'Dokumen Tayang', reads.published, (data) => formatCount(data.total), { hint: 'Ada versi yang terbit' }),
        metric('research-withdrawn', 'Dokumen Ditarik', reads.withdrawn, (data) => formatCount(data.total), { hint: 'Tidak lagi dapat dibaca nasabah' }),
      ],
      next: null,
      nextNote: null,
    });
  }

  if (on(reads.opsStatus)) {
    const metrics = [
      metric('ops-attention', 'Perlu Perhatian', reads.opsStatus, (data) => formatCount(attentionCount(data)), { hint: 'Per catatan status layanan terakhir', tone: (data) => (attentionCount(data) > 0 ? 'attention' : 'none') }),
      metric('ops-dead', 'Tugas Gagal Permanen', reads.opsStatus, (data) => formatCount(data.outbox.dead), { hint: 'Peristiwa antrean kirim yang berhenti dicoba' }),
      metric('ops-due', 'Menunggu Diproses', reads.opsStatus, (data) => formatCount(data.outbox.due), { hint: 'Peristiwa antrean kirim yang sudah jatuh tempo' }),
    ];
    if (securityOps) {
      metrics.push(metric('ops-violations', 'Pelanggaran Validasi Data', reads.opsStatus, (data) => formatCount(data.validation.violations), { hint: 'Temuan pemeriksaan data' }));
      // TRADING_OPS has this figure in its own health panel; SECURITY_OPS (without it) gets it here.
      if (!tradingOps) metrics.push(metric('ops-pool', 'Koneksi Database Terpakai', reads.opsStatus, (data) => `${formatCount(data.databasePool.inUse)} dari ${formatCount(data.databasePool.max)}`, { hint: 'Koneksi yang sedang dipakai' }));
    }
    sections.push({ key: 'ops', title: 'Operasional Layanan', metrics, next: null, nextNote: null, errorTitle: 'Ringkasan perhatian tidak dapat dimuat' });
  }

  const status = reads.opsStatus;
  const attention = status.status === 'ready' && status.data !== null ? { status: 'ready', line: describeAttentionLine(status.data) } : { status: status.status };
  const controlsOn = on(reads.controls);
  const onlyAi = grants.includes('AI_OPS') && !grants.some((code) => ['TRADING_OPS', 'SECURITY_OPS', 'ADMIN'].includes(code));
  const everyRead = Object.values(reads);

  return {
    sections,
    attention,
    services: controlsOn ? describeServices(reads.controls) : null,
    health: tradingOps && on(reads.opsStatus) ? describeHealth(reads.opsStatus) : null,
    aiSwitch: controlsOn && grants.includes('AI_OPS') ? describeAiSwitch(reads.controls, onlyAi) : null,
    lastChanges: controlsOn && grants.includes('SECURITY_OPS') ? describeLastChanges(reads.controls) : null,
    modules: grants.includes('ADMIN') ? describeModules(pages) : null,
    shortcuts: pages.includes('research') ? { title: 'Pintasan Penerbitan Riset', note: 'Dokumen baru dimulai sebagai draf. Persetujuan dilakukan penerbit riset lain.', links: STAFF_CARDS.research.links } : null,
    work: describeWork(pages, reads),
    roles: grants.length === 0 ? null : { labels: grants.map((code) => (code === 'ADMIN' ? 'Admin (bukan akses penuh)' : describeGrant(code))), link: { to: STAFF_PAGES.access.path, label: 'Lihat Peran dan Akses' } },
    busy: everyRead.some((read) => read.status === 'loading'),
  };
}
