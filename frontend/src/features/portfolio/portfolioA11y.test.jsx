// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PortfolioPage } from './PortfolioPage.jsx';
import { SAMPLE_HOLDING, SAMPLE_VIEW, section } from '../../test/portfolioFixtures.js';

/**
 * Batch 12d: the accessibility of the Portofolio as the DOM can show it (jsdom). It does NOT replace a real screen reader (REAL SCREEN READER: NOT TESTED) and says nothing about full WCAG.
 */
const show = (view = SAMPLE_VIEW) => render(<PortfolioPage view={view} />);

describe('structure', () => {
  it('one h1; one h2 per card in order; h3 only for the three groups of "Total ekuitas"; no skipped level', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Total ekuitas', 'Komposisi aset', 'Posisi saham', 'Run simulasi', 'Mutasi kas']);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Kas', 'Saham', 'Laba/rugi']);
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0);
  });

  it('landmarks are the page\'s cards and the scroll region only: the three groups inside "Total ekuitas" are named groups, not more regions (no landmark noise)', () => {
    show();
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label') ?? r.getAttribute('aria-labelledby')).sort()).toEqual(
      ['Tabel posisi saham, dapat digeser ke samping', 'run-title', 'portofolio-title', 'posisi-title', 'ekuitas-title', 'komposisi-title', 'mutasi-title'].sort(),
    );
    for (const name of ['Kas', 'Saham', 'Laba/rugi']) {
      expect(screen.queryByRole('region', { name })).not.toBeInTheDocument();
      expect(screen.getByRole('group', { name })).toBeInTheDocument();
    }
  });

  it('the holdings are a real table: caption, column headers with scope, the instrument as the row header, and a named focusable scroll region', () => {
    show();
    const table = screen.getByRole('table', { name: /Saham yang dimiliki pada run aktif/ });
    expect(table.querySelector('caption')).not.toBeNull();
    for (const header of within(table).getAllByRole('columnheader')) expect(header).toHaveAttribute('scope', 'col');
    expect(within(table).getByRole('rowheader')).toHaveTextContent('BNSA');
    expect(screen.getByRole('region', { name: 'Tabel posisi saham, dapat digeser ke samping' })).toHaveAttribute('tabindex', '0');
  });
});

describe('what a reader is told', () => {
  it('gain and loss are words as well as colour: the accessible text of a profit has "naik" and a plus, a loss has "turun" and the real minus', () => {
    show({ ...SAMPLE_VIEW, holdings: section({ rows: [SAMPLE_HOLDING, { ...SAMPLE_HOLDING, id: 2, instrumentId: 2, symbol: 'BMDK', unrealizedProfitLoss: '-1500.00' }] }) });
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('naik +492.500,00');
    expect(rows[1]).toHaveTextContent('turun −1.500,00');
    expect(within(screen.getByRole('region', { name: 'Total ekuitas' })).getByText('Belum terealisasi').nextSibling).toHaveTextContent('naik +Rp492.500,00');
  });

  it('a value that is not given is read as "Belum tersedia", never as a zero', () => {
    show({ ...SAMPLE_VIEW, holdings: section({ rows: [{ ...SAMPLE_HOLDING, lastPrice: null, priceAsOf: null, marketValue: null, unrealizedProfitLoss: null, averagePrice: null }] }) });
    expect(screen.getAllByText('Belum tersedia').length).toBeGreaterThanOrEqual(4);
    expect(within(screen.getByRole('table')).getAllByRole('row')[1].textContent).not.toMatch(/Rp|\b0,00/);
  });

  it('every interactive control has a name, and every disabled control says why it is disabled (a description, not only a tooltip)', () => {
    show();
    for (const control of [...screen.getAllByRole('link'), ...screen.getAllByRole('button')]) {
      expect(control, control.outerHTML.slice(0, 80)).toHaveAccessibleName();
      if (control.disabled) expect(control, control.textContent).toHaveAccessibleDescription();
    }
    expect(screen.getAllByRole('button').filter((b) => b.disabled).map((b) => b.textContent.trim().replace(/\s+/g, ' '))).toEqual(['Mulai run baru', 'Lihat semua mutasi']);
  });

  it('every link and enabled button shows a focus ring (the shared focus style), so keyboard focus is visible', () => {
    show();
    for (const control of [...screen.getAllByRole('link'), ...screen.getAllByRole('button')]) expect(control.className, control.textContent).toMatch(/focus-ring/);
    expect(screen.getByRole('region', { name: 'Tabel posisi saham, dapat digeser ke samping' }).className).toMatch(/focus-ring/);
  });
});

describe('keyboard and announcements', () => {
  it('Tab visits the two funding links, the scroll region and the holding\'s two links, in the order they are drawn; disabled controls are skipped', async () => {
    const user = userEvent.setup();
    show();
    const stops = [];
    for (let i = 0; i < 7; i += 1) {
      await user.tab();
      if (document.activeElement === document.body) break;
      stops.push(document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent.trim());
    }
    expect(stops).toEqual(['Tambah dana virtual', 'Tarik dana', 'Tabel posisi saham, dapat digeser ke samping', 'BNSA, lihat detail saham', 'Jual BNSA']);
  });

  it('a ready page announces nothing by itself: no live region, no alert, no status (only loading states are statuses)', () => {
    const { container } = show();
    expect(container.querySelectorAll('[aria-live], [role="alert"], [role="status"]')).toHaveLength(0);
  });

  it('loading is announced once per card as a status named for what loads (not a page-wide flood), and there is no alert', () => {
    show({ ...SAMPLE_VIEW, equity: { status: 'loading', data: null }, holdings: { status: 'loading', data: null } });
    expect(screen.getAllByRole('status').map((s) => s.textContent.trim())).toEqual(['Memuat total ekuitas…', 'Memuat posisi saham…']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('an error is a plain, safe sentence with ONE retry button inside its own card, and nothing moves the focus by itself', () => {
    show({ ...SAMPLE_VIEW, holdings: { status: 'error', data: null, errorMessage: 'Data belum dapat dimuat. Coba lagi sebentar lagi.', retry: () => {} } });
    const holdings = screen.getByRole('region', { name: 'Posisi saham' });
    expect(within(holdings).getAllByRole('button')).toHaveLength(1);
    expect(within(holdings).getByText('Data belum dapat dimuat. Coba lagi sebentar lagi.')).toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });
});
