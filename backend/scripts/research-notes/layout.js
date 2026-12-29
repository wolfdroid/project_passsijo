/**
 * The look of a research note: HTML and SVG that Chrome prints to an A5 PDF (scripts/render-research.js).
 * A5, because one page then fills a phone screen without zooming. Colours are the web app's (frontend/src/styles/index.css).
 * Every page says that it is a simulation. Text may hold HTML: it comes from the notes in this folder, never from a user.
 */
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const TEAL = '#00897b';
export const ORANGE = '#d9601a';
export const PURPLE = '#7a4fd1';
const GREY = '#9aa3ad';
const INK = '#18222e';
const INK2 = '#4a5563';
const LINE = '#d9dee3';
const WIDTH = 350; // the text width of the page in points

// ───────────── numbers and dates, the Indonesian way ─────────────
export const num = (value, digits = 0) => Number(value).toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const rp = (value) => `Rp${num(value)}`;
export const change = (from, to) => (to / from - 1) * 100;
/** 6.33 -> "+6,3%", -1 -> "−1,0%" */
export const signed = (value, digits = 1) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${num(Math.abs(value), digits)}%`;
/** Without a sign, for a sentence that says "naik" or "turun" itself. */
export const size = (value, digits = 1) => `${num(Math.abs(value), digits)}%`;
/** The same number for an English sentence: "14,8%" -> "14.8%", "Rp1.205" -> "Rp1,205". */
export const en = (formatted) => formatted.replace(/[.,]/g, (mark) => (mark === ',' ? '.' : ','));
const parts = (date) => date.split('-').map(Number);
export const longDate = (date) => `${parts(date)[2]} ${MONTHS[parts(date)[1] - 1]} ${parts(date)[0]}`;
export const shortDate = (date) => `${parts(date)[2]} ${MONTHS[parts(date)[1] - 1].slice(0, 3)}`;
const jakarta = (iso) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString();
export const publishedLine = (iso) => {
  const local = jakarta(iso);
  return `${DAYS[new Date(local).getUTCDay()]}, ${longDate(local.slice(0, 10))}, ${local.slice(11, 16).replace(':', '.')} WIB`;
};

// ───────────── text blocks ─────────────
export const p = (...text) => text.map((t) => `<p>${t}</p>`).join('');
export const h = (text) => `<h2>${text}</h2>`;
export const list = (...items) => `<ul>${items.map((t) => `<li>${t}</li>`).join('')}</ul>`;
export const quote = (text) => `<blockquote>${text}</blockquote>`;
export const box = (title, html, tone = 'sky') => `<section class="box ${tone}"><h3>${title}</h3>${html}</section>`;
export const figure = (title, svg, note = '') => `<figure><figcaption>${title}</figcaption>${svg}${note ? `<p class="note">${note}</p>` : ''}</figure>`;

/** Key figures: [{ label, value, note, tone }], two to four of them. */
export const tiles = (items) =>
  `<div class="tiles n${items.length}">${items.map(({ label, value, note = '', tone = '' }) => `<div class="tile"><span>${label}</span><b>${value}</b>${note ? `<i class="${tone}">${note}</i>` : ''}</div>`).join('')}</div>`;

/** What the desk thinks of the business, on a scale of three. Never "buy" or "sell": BIONS gives no recommendations. */
export const view = (position, text) =>
  `<section class="view"><div class="scale">${['Hati-hati', 'Netral', 'Positif'].map((word, i) => `<span class="${i === position ? 'on' : ''}">${word}</span>`).join('')}</div><p>${text}</p></section>`;

export const table = (head, rows, { note = '' } = {}) =>
  `<table><thead><tr>${head.map((cell) => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>${note ? `<p class="note">${note}</p>` : ''}`;

export const timeline = (items) => `<ol class="time">${items.map(([when, what]) => `<li><b>${when}</b><span>${what}</span></li>`).join('')}</ol>`;

/** Two things side by side: [{ title, logo, rows: [[label, value]] }] */
export const versus = (sides) =>
  `<div class="versus">${sides.map(({ title, logo, rows, text = '' }) => `<div><h3>${logo ? `<img src="${logo}" alt="">` : ''}${title}</h3>${text ? `<p>${text}</p>` : ''}<dl>${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl></div>`).join('')}</div>`;

export const sources = (...items) => `<section class="end"><h3>Sumber</h3><p>${items.join(' ')}</p></section>`;
export const english = (text) => `<section class="english" lang="en"><h3>In English</h3><p>${text}</p></section>`;

// ───────────── charts ─────────────
const svg = (height, content) => `<svg viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}pt" height="${height}pt" role="img">${content}</svg>`;
const text = (x, y, content, { anchor = 'start', weight = 400, fill = INK2, size: px = 7.6 } = {}) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-weight="${weight}" fill="${fill}" font-size="${px}">${content}</text>`;
/** Clean axis steps (1, 2, 2.5 or 5 times a power of ten), about four of them. */
function ticks(low, high) {
  const raw = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw);
  const out = [];
  for (let value = Math.ceil(low / step) * step; value <= high + step / 1000; value += step) out.push(value);
  return out;
}

/**
 * Lines over time. series: [{ name, color, points: [{ d: 'YYYY-MM-DD', v }] }]; marks: [{ d, label, below, anchor }] on the first line.
 * A line is named at its end, so there is no legend. axis: [[d, label]] instead of the month names.
 */
export function lines(series, { height = 150, marks = [], format = (v) => num(v), reference = null, endGap = 44, axis = null } = {}) {
  const [left, right, top, bottom] = [34, WIDTH - endGap, 14, height - 18];
  const all = series.flatMap((s) => s.points);
  const days = [...new Set(all.map((point) => point.d))].sort();
  const values = [...all.map((point) => point.v), ...(reference ? [reference.value] : [])];
  const pad = (Math.max(...values) - Math.min(...values)) * 0.12;
  const [low, high] = [Math.min(...values) - pad, Math.max(...values) + pad];
  const x = (d) => left + (days.indexOf(d) / (days.length - 1)) * (right - left);
  const y = (v) => bottom - ((v - low) / (high - low)) * (bottom - top);
  let out = ticks(low, high).map((v) => `<line x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}" stroke="${LINE}" stroke-width=".6"/>${text(left - 4, y(v) + 2.6, format(v), { anchor: 'end' })}`).join('');
  // the first trading day of a month carries its name; every other or third month when there are many, every fifth day when there is one
  const firsts = days.filter((d, i) => i > 0 && d.slice(0, 7) !== days[i - 1].slice(0, 7));
  const named = axis ?? (days.length > 30 ? firsts.filter((_, i) => i % Math.ceil(firsts.length / 6) === 0).map((d) => [d, MONTHS[parts(d)[1] - 1].slice(0, 3)]) : days.filter((_, i) => i % 5 === 0).map((d) => [d, shortDate(d)]));
  out += named.filter(([d]) => axis || x(d) < right - 8).map(([d, label]) => text(x(d), height - 5, label, { anchor: x(d) < left + 10 ? 'start' : 'middle' })).join('');
  if (reference) out += `<line x1="${left}" x2="${right}" y1="${y(reference.value)}" y2="${y(reference.value)}" stroke="${INK2}" stroke-width="1" stroke-dasharray="5 3"/>${text(left + 3, y(reference.value) - 3.5, reference.label)}`;
  for (const { name, color, points } of series) {
    const last = points.at(-1);
    out += `<path d="M${points.map((point) => `${x(point.d).toFixed(1)} ${y(point.v).toFixed(1)}`).join('L')}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;
    out += `<circle cx="${x(last.d)}" cy="${y(last.v)}" r="3.4" fill="${color}" stroke="#fff" stroke-width="1.4"/>`;
    out += text(right + 7, y(last.v) + (name ? -1 : 2.6), format(last.v), { weight: 700, fill: INK, size: 8.4 }) + (name ? text(right + 7, y(last.v) + 8.5, name) : '');
  }
  for (const { d, label, below = false, anchor = 'middle' } of marks) {
    const point = series[0].points.find((item) => item.d === d);
    out += `<circle cx="${x(d)}" cy="${y(point.v)}" r="2.8" fill="#fff" stroke="${INK}" stroke-width="1.2"/>${text(x(d), y(point.v) + (below ? 12 : -7), label, { anchor, fill: INK })}`;
  }
  return svg(height, out);
}

/** Changes left and right of zero, one bar a row: [{ label, value, logo, strong }]. */
export function gains(rows, { format = (v) => signed(v), rowHeight = 15 } = {}) {
  const most = Math.max(...rows.map((row) => Math.abs(row.value)));
  const [labels, room] = [rows.some((row) => row.logo) ? 52 : 74, 40];
  const lowest = Math.min(0, ...rows.map((row) => row.value));
  const highest = Math.max(0, ...rows.map((row) => row.value));
  const start = labels + (lowest < 0 ? room : 0);
  const scale = (WIDTH - start - (highest > 0 ? room : 4)) / (highest - lowest || most);
  const zero = start - lowest * scale;
  const height = rows.length * rowHeight + 4;
  let out = '';
  rows.forEach(({ label, value, logo, strong }, i) => {
    const middle = i * rowHeight + rowHeight / 2 + 2;
    const long = Math.max(Math.abs(value) * scale, 0.8);
    const r = Math.min(2.5, long);
    const thick = Math.min(rowHeight - 6, 10);
    if (logo) out += `<image href="${logo}" x="0" y="${middle - 5.5}" width="11" height="11"/>`;
    out += text(logo ? 16 : 0, middle + 2.8, label, { fill: INK, weight: strong ? 700 : 400 });
    out += value >= 0
      ? `<path d="M${zero} ${middle - thick / 2}h${long - r}a${r} ${r} 0 0 1 ${r} ${r}v${thick - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(long - r)}z" fill="${TEAL}"/>`
      : `<path d="M${zero} ${middle - thick / 2}h${-(long - r)}a${r} ${r} 0 0 0 ${-r} ${r}v${thick - 2 * r}a${r} ${r} 0 0 0 ${r} ${r}h${long - r}z" fill="${ORANGE}"/>`;
    out += value >= 0 ? text(zero + long + 4, middle + 2.8, format(value), { fill: INK }) : text(zero - long - 4, middle + 2.8, format(value), { anchor: 'end', fill: INK });
  });
  return svg(height, `${out}<line x1="${zero}" x2="${zero}" y1="0" y2="${height}" stroke="${GREY}" stroke-width=".8"/>`);
}

/** Columns with the value on top: [{ label, value, muted }]. The scale starts at zero. */
export function columns(items, { height = 118, format = (v) => num(v), color = TEAL, thick = 24 } = {}) {
  const [top, bottom] = [16, height - 16];
  const most = Math.max(...items.map((item) => item.value));
  const slot = WIDTH / items.length;
  const out = items.map(({ label, value, muted }, i) => {
    const middle = slot * (i + 0.5);
    const w = Math.min(thick, slot - 6);
    const tall = (value / most) * (bottom - top);
    return `<path d="M${middle - w / 2} ${bottom}v${-(tall - 3)}a3 3 0 0 1 3 -3h${w - 6}a3 3 0 0 1 3 3v${tall - 3}z" fill="${muted ? '#b9c3cb' : color}"/>${text(middle, bottom - tall - 4.5, format(value), { anchor: 'middle', fill: INK, weight: 700 })}${text(middle, height - 5, label, { anchor: 'middle' })}`;
  });
  return svg(height, `${out.join('')}<line x1="0" x2="${WIDTH}" y1="${bottom}" y2="${bottom}" stroke="${GREY}" stroke-width=".8"/>`);
}

/** How one number becomes another: [{ label, value, total }]; a total starts at zero, a step starts where the last one ended. */
export function bridge(steps, { height = 140, format = (v) => num(v, 1), from = 0 } = {}) {
  const [top, bottom] = [16, height - 27];
  let level = 0;
  const bars = steps.map((step) => {
    const start = step.total ? from : level;
    level = step.total ? step.value : level + step.value;
    return { ...step, low: Math.min(start, level), high: Math.max(start, level) };
  });
  const most = Math.max(...bars.map((bar) => bar.high));
  const y = (v) => bottom - ((v - from) / (most - from)) * (bottom - top);
  const slot = WIDTH / steps.length;
  const out = bars.map((bar, i) => {
    const middle = slot * (i + 0.5);
    const words = bar.label.split('|');
    return `<rect x="${middle - 13}" y="${y(bar.high)}" width="26" height="${Math.max(y(bar.low) - y(bar.high), 1)}" rx="2" fill="${bar.total ? '#4a5563' : bar.value >= 0 ? TEAL : ORANGE}"/>${text(middle, y(bar.high) - 4.5, bar.total ? format(bar.value) : `${bar.value > 0 ? '+' : '−'}${format(Math.abs(bar.value))}`, { anchor: 'middle', weight: 700, fill: INK })}${words.map((word, n) => text(middle, bottom + 11 + n * 9, word, { anchor: 'middle' })).join('')}`;
  });
  return svg(height, `${out.join('')}<line x1="0" x2="${WIDTH}" y1="${bottom}" y2="${bottom}" stroke="${GREY}" stroke-width=".8"/>`);
}

/** Where a price stands between the lowest and the highest of a period: [{ label, logo, low, high, now }]. */
export function ranges(rows) {
  const [left, right, rowHeight] = [58, WIDTH - 40, 31];
  const out = rows.map(({ label, logo, low, high, now }, i) => {
    const middle = i * rowHeight + 13;
    const x = left + 34 + ((now - low) / (high - low)) * (right - left - 34);
    return `<image href="${logo}" x="0" y="${middle - 6}" width="12" height="12"/>${text(17, middle + 3, label, { fill: INK, weight: 700 })}${text(left + 28, middle + 3, num(low), { anchor: 'end' })}<line x1="${left + 34}" x2="${right}" y1="${middle}" y2="${middle}" stroke="${LINE}" stroke-width="5" stroke-linecap="round"/><circle cx="${x}" cy="${middle}" r="4.5" fill="${TEAL}" stroke="#fff" stroke-width="1.4"/>${text(x, middle + 14, num(now), { anchor: 'middle', fill: INK, weight: 700 })}${text(right + 7, middle + 3, num(high))}`;
  });
  return svg(rows.length * rowHeight + 2, out.join(''));
}

/** One bar split into parts that add up to the whole: [{ label, value, color }], with its legend. */
export function share(items, { format = (v) => `${num(v)}%` } = {}) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  let x = 0;
  const bars = items.map(({ value, color }) => {
    const w = (value / total) * WIDTH;
    const out = `<rect x="${x + 0.8}" y="0" width="${w - 1.6}" height="20" rx="2" fill="${color}"/>${w > 34 ? text(x + w / 2, 13, format(value), { anchor: 'middle', fill: '#fff', weight: 700 }) : ''}`;
    x += w;
    return out;
  });
  return `${svg(21, bars.join(''))}<p class="legend">${items.map(({ label, value, color }) => `<span><i style="background:${color}"></i>${label}${(value / total) * WIDTH > 34 ? '' : ` ${format(value)}`}</span>`).join('')}</p>`;
}

// ───────────── the page ─────────────
const CSS = `
@page { size: 148mm 210mm; margin: 14mm 0 13mm;
  @top-left { padding-left: 12.2mm; content: 'BIONS Riset'; font: 700 7.6pt Verdana; color: #004b4c; }
  @top-right { padding-right: 12.2mm; content: 'SIMULASI'; font: 700 7pt Verdana; color: #18222e; }
  @bottom-left { padding-left: 12.2mm; content: 'Emiten, orang, dan angka di sini rekaan. Bukan saran investasi.'; font: 6.8pt Verdana; color: #5f6873; white-space: nowrap; }
  @bottom-right { padding-right: 12.2mm; content: counter(page) ' / ' counter(pages); font: 7pt Verdana; color: #5f6873; } }
@page :first { margin-top: 0; @top-left { content: none; } @top-right { content: none; } }
* { box-sizing: border-box; margin: 0; }
html { -webkit-print-color-adjust: exact; }
body { font: 9.3pt/1.56 Verdana, sans-serif; color: ${INK}; }
main, .fine { padding: 0 12.2mm; }
header { margin: 0 0 13pt; padding: 13pt 12.2mm 15pt; background: #004b4c; color: #fff; }
header .top { display: flex; justify-content: space-between; align-items: center; font-size: 7.8pt; }
header .top b { font-size: 9.5pt; }
header .sim { background: #d6ec6a; color: #18222e; font-weight: 700; padding: 2pt 6pt; border-radius: 3pt; }
header h1 { font-size: 17pt; line-height: 1.24; letter-spacing: -.02em; margin: 15pt 0 8pt; text-wrap: balance; }
header .lead { font-size: 9.3pt; line-height: 1.5; color: #dcebeb; }
header .meta { display: flex; justify-content: space-between; align-items: flex-end; gap: 10pt; margin-top: 11pt; font-size: 7.8pt; line-height: 1.5; color: #c7d7d8; }
header .logos { display: flex; gap: 5pt; } header .logos img { width: 25pt; height: 25pt; border-radius: 5pt; }
p { margin-bottom: 7pt; orphans: 2; widows: 2; } h2 { font-size: 11.4pt; line-height: 1.35; letter-spacing: -.01em; margin: 12pt 0 5pt; break-after: avoid; text-wrap: balance; }
h3 { font-size: 8.8pt; margin-bottom: 4pt; } ul { padding-left: 12pt; margin-bottom: 7.5pt; } li { margin-bottom: 4pt; } li::marker { color: ${TEAL}; }
blockquote { font-size: 11.6pt; line-height: 1.45; color: #004b4c; margin: 10pt 0; padding: 0 14pt; break-inside: avoid; }
figure, .box, .view, .tiles, table, .time, .versus, .end, .english { break-inside: avoid; margin: 0 0 10pt; }
figcaption { font-size: 8.4pt; font-weight: 700; margin-bottom: 5pt; line-height: 1.4; } svg { display: block; max-width: 100%; font-family: Verdana; }
.note { font-size: 7.4pt; line-height: 1.45; color: ${INK2}; margin: 4pt 0 0; } table + .note { margin: -6pt 0 11pt; }
.tiles { display: grid; gap: 5pt; } .n2 { grid-template-columns: 1fr 1fr; } .n3 { grid-template-columns: repeat(3, 1fr); } .n4 { grid-template-columns: 1fr 1fr; }
.tile { background: #f3f5f7; border-radius: 5pt; padding: 7pt 8pt; } .tile span { display: block; font-size: 7.4pt; line-height: 1.35; color: ${INK2}; } .tile b { display: block; font-size: 13.5pt; letter-spacing: -.02em; line-height: 1.4; } .tile i { font-style: normal; font-size: 7.4pt; line-height: 1.35; display: block; color: ${INK2}; } .tile .up { color: #1e7b4a; } .tile .down { color: #b42318; }
.box { border-radius: 6pt; padding: 9pt 11pt 3pt; } .box p, .box li { font-size: 8.8pt; line-height: 1.5; } .sky { background: #e3f1f2; } .butter { background: #faf4d3; } .peach { background: #fbeee3; } .plain { background: #f3f5f7; }
.view { display: grid; grid-template-columns: 70pt 1fr; gap: 11pt; border-top: 1.5pt solid #004b4c; border-bottom: .6pt solid ${LINE}; padding: 8pt 0; align-items: center; } .view p { margin: 0; font-size: 8.8pt; line-height: 1.5; }
.scale span { display: block; font-size: 8pt; line-height: 1.3; padding: 2.5pt 7pt; color: #7a838d; border-radius: 3pt; } .scale .on { background: #004b4c; color: #fff; font-weight: 700; }
table { width: 100%; border-collapse: collapse; font-size: 8.2pt; line-height: 1.4; } th { text-align: right; font-size: 7.4pt; color: ${INK2}; border-bottom: 1pt solid ${INK}; padding: 0 0 4pt 6pt; vertical-align: bottom; } td { text-align: right; padding: 4.5pt 0 4.5pt 6pt; border-bottom: .6pt solid ${LINE}; font-variant-numeric: tabular-nums; } th:first-child, td:first-child { text-align: left; padding-left: 0; } table.words td, table.words th { text-align: left; vertical-align: top; } table.words th:first-child { white-space: nowrap; }
.time { list-style: none; padding: 0; } .time li { display: grid; grid-template-columns: 76pt 1fr; gap: 14pt; font-size: 8.6pt; line-height: 1.45; margin: 0; padding-bottom: 7pt; position: relative; } .time li::before { content: ''; position: absolute; left: 80pt; top: 3.5pt; width: 6pt; height: 6pt; border-radius: 50%; background: ${TEAL}; } .time li:not(:last-child)::after { content: ''; position: absolute; left: 82.6pt; top: 11pt; bottom: -2pt; width: .8pt; background: #b9c3cb; } .time b { text-align: right; } .time span { padding-left: 2pt; }
.versus { display: grid; grid-template-columns: 1fr 1fr; gap: 6pt; } .versus > div { background: #f3f5f7; border-radius: 6pt; padding: 9pt 10pt; } .versus h3 { display: flex; align-items: center; gap: 5pt; font-size: 9.2pt; } .versus img { width: 17pt; height: 17pt; border-radius: 4pt; } .versus p { font-size: 8.2pt; line-height: 1.45; margin-bottom: 5pt; } dl { display: grid; grid-template-columns: 1fr auto; font-size: 7.8pt; line-height: 1.4; } dt { color: ${INK2}; padding: 3pt 0; } dd { font-weight: 700; margin: 0; text-align: right; padding: 3pt 0; }
.legend { font-size: 7.6pt; margin: 5pt 0 0; color: ${INK2}; } .legend span { margin-right: 11pt; white-space: nowrap; } .legend i { display: inline-block; width: 7pt; height: 7pt; border-radius: 2pt; margin-right: 4pt; }
.english { border-left: 2pt solid ${PURPLE}; padding-left: 10pt; } .english p { font-size: 8.4pt; line-height: 1.5; margin: 0; }
.end p, .fine { font-size: 7.6pt; line-height: 1.5; color: ${INK2}; margin: 0 0 6pt; } .end { border-top: .6pt solid ${LINE}; padding-top: 6pt; margin-top: 11pt; } .end h3 { font-size: 7.8pt; margin-bottom: 2pt; } .view + .end { border: 0; padding: 0; }
`;

/** What stands above a note and at its end; the rest is `body`. */
export function page({ title, lead, typeLabel, publishedAt, versionNo, authors, logos, body, period }) {
  const names = authors.map(({ displayName, organization }) => (organization && !displayName.includes('BIONS') ? `${displayName}, ${organization}` : displayName)).join('<br>');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${title}</title><style>${CSS}</style></head><body>
<header><div class="top"><b>BIONS Riset</b><span class="sim">SIMULASI</span></div><h1>${title.replace(/(\d) (?=[A-Z])/g, '$1&nbsp;')}</h1><p class="lead">${lead}</p>
<div class="meta"><div>${typeLabel}${period ? ` · ${period}` : ''}<br>${publishedAt ? publishedLine(publishedAt) : 'Draf, belum terbit'}${versionNo > 1 ? ` · versi ${versionNo}` : ''}<br>${names}</div><div class="logos">${logos.map((src) => `<img src="${src}" alt="">`).join('')}</div></div></header>
<main>${body.join('\n')}</main>
<p class="fine"><b>Kepentingan penulis.</b> ${authors.map(({ displayName, conflictDisclosure }) => `${displayName}: ${conflictDisclosure}`).join(' ')}</p>
</body></html>`;
}
