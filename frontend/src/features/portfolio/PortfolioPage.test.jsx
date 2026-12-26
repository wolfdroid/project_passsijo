// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AllocationDonut } from './AllocationDonut.jsx';
import { PortfolioPage } from './PortfolioPage.jsx';
import { PortfolioMetric } from './PortfolioMetric.jsx';
import { canDrawSlices, formatHolding, formatShare } from './portfolioFormat.js';
import { SAMPLE_EQUITY, SAMPLE_HOLDING, SAMPLE_VIEW, section } from '../../test/portfolioFixtures.js';

/** Batch 12a/12b: the Portofolio as presentation. The sample view comes from the test fixture (src/test/portfolioFixtures.js); the application never imports it. */
afterEach(() => vi.restoreAllMocks());

const ready = (over = {}) => ({ ...SAMPLE_VIEW, ...over });
const show = (over) => render(<PortfolioPage view={ready(over)} />);
const card = (name) => screen.getByRole('region', { name });
const equityWith = (over) => section({ ...SAMPLE_EQUITY, ...over });
const holdingsOf = (rows, extra = {}) => section({ rows, ...extra });

describe('the Portofolio follows the FigCraft frame (prototype "Portofolio")', () => {
  it('has one h1 "Portofolio", the sentence, the account box (information only), and the six sections in the order of the prototype', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Portofolio' })).toBeInTheDocument();
    expect(screen.getByText('Kas, saham, dan laba/rugi di run aktif.')).toBeInTheDocument();
    const box = screen.getByRole('group', { name: 'Akun yang ditampilkan' });
    expect(within(box).getByText('Akun simulasi utama')).toBeInTheDocument();
    expect(within(box).queryByRole('button')).not.toBeInTheDocument(); // no account selector (deferred)
  });

  it('heading hierarchy: h1, then one h2 per card in order; h3 only for the three groups inside "Total ekuitas"', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Total ekuitas', 'Komposisi aset', 'Posisi saham', 'Run simulasi', 'Mutasi kas']);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Kas', 'Saham', 'Laba/rugi']);
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0);
    for (const name of ['Total ekuitas', 'Komposisi aset', 'Posisi saham', 'Run simulasi', 'Mutasi kas']) expect(card(name)).toBeInTheDocument();
  });

  it('shows the figures it is given, exactly, with the real minus sign and an explicit plus', () => {
    show();
    expect(card('Total ekuitas')).toHaveTextContent('Rp10.492.500,00');
    expect(card('Total ekuitas')).toHaveTextContent('Kas + nilai saham + piutang jual − utang beli yang belum settle');
    expect(card('Mutasi kas')).toHaveTextContent('−Rp5.007.500,00');
    expect(card('Mutasi kas')).toHaveTextContent('+Rp10.000.000,00');
    expect(card('Run simulasi')).toHaveTextContent('Run 1, ditutup 30 Nov 2026');
  });
});

describe('the run card keeps a long label and a large amount inside the card (found at 320 px in the browser: the amount touched the card edge)', () => {
  it('each row wraps instead of squeezing the amount: the row is flex-wrap and the amount sits at the end', () => {
    show();
    for (const label of ['Run aktif', 'Modal bersih run', 'Run sebelumnya']) {
      const row = within(card('Run simulasi')).getByText(label).closest('div');
      expect(row).toHaveClass('flex-wrap');
      expect(row.querySelector('dd')).toHaveClass('ml-auto');
    }
  });
});

describe('gain and loss never rest on colour alone', () => {
  it('a gain has an arrow, a "+" and the hidden word "naik"; a loss has the "−" and "turun"', () => {
    render(<dl><PortfolioMetric label="Naik" value="492500.00" tone="auto" /><PortfolioMetric label="Turun" value="-125000.00" tone="auto" /><PortfolioMetric label="Tetap" value="0.00" tone="auto" /></dl>);
    expect(screen.getByText('Naik').nextSibling).toHaveTextContent('naik +Rp492.500,00');
    expect(screen.getByText('Turun').nextSibling).toHaveTextContent('turun −Rp125.000,00');
    expect(screen.getByText('Tetap').nextSibling).toHaveTextContent('tetap');
  });

  it('the holdings table says the same for the profit or loss column', () => {
    show({ holdings: holdingsOf([{ ...SAMPLE_HOLDING, unrealizedProfitLoss: '-35000.00' }]) });
    expect(card('Posisi saham')).toHaveTextContent('turun −35.000,00');
  });
});

describe('what is not given is not made up: null is not zero', () => {
  it('a missing figure says "Belum tersedia" and a real 0.00 is shown as Rp0,00', () => {
    show({ equity: equityWith({ cash: { settled: null, buyingPower: null, withdrawable: '0.00' }, stocks: { marketValue: null, payableUnsettled: '0.00', receivableUnsettled: null } }) });
    const total = card('Total ekuitas');
    expect(within(total).getAllByText('Belum tersedia').length).toBeGreaterThanOrEqual(5); // 4 missing amounts + the return
    expect(within(total).getByText('Bisa ditarik').nextSibling).toHaveTextContent('Rp0,00');
    expect(within(total).getByText('Utang beli belum settle').nextSibling).toHaveTextContent('Rp0,00');
    expect(within(total).getByText('Kas settle').nextSibling).toHaveTextContent('Belum tersedia');
    expect(within(total).getByText('Kas settle').nextSibling).not.toHaveTextContent('Rp0');
  });

  it('an unavailable total equity says so; the formula line and the notes appear only when given', () => {
    show({ equity: equityWith({ totalEquity: null, formulaNote: null }), holdings: holdingsOf([SAMPLE_HOLDING], { priceNote: null, note: null }) });
    expect(card('Total ekuitas')).not.toHaveTextContent('Rp10.492.500,00');
    expect(card('Total ekuitas')).not.toHaveTextContent('piutang jual');
    expect(card('Posisi saham')).not.toHaveTextContent('Harga penutupan');
    expect(card('Posisi saham')).not.toHaveTextContent('T+2');
  });

  it('the percentage return is "Belum tersedia" unless one is given (nothing is computed)', () => {
    show();
    expect(within(card('Total ekuitas')).getByText('Imbal hasil (%)').nextSibling).toHaveTextContent('Belum tersedia');
  });

  it('a very long amount and a long instrument name stay inside their cards (the card may not widen)', () => {
    show({ equity: equityWith({ totalEquity: '123456789012345.00' }), holdings: holdingsOf([{ ...SAMPLE_HOLDING, name: 'Saham sintetis dengan nama yang sangat panjang sekali untuk menguji tata letak '.repeat(3), marketValue: '123456789012345.00' }]) });
    expect(card('Total ekuitas')).toHaveTextContent('Rp123.456.789.012.345,00');
    expect(card('Posisi saham')).toHaveTextContent('123.456.789.012.345,00');
  });
});

describe('the holdings are a real table that scrolls inside its card', () => {
  it('caption, column headers with scope, the instrument as the row header, a named focusable scroll region', () => {
    show();
    const table = within(card('Posisi saham')).getByRole('table', { name: /Saham yang dimiliki pada run aktif/ });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Saham', 'Dimiliki', 'Bisa dijual', 'Harga rata-rata', 'Harga terakhir', 'Nilai pasar', 'Laba/rugi', 'Aksi']);
    for (const header of within(table).getAllByRole('columnheader')) expect(header).toHaveAttribute('scope', 'col');
    expect(within(table).getByRole('rowheader')).toHaveTextContent('BNSA');
    const region = within(card('Posisi saham')).getByRole('region', { name: 'Tabel posisi saham, dapat digeser ke samping' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('overflow-x-auto');
  });

  it('quantities are lots when whole lots, else shares; an unknown lot size is shares; prices carry no "Rp"', () => {
    show({ holdings: holdingsOf([
      { ...SAMPLE_HOLDING, id: 1 },
      { ...SAMPLE_HOLDING, id: 2, symbol: 'BMDK', ownedShares: 150, sellableShares: 0, lotSize: 100 },
      { ...SAMPLE_HOLDING, id: 3, symbol: 'TLNK', ownedShares: 300, sellableShares: null, lotSize: null },
    ]) });
    const rows = within(card('Posisi saham')).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('10 lot');
    expect(rows[1]).toHaveTextContent('150 lembar');
    expect(rows[1]).toHaveTextContent('0 lembar');
    expect(rows[2]).toHaveTextContent('300 lembar');
    expect(rows[2]).toHaveTextContent('Belum tersedia'); // sellable not given: not zero
    expect(rows[0].textContent).not.toMatch(/Rp5\.5/);
  });

  it('no holdings is the shared empty state, never an empty table', () => {
    show({ holdings: holdingsOf([]) });
    expect(within(card('Posisi saham')).getByText('Belum ada saham di portofolio.')).toBeInTheDocument();
    expect(within(card('Posisi saham')).queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('the allocation ring draws only a whole it can trust', () => {
  it('draws the two shares, with the legend as its text alternative (the picture has a name that says the same)', () => {
    show();
    const alloc = card('Komposisi aset');
    expect(within(alloc).getByRole('img', { name: 'Komposisi aset: Kas 47,6%, Saham 52,4%' })).toBeInTheDocument();
    expect(within(alloc).getByRole('list', { name: 'Rincian komposisi aset' })).toHaveTextContent('Kas 47,6%Rp4.992.500,00');
    expect(alloc.querySelectorAll('svg circle')).toHaveLength(2);
    expect(alloc).toHaveTextContent('2 jenis aset');
  });

  it.each([
    ['shares that do not make 100', [{ id: 'a', label: 'Kas', share: 40, amount: '1.00' }, { id: 'b', label: 'Saham', share: 40, amount: '1.00' }]],
    ['a share above 100', [{ id: 'a', label: 'Kas', share: 120, amount: '1.00' }]],
    ['a share that is not a number', [{ id: 'a', label: 'Kas', share: null, amount: '1.00' }, { id: 'b', label: 'Saham', share: 52.4, amount: '1.00' }]],
    ['a negative share', [{ id: 'a', label: 'Kas', share: -5, amount: '1.00' }, { id: 'b', label: 'Saham', share: 105, amount: '1.00' }]],
  ])('%s: no ring is drawn and it says so, while the legend still shows what it was given', (_name, slices) => {
    show({ allocation: section({ slices }) });
    const alloc = card('Komposisi aset');
    expect(alloc.querySelectorAll('svg circle')).toHaveLength(0);
    expect(within(alloc).getByText('Grafik komposisi belum tersedia.')).toBeInTheDocument();
    expect(within(alloc).getByRole('list', { name: 'Rincian komposisi aset' })).toBeInTheDocument();
  });

  it('no allocation at all says it is not available (no ring, no legend)', () => {
    show({ allocation: { status: 'unavailable', data: null } });
    expect(card('Komposisi aset')).toHaveTextContent('Komposisi aset belum tersedia.');
    expect(card('Komposisi aset').querySelector('svg')).toBeNull();
  });

  it('the helpers: shares are checked, formatted with a decimal comma, and quantities are never rounded lots', () => {
    expect(canDrawSlices([{ share: 47.6 }, { share: 52.4 }])).toBe(true);
    expect(canDrawSlices([])).toBe(false);
    expect(canDrawSlices([{ share: 50 }, { share: 50 }, { share: 0 }, { share: 0 }, { share: 0 }])).toBe(false);
    expect(formatShare(47.6)).toBe('47,6%');
    expect(formatShare(NaN)).toBeNull();
    expect(formatShare('5')).toBeNull();
    expect(formatHolding(1000, 100)).toBe('10 lot');
    expect(formatHolding(150, 100)).toBe('150 lembar');
    expect(formatHolding(-1, 100)).toBeNull();
    expect(formatHolding(100, 0)).toBe('100 lembar');
    const { container } = render(<AllocationDonut slices={[{ id: 'x', share: 100 }]} centerLabel="1 jenis aset" />);
    expect(container.querySelectorAll('circle')).toHaveLength(1);
  });
});

describe('the actions of later batches are drawn, disabled, explained, and do nothing', () => {
  it('"Mulai run baru" and "Lihat semua mutasi" are disabled and described; the only links are "Tambah dana virtual" and "Tarik dana" (funding), the instrument of a holding (its Stock Detail) and its "Jual"', async () => {
    const user = userEvent.setup();
    show();
    for (const [name, reason] of [['Mulai run baru', 'Memulai run baru belum tersedia.'], ['Lihat semua mutasi', 'Daftar lengkap mutasi kas belum tersedia.']]) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(reason);
      await user.click(button);
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const links = screen.queryAllByRole('link');
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([['Tambah dana virtual', '/app/funding'], ['Tarik dana', '/app/funding?direction=WITHDRAW'], ['BNSA, lihat detail saham', '/app/market/1'], ['Jual BNSA', '/app/market/1?side=sell']]);
  });
});

describe('the states other than ready', () => {
  it.each([['noAccount', 'Belum ada akun simulasi.'], ['noRun', 'Belum ada run simulasi aktif.']])('%s: the hero and a sentence that says which; no card, no figure', (reason, title) => {
    render(<PortfolioPage view={{ status: 'empty', reason }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Portofolio' })).toBeInTheDocument();
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Rp\d|BNSA|BMDK|TLNK|PNGN|Total ekuitas|Posisi saham/);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Akun yang ditampilkan' })).not.toBeInTheDocument();
  });

  it('loading: a stable hero and a status; no figure', () => {
    render(<PortfolioPage view={{ status: 'loading' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Memuat portofolio…');
    expect(document.body.textContent).not.toMatch(/Rp\d/);
  });

  it('error (the accounts): a safe sentence and ONE retry that asks again', async () => {
    const retry = vi.fn();
    render(<PortfolioPage view={{ status: 'error', retry }} />);
    expect(screen.getByText('Portofolio tidak dapat dimuat')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('empty ledger: the card says there are no movements; it does not invent an entry', () => {
    show({ ledger: section({ runLabel: 'Run 2', entries: [] }) });
    expect(card('Mutasi kas')).toHaveTextContent('Belum ada mutasi kas.');
    expect(within(card('Mutasi kas')).queryByRole('list')).not.toBeInTheDocument();
  });

  it('a ledger entry without a time or an amount says so (never a made-up time or a zero)', () => {
    show({ ledger: section({ runLabel: null, entries: [{ id: 1, title: 'Mutasi', occurredAt: null, detail: null, amount: null }] }) });
    expect(card('Mutasi kas')).toHaveTextContent('Waktu belum tersedia');
    expect(card('Mutasi kas')).toHaveTextContent('Belum tersedia');
    expect(card('Mutasi kas')).not.toHaveTextContent('Rp0');
  });
});

describe('quiet by construction', () => {
  it('fetches nothing, stores nothing, shows no token, has no form or input, and every picture is decorative', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.querySelector('form, input, textarea, select')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    for (const img of container.querySelectorAll('img')) expect(img).toHaveAttribute('alt', '');
    expect(document.body.textContent).not.toMatch(/Bearer|token|cookie/i);
  });

  it('keyboard: Tab reaches the two funding links, the scroll region and the holding\'s two links, in that order; disabled controls are skipped', async () => {
    const user = userEvent.setup();
    show();
    const stops = [];
    for (let i = 0; i < 12; i += 1) {
      await user.tab();
      if (document.activeElement === document.body) break;
      stops.push(document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent.trim());
    }
    expect(stops).toEqual(['Tambah dana virtual', 'Tarik dana', 'Tabel posisi saham, dapat digeser ke samping', 'BNSA, lihat detail saham', 'Jual BNSA']);
  });
});

describe('each holding links to its Stock Detail by the contract\'s instrument id (12c)', () => {
  it('the instrument is a real link named for the instrument, to /app/market/{instrumentId}; the row is not clickable and the table keeps its semantics', () => {
    show();
    const table = within(card('Posisi saham')).getByRole('table');
    const link = within(table).getByRole('link', { name: 'BNSA, lihat detail saham' });
    expect(link).toHaveAttribute('href', '/app/market/1');
    expect(link.closest('th')).toHaveAttribute('scope', 'row');
    expect(link).toHaveClass('min-h-11');
    for (const row of table.querySelectorAll('tbody tr')) {
      expect(row.getAttribute('onclick')).toBeNull();
      expect(row.querySelector('a')).not.toBeNull();
    }
  });

  it('the link is made from the id, never from the symbol or the name (a different symbol keeps the same id)', () => {
    show({ holdings: holdingsOf([{ ...SAMPLE_HOLDING, symbol: 'ZZZ-9', name: 'Lain', instrumentId: 42 }]) });
    expect(screen.getByRole('link', { name: 'ZZZ-9, lihat detail saham' })).toHaveAttribute('href', '/app/market/42');
  });

  it.each([[0], [-3], [1.5], ['7'], [null], [undefined], [Number.MAX_SAFE_INTEGER + 2]])('an instrument id of %j makes NO link (the symbol is plain text)', (instrumentId) => {
    show({ holdings: holdingsOf([{ ...SAMPLE_HOLDING, instrumentId }]) });
    expect(within(card('Posisi saham')).queryByRole('link')).not.toBeInTheDocument();
    expect(within(card('Posisi saham')).getByRole('rowheader')).toHaveTextContent('BNSA');
  });

  it('keyboard: the link is reached by Tab and activated by Enter, and it does nothing but follow its address', async () => {
    const user = userEvent.setup();
    show();
    const link = screen.getByRole('link', { name: 'BNSA, lihat detail saham' });
    link.focus();
    expect(link).toHaveFocus();
    const click = vi.fn((event) => event.preventDefault());
    link.addEventListener('click', click);
    await user.keyboard('{Enter}');
    expect(click).toHaveBeenCalledTimes(1);
  });
});

describe('"Jual" of a holding', () => {
  const sale = (changes) => { show({ holdings: holdingsOf([{ ...SAMPLE_HOLDING, ...changes }]) }); };

  it('opens the order ticket of that instrument for selling, also when the sellable quantity is not known', () => {
    sale({ sellableShares: null });
    expect(screen.getByRole('link', { name: 'Jual BNSA' })).toHaveAttribute('href', '/app/market/1?side=sell');
  });

  it('is disabled with its reason when nothing can be sold now', () => {
    sale({ sellableShares: 0 });
    expect(screen.queryByRole('link', { name: 'Jual BNSA' })).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Jual BNSA' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Saat ini tidak ada BNSA yang bisa dijual.');
  });
});

describe('a position of zero shares and reads that disagree (12c)', () => {
  const zero = { ...SAMPLE_HOLDING, id: 2, instrumentId: 2, symbol: 'BMDK', name: 'PT Bank Mandala Kencana Tbk (SIM)', ownedShares: 0, sellableShares: 0, zero: true, averagePrice: null, lastPrice: null, priceAsOf: null, marketValue: null, unrealizedProfitLoss: null };

  it('a zero position is shown as given: "0 lembar", its own note, valuation "Belum tersedia" (never Rp0), and a disabled "Jual"; it does not look like a positive holding', () => {
    show({ holdings: holdingsOf([SAMPLE_HOLDING, zero], { hasZero: true }) });
    const rows = within(card('Posisi saham')).getAllByRole('row').slice(1);
    expect(rows[1]).toHaveTextContent('BMDK');
    expect(rows[1]).toHaveTextContent('Jumlah dimiliki 0');
    expect(rows[1]).toHaveTextContent('0 lot'); // 0 shares is a whole number (zero) of lots
    expect(rows[1]).toHaveTextContent('Belum tersedia');
    expect(rows[1].textContent).not.toMatch(/Rp|\+|naik|turun/);
    expect(within(rows[1]).getByRole('button', { name: 'Jual BMDK' })).toBeDisabled();
    expect(rows[0]).not.toHaveTextContent('Jumlah dimiliki 0');
    expect(card('Posisi saham')).toHaveTextContent('Posisi dengan jumlah 0 ditampilkan apa adanya.');
  });

  it('no zero position, no sentence about it', () => {
    show();
    expect(card('Posisi saham')).not.toHaveTextContent('jumlah 0');
  });

  it('reads that disagree: the card says so once and offers ONE reload that asks the data layer to read again; a card without a reload offers none', async () => {
    const reload = vi.fn();
    const user = userEvent.setup();
    const { unmount } = show({ holdings: { status: 'ready', data: { rows: [SAMPLE_HOLDING], readsDiffer: true }, reload } });
    expect(within(card('Posisi saham')).getAllByRole('note')).toHaveLength(1);
    expect(card('Posisi saham')).toHaveTextContent('dibaca pada waktu berbeda dan belum sama');
    await user.click(within(card('Posisi saham')).getByRole('button', { name: 'Muat ulang' }));
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
    show({ holdings: { status: 'ready', data: { rows: [SAMPLE_HOLDING], readsDiffer: true } } });
    expect(within(card('Posisi saham')).queryByRole('button', { name: 'Muat ulang' })).not.toBeInTheDocument();
  });

  it('the equity card does the same for the cash and equity reads; with agreeing reads there is no note and no button', async () => {
    const reload = vi.fn();
    const user = userEvent.setup();
    const { unmount } = show({ equity: { status: 'ready', data: { ...SAMPLE_EQUITY, readsDiffer: true }, reload } });
    expect(card('Total ekuitas')).toHaveTextContent('Angka kas dan ekuitas dibaca pada waktu berbeda dan belum sama.');
    await user.click(within(card('Total ekuitas')).getByRole('button', { name: 'Muat ulang' }));
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
    show();
    expect(card('Total ekuitas')).not.toHaveTextContent('waktu berbeda');
    expect(within(card('Total ekuitas')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('the time a price was observed is shown under it (as the service gave it), with "Harga lama" only for an old one', () => {
    show();
    expect(card('Posisi saham')).toHaveTextContent('per 10 Des 2026');
    expect(card('Posisi saham')).not.toHaveTextContent('Harga lama');
    show({ holdings: holdingsOf([{ ...SAMPLE_HOLDING, priceStale: true, priceAsOf: '2026-12-08T03:00:00Z' }]) });
    expect(screen.getAllByRole('region', { name: 'Posisi saham' }).at(-1)).toHaveTextContent('per 8 Des 2026');
    expect(screen.getAllByRole('region', { name: 'Posisi saham' }).at(-1)).toHaveTextContent('Harga lama');
  });
});
