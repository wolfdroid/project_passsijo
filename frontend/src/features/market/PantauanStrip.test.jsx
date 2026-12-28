// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PantauanStrip } from './PantauanStrip.jsx';

afterEach(() => vi.restoreAllMocks());

const item = (over = {}) => ({ id: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', last: '5500.00', observedAt: '2026-12-10T07:05:00Z', stale: false, suspended: null, ...over });
const ready = (items = [item(), item({ id: 2, symbol: 'BMDK', last: '1250.00' })], more = 0) => ({ status: 'ready', data: { items, more }, retry: vi.fn() });
const show = (section = ready()) => render(<PantauanStrip section={section} frameClass="mx-auto" />);
const strip = () => screen.getByRole('region', { name: 'Pantauan' });

describe('the Pantauan strip draws the state of its one read', () => {
  it('ready: the label, one link per instrument to ITS detail, each with the price of its own quote, and "Kelola pantauan" at the right', () => {
    show();
    const list = within(strip()).getByRole('list', { name: 'Saham pantauan' });
    const links = within(list).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/app/market/1', '/app/market/2']);
    expect(links[0]).toHaveTextContent('BNSA');
    expect(links[0]).toHaveTextContent('5.500,00');
    expect(links[1]).toHaveTextContent('1.250,00');
    expect(within(strip()).getByRole('link', { name: 'Kelola pantauan' })).toHaveAttribute('href', '/app/watchlists');
    expect(strip()).toHaveTextContent('Pantauan');
  });

  it('the change is a dash with "Perubahan belum tersedia" for a screen reader; no percentage and no arrow is drawn (an item has no previous close)', () => {
    show();
    const links = within(strip()).getAllByRole('link', { name: /BNSA|BMDK|TLNK|PNGN/ });
    for (const link of links) {
      expect(within(link).getByText('Perubahan belum tersedia')).toBeInTheDocument();
      expect(link.textContent).not.toMatch(/%|▲|▼|\+|\u2212/);
    }
  });

  it('each price says when it was observed, for a screen reader; "real-time" is never said', () => {
    show();
    expect(strip().textContent).toMatch(/per 10 Des 2026, 14\.05 WIB/);
    expect(strip().textContent).not.toMatch(/real-?time|langsung|live/i);
  });

  it('a stale quote says "Data lama"; a suspended instrument says so; a missing price is a dash with "Belum tersedia", never zero', () => {
    show(ready([item({ stale: true }), item({ id: 2, symbol: 'BMDK', last: null, observedAt: null }), item({ id: 3, symbol: 'TLNK', stale: true, suspended: 'Dihentikan' })]));
    const [a, b, c] = within(strip()).getAllByRole('link', { name: /BNSA|BMDK|TLNK|PNGN/ });
    expect(within(a).getByText('Data lama')).toBeInTheDocument();
    expect(within(b).getByText('Belum tersedia')).toBeInTheDocument();
    expect(b.textContent).not.toMatch(/0,00/);
    expect(within(c).getByText('Dihentikan')).toBeInTheDocument();
    expect(within(c).queryByText('Data lama')).not.toBeInTheDocument();
  });

  it('instruments beyond the ones drawn are counted, not hidden silently', () => {
    show(ready([item()], 7));
    expect(within(strip()).getByText('dan 7 lainnya')).toBeInTheDocument();
  });

  it('the link of every item is a real link with a 44 px target, and keyboard Tab reaches each in order, then "Kelola pantauan"', async () => {
    const user = userEvent.setup();
    show();
    const links = within(strip()).getAllByRole('link');
    for (const link of links) expect(link.className).toMatch(/min-h-11/);
    for (const link of links) {
      await user.tab();
      expect(link).toHaveFocus();
    }
  });

  it('when everything fits, the line stands still in a box that can scroll without widening the page', () => {
    const { container } = show();
    const box = within(strip()).getByRole('list').parentElement.parentElement;
    expect(box.className).toMatch(/overflow-x-auto/);
    // REGRESSION (found in the browser at 768, 390 and 320 px): the sr-only texts inside are absolute; a scroll container that is not positioned does not clip them and the page grew sideways.
    expect(box.className).toMatch(/\brelative\b/);
    expect(container.querySelector('.mo-run')).toBeNull();
    expect(within(strip()).queryByRole('button')).toBeNull();
  });

  it('a size report that arrives after the strip is gone does nothing', () => {
    let report;
    vi.stubGlobal('ResizeObserver', class { constructor(callback) { report = callback; } observe() {} disconnect() {} });
    show().unmount();
    expect(() => report()).not.toThrow();
  });

  it('when the line is wider than its box it runs: a second copy that a screen reader and the Tab key never meet, and a button that stops and starts it', async () => {
    vi.stubGlobal('ResizeObserver', class { constructor(report) { this.report = report; } observe() { this.report(); } disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1200);
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const user = userEvent.setup();
    const { container } = show();
    const track = container.querySelector('.mo-run');
    expect(track.style.getPropertyValue('--run-time')).toBe('30s'); // 1200 px at 40 px per second
    const [first, copy] = track.children;
    expect(copy).toHaveAttribute('aria-hidden', 'true');
    expect(copy.textContent).toBe(first.textContent);
    for (const link of copy.querySelectorAll('a')) expect(link).toHaveAttribute('tabindex', '-1');
    expect(within(strip()).getAllByRole('list')).toHaveLength(1);
    expect(track.parentElement).toHaveAttribute('data-paused', 'false');
    await user.click(within(strip()).getByRole('button', { name: 'Hentikan gerakan pantauan' }));
    expect(track.parentElement).toHaveAttribute('data-paused', 'true');
    await user.click(within(strip()).getByRole('button', { name: 'Jalankan pantauan' }));
    expect(track.parentElement).toHaveAttribute('data-paused', 'false');
    vi.unstubAllGlobals();
  });

  it('loading: a status message in the strip\'s own height; no instrument, no price', () => {
    show({ status: 'loading', data: null });
    expect(within(strip()).getByRole('status')).toHaveTextContent('Memuat pantauan…');
    expect(strip().textContent).not.toMatch(/BNSA|BMDK|TLNK|PNGN|\d|%/);
    expect(within(strip()).getByRole('link', { name: 'Kelola pantauan' })).toBeInTheDocument();
  });

  it('error: a safe sentence (never the server text) and one retry, which is a real 44 px button', async () => {
    const retry = vi.fn();
    show({ status: 'error', data: null, error: Object.assign(new Error('raw server text'), { status: 500 }), retry });
    expect(within(strip()).getByText('Pantauan belum dapat dimuat')).toBeInTheDocument();
    expect(strip().textContent).not.toMatch(/raw server text/);
    const button = within(strip()).getByRole('button', { name: 'Coba lagi' });
    expect(button.className).toMatch(/min-h-11/);
    await userEvent.setup().click(button);
    expect(retry).toHaveBeenCalledOnce();
  });

  it('a retry that is on the wire disables its button (no second request from a double click)', () => {
    show({ status: 'error', data: null, error: new Error('x'), retry: vi.fn(), retrying: true });
    expect(within(strip()).getByRole('button', { name: 'Coba lagi' })).toBeDisabled();
  });

  it('empty: says so, shows nothing invented, and still offers "Kelola pantauan"', () => {
    show({ status: 'empty', data: null });
    expect(within(strip()).getByText('Belum ada saham di pantauan')).toBeInTheDocument();
    expect(within(strip()).queryByRole('list')).not.toBeInTheDocument();
    expect(within(strip()).getByRole('link', { name: 'Kelola pantauan' })).toBeInTheDocument();
  });

  it('writes nothing: no form, no input, no add or remove button; fetches nothing; stores nothing', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    expect(container.querySelectorAll('form, input, select, textarea')).toHaveLength(0);
    expect(within(strip()).queryByRole('button')).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
