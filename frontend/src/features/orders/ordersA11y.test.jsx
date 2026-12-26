// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrdersPage } from './OrdersPage.jsx';
import { OrderDetailPage } from './OrderDetailPage.jsx';
import { OrderDetailScreen } from './OrderDetailScreen.jsx';
import { ORDERS_PREVIEW, ORDER_DETAIL_PREVIEW } from '../../test/ordersFixtures.js';
import layoutSource from '../../app/layouts/CustomerLayout.jsx?raw';

/**
 * Batch 11d: accessibility of the order screens, as the DOM can show it (jsdom). It does NOT replace a real screen reader (REAL SCREEN READER: NOT TESTED) and says nothing about full WCAG.
 */
afterEach(() => vi.restoreAllMocks());

const listOf = (over = {}) => ({
  status: 'ready', stale: false, polling: false, error: null, retry: vi.fn(),
  data: { rows: ORDERS_PREVIEW.rows, page: 2, pageCount: 3, total: 25, from: 11, to: 20, runNumber: 2 }, ...over,
});
const showList = (list = listOf(), over = {}) => render(
  <OrdersPage hero={ORDERS_PREVIEW.account} list={list} page={2} status={null} onPageChange={vi.fn()} onStatusChange={vi.fn()} {...over} />,
);
const listCard = () => screen.getByRole('region', { name: 'Daftar order' });
const detail = ORDER_DETAIL_PREVIEW[1042];
const describedBy = (element) => element.getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id)?.textContent).join(' ');

describe('paging says where it goes (screen reader description; the visible words are unchanged)', () => {
  it('a middle page: both buttons are enabled and say which page they open, of how many', () => {
    showList();
    const group = within(listCard()).getByRole('group', { name: 'Halaman daftar' });
    expect(describedBy(within(group).getByRole('button', { name: 'Sebelumnya' }))).toBe('Ke halaman 1 dari 3');
    expect(describedBy(within(group).getByRole('button', { name: 'Berikutnya' }))).toBe('Ke halaman 3 dari 3');
  });

  it('first and last page: the disabled button says why (there is no such page); never a page number that does not exist', () => {
    const { unmount } = showList(listOf({ data: { rows: ORDERS_PREVIEW.rows, page: 1, pageCount: 3, total: 25, from: 1, to: 10, runNumber: 2 } }), { page: 1 });
    expect(describedBy(within(listCard()).getByRole('button', { name: 'Sebelumnya' }))).toBe('Tidak ada halaman sebelumnya');
    expect(describedBy(within(listCard()).getByRole('button', { name: 'Berikutnya' }))).toBe('Ke halaman 2 dari 3');
    unmount();
    showList(listOf({ data: { rows: ORDERS_PREVIEW.rows, page: 3, pageCount: 3, total: 25, from: 21, to: 25, runNumber: 2 } }), { page: 3 });
    expect(describedBy(within(listCard()).getByRole('button', { name: 'Berikutnya' }))).toBe('Tidak ada halaman berikutnya');
  });

  it('while loading, both buttons are disabled and describe nothing that is not there', () => {
    showList({ status: 'loading', data: null, error: null, retry: vi.fn() });
    expect(describedBy(within(listCard()).getByRole('button', { name: 'Berikutnya' }))).toBe('Tidak ada halaman berikutnya');
    expect(within(listCard()).getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
  });
});

describe('the views that are not available explain themselves', () => {
  it('"Terbuka" and "Selesai" are disabled and are described by the same sentence that points to the Status filter (not by a tooltip only)', () => {
    showList();
    for (const name of ['Terbuka', 'Selesai']) {
      const button = within(listCard()).getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(describedBy(button)).toBe('Penyaringan kelompok status belum tersedia. Gunakan pilihan Status di samping.');
    }
    expect(within(listCard()).getByLabelText('Status')).toBeInTheDocument();
  });
});

describe('the list is reached and read by keyboard in the order it is drawn', () => {
  it('Tab: the current view, the Status filter, the scroll region, each "Lihat detail", then the paging buttons; the disabled views are skipped', async () => {
    const user = userEvent.setup();
    showList();
    const filter = within(listCard()).getByLabelText('Status');
    const stops = [];
    for (let i = 0; i < 40; i += 1) {
      await user.tab();
      const active = document.activeElement;
      if (active === document.body) break;
      stops.push(active === filter ? 'Status' : active.getAttribute('aria-label') ?? active.textContent.trim().replace(/\s+/g, ' ').slice(0, 30));
      if (stops.at(-1) === 'Berikutnya') break;
    }
    expect(stops.slice(0, 3)).toEqual(['Semua', 'Status', 'Tabel daftar order, dapat digeser ke samping']); // the filters come first
    expect(stops.findIndex((s) => s.startsWith('Lihat detail'))).toBeGreaterThan(stops.indexOf('Tabel daftar order, dapat digeser ke samping'));
    expect(stops.indexOf('Sebelumnya')).toBeGreaterThan(stops.findLastIndex((s) => s.startsWith('Lihat detail')));
    expect(stops.at(-1)).toBe('Berikutnya');
    expect(stops).not.toContain('Terbuka');
    expect(stops).not.toContain('Selesai');
  });
});

describe('the list announces little', () => {
  it('only two live regions exist in the card (the footer sentence and, only when a refresh failed, the warning); the polling sentence is plain text, so a poll does not read the page again', () => {
    const { unmount } = showList(listOf({ polling: true }));
    expect(listCard().querySelectorAll('[aria-live]')).toHaveLength(0);
    expect(within(listCard()).getAllByRole('status')).toHaveLength(1);
    expect(within(listCard()).getByText('Status diperbarui otomatis selama ada order terbuka.').closest('[role]')).toBeNull();
    unmount();
    showList(listOf({ stale: true }));
    expect(within(listCard()).getAllByRole('status')).toHaveLength(2);
    expect(listCard().querySelector('table')).not.toHaveAttribute('aria-live');
  });
});

describe('the detail is structured for a reader', () => {
  it('one h1, one h2 per card (no skipped level), every card is a named region, and the progressbar has a name and valid values', () => {
    render(<OrderDetailPage {...detail} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    for (const name of ['Ringkasan order', 'Dana untuk order ini', 'Isian (fill)', 'Riwayat kejadian']) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
    }
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAccessibleName(/^Terisi .* dari .*lot$/);
    const min = Number(bar.getAttribute('aria-valuemin'));
    const max = Number(bar.getAttribute('aria-valuemax'));
    const now = Number(bar.getAttribute('aria-valuenow'));
    expect(min).toBe(0);
    expect(max).toBeGreaterThan(0);
    expect(now).toBeGreaterThanOrEqual(min);
    expect(now).toBeLessThanOrEqual(max);
  });

  it('data that is not available is said in words in the cards (never an empty list, a zero, or a made-up "none")', () => {
    render(<OrderDetailPage {...detail} order={{ ...detail.order, orderType: null }} funds={null} fills={null} events={null} />);
    expect(screen.getByRole('region', { name: 'Isian (fill)' })).toHaveTextContent('Isian order ini belum tersedia.');
    expect(screen.getByRole('region', { name: 'Riwayat kejadian' })).toHaveTextContent('Riwayat kejadian order ini belum tersedia.');
    expect(screen.getByRole('region', { name: 'Dana untuk order ini' })).toHaveTextContent('Rincian dana untuk order ini belum tersedia.');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Ringkasan order' })).toHaveTextContent('Belum tersedia'); // an order type that was not given
  });

  it('the disabled cancel button is described by a sentence that says why; it is not a link and sends nothing', async () => {
    render(<OrderDetailPage {...detail} order={{ ...detail.order, status: 'WORKING' }} />);
    const button = screen.getByRole('button', { name: /^Batalkan sisa/ });
    expect(button).toBeDisabled();
    expect(describedBy(button)).toMatch(/^Pembatalan order belum tersedia\./);
    await userEvent.setup().click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('the way back is a real link in the heading, and the failed-update warning of the detail is a status that offers a refresh and moves no focus', async () => {
    const refresh = vi.fn();
    const user = userEvent.setup();
    render(<OrderDetailScreen section={{ status: 'ready', stale: true, refresh, data: { order: detail.order } }} />);
    expect(within(screen.getByRole('heading', { level: 1 })).getByRole('link', { name: 'Order' })).toHaveAttribute('href', '/app/orders');
    expect(document.activeElement).toBe(document.body);
    await user.click(screen.getByRole('button', { name: 'Muat ulang' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('the main navigation links are 44 px wide as well as high from the desktop breakpoint (F-12)', () => {
  it('the shared nav link keeps its minimum height and now has a minimum width of 44 px at xl (layout is not measured in jsdom; the width is measured in the browser)', () => {
    const line = layoutSource.split('\n').find((l) => l.includes('mo-nav-link mo-tint focus-ring flex min-h-11 items-center'));
    expect(line).toBeTruthy();
    expect(line).toContain('min-h-11');
    expect(line).toContain('xl:min-w-11');
    expect(line).toContain('xl:justify-center');
    expect(line).not.toMatch(/(^|\s)justify-center/); // below xl the links are a column: they must not be centered
  });
});
