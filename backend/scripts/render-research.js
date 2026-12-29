/**
 * `npm run research:render` (DEV, only after a note in research-notes/ changed) — prints the research notes to PDF with the Chrome or
 * Edge of this computer (CHROME_PATH when it is somewhere else). It only reads the database.
 *
 *   research-notes/real.js -> research-notes/files/*.pdf and notes.json, which `npm run seed:research` puts in a database
 *   research-notes/demo.js -> frontend/src/mocks/data/researchFiles/*.pdf and researchFiles.js, for the web demo
 *
 * Look at every page afterwards: nothing here can tell that a sentence no longer fits its chart.
 * Add keys to print only those: `npm run research:render -- lgmr 104-v1`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { barsByInstrument } from '../../frontend/src/mocks/data/bars.js';
import { instruments } from '../../frontend/src/mocks/data/instruments.js';
import { RESEARCH_DOCUMENTS } from '../../frontend/src/mocks/data/researchDocuments.js';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/oracle.js';
import { createSilentLogger } from '../src/shared/logger.js';
import { DEMO_NOTES } from './research-notes/demo.js';
import { page } from './research-notes/layout.js';
import { NOTES } from './research-notes/real.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REAL = path.join(here, 'research-notes', 'files');
const DEMO = path.join(here, '..', '..', 'frontend', 'src', 'mocks', 'data');
const LOGOS = path.join(here, '..', '..', 'frontend', 'public', 'assets', 'logos');
const TYPES = { TRADING_IDEA: 'Ide trading', MARKET_BRIEF: 'Ringkasan pasar', COMPANY: 'Perusahaan', SECTOR: 'Sektor', DISCLOSURE: 'Pengungkapan', EDUCATION: 'Edukasi' };
const BROWSERS = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

const logo = (symbol) => `data:image/svg+xml;base64,${readFileSync(path.join(LOGOS, `${symbol.toLowerCase()}.svg`)).toString('base64')}`;
const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** What a note may ask about prices. `used` collects the closes it was written with. @param {Record<string, { d: string, close: number, turnover: number }[]>} bars */
function market(bars) {
  const used = new Map();
  const between = (symbol, from, to) => bars[symbol].filter(({ d }) => d >= from && d <= to);
  const c = (symbol, date) => {
    const bar = bars[symbol].find(({ d }) => d === date);
    if (!bar) throw new Error(`${symbol} has no close on ${date}.`);
    used.set(`${symbol} ${date}`, { symbol, date, close: bar.close });
    return bar.close;
  };
  const points = (symbol, from, to) => {
    const found = between(symbol, from, to).map(({ d, close }) => ({ d, v: close }));
    c(symbol, found[0].d);
    c(symbol, to);
    return found;
  };
  /** The average value traded a day in one month. */
  const turnover = (symbol, month, until = `${month}-31`) => average(between(symbol, `${month}-01`, until).map((bar) => bar.turnover));
  /** The average daily move, up or down, in percent. */
  const vol = (symbol, from, to) => average(between(symbol, from, to).map((bar, i, all) => (i === 0 ? null : Math.abs(bar.close / all[i - 1].close - 1) * 100)).filter((value) => value !== null));
  return { c, points, turnover, vol, logo, used };
}

async function databaseBars() {
  const config = loadConfig(process.env);
  const db = await createDatabase(config.db, createSilentLogger());
  try {
    const result = await db.withConnection((connection) =>
      connection.execute(
        `SELECT i.symbol, TO_CHAR(s.session_date, 'YYYY-MM-DD') AS d, b.close_price, b.turnover
           FROM bns_market_daily_bar b JOIN bns_trading_session s ON s.session_id = b.session_id JOIN bns_instrument i ON i.instrument_id = b.instrument_id
          WHERE b.dataset_id = :datasetId AND b.close_price IS NOT NULL ORDER BY s.session_date`,
        { datasetId: config.market.datasetId },
      ),
    );
    return Object.groupBy(result.rows.map((row) => ({ symbol: row.SYMBOL, d: row.D, close: Number(row.CLOSE_PRICE), turnover: Number(row.TURNOVER) })), ({ symbol }) => symbol);
  } finally {
    await db.close(0);
  }
}

const demoBars = () => Object.fromEntries(instruments.map(({ instrumentId, symbol }) => [symbol, barsByInstrument[instrumentId].map((bar) => ({ d: bar.sessionDate, close: Number(bar.close), turnover: Number(bar.turnover) }))]));

/** Prints one note. The date inside the file is the publication date, so the same note gives the same file. */
function print(browser, work, html, target, publishedAt) {
  const source = path.join(work, 'note.html');
  writeFileSync(source, html);
  execFileSync(browser, ['--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${path.join(work, 'profile')}`, '--no-pdf-header-footer', `--print-to-pdf=${target}`, pathToFileURL(source).href], { stdio: 'ignore', timeout: 60_000 });
  const stamp = (publishedAt ?? '2026-03-02T00:00:00Z').replace(/[-:TZ]/g, '').slice(0, 14);
  const pdf = Buffer.from(readFileSync(target, 'latin1').replace(/(\/(?:CreationDate|ModDate) \(D:)\d{14}/g, `$1${stamp}`), 'latin1');
  writeFileSync(target, pdf);
  return { sizeBytes: pdf.length, sha256: createHash('sha256').update(pdf).digest('hex') };
}

async function main() {
  const browser = BROWSERS.find((file) => file && existsSync(file));
  if (!browser) throw new Error('No Chrome or Edge found; set CHROME_PATH.');
  const only = process.argv.slice(2);
  const wanted = (key) => only.length === 0 || only.includes(key);
  const work = mkdtempSync(path.join(tmpdir(), 'bions-research-'));
  try {
    const manifest = path.join(REAL, 'notes.json');
    const before = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : [];
    const bars = NOTES.some(({ key }) => wanted(key)) ? await databaseBars() : null;
    const notes = NOTES.map((note) => {
      if (!wanted(note.key)) return before.find(({ key }) => key === note.key);
      const stocks = market(bars);
      const versions = note.versions.map(({ note: write, ...version }) => {
        const { lead, body } = write(stocks);
        const file = `${note.key}-v${version.versionNo}.pdf`;
        const html = page({ title: note.title.replace(' (SIM)', ''), lead, body, typeLabel: TYPES[note.documentType], publishedAt: version.publishedAt, versionNo: version.versionNo, period: version.reportingPeriod, authors: version.authors, logos: note.symbols.map(logo) });
        console.log(file);
        return { ...version, file, ...print(browser, work, html, path.join(REAL, file), version.publishedAt) };
      });
      const prices = [...stocks.used.values()].sort((a, b) => `${a.symbol}${a.date}`.localeCompare(`${b.symbol}${b.date}`));
      return { key: note.key, template: note.template ?? false, title: note.title, documentType: note.documentType, symbols: note.symbols, versions, prices };
    });
    writeFileSync(manifest, `${JSON.stringify(notes, null, 2)}\n`);

    const { RESEARCH_FILES } = await import(pathToFileURL(path.join(DEMO, 'researchFiles.js')).href);
    const files = {};
    const demo = demoBars();
    for (const document of RESEARCH_DOCUMENTS) {
      for (const version of document.versions) {
        const key = `${document.documentId}-v${version.versionNo}`;
        if (!wanted(key)) { files[key] = RESEARCH_FILES[key]; continue; }
        const { lead, body } = DEMO_NOTES[key](market(demo));
        const html = page({ title: document.title, lead, body, typeLabel: TYPES[document.documentType], publishedAt: version.publishedAt, versionNo: version.versionNo, period: version.reportingPeriod, authors: version.authors, logos: document.symbols.map(logo) });
        console.log(`demo ${key}`);
        files[key] = print(browser, work, html, path.join(DEMO, 'researchFiles', `${key}.pdf`), version.publishedAt);
      }
    }
    const lines = Object.entries(files).map(([key, { sizeBytes, sha256 }]) => `  '${key}': { sizeBytes: ${sizeBytes}, sha256: '${sha256}' },`);
    writeFileSync(path.join(DEMO, 'researchFiles.js'), `/** Written by \`npm run research:render\` in backend/: the size and the hash of every PDF in researchFiles/, by "documentId-vN". */\nexport const RESEARCH_FILES = Object.freeze({\n${lines.join('\n')}\n});\n`);
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

main().catch((error) => {
  console.error(`research:render failed: ${error.message}`);
  process.exitCode = 1;
});
