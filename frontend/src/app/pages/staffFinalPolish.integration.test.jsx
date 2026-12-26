// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/** UX-1B.9B: the role bands of Operations and Research, the label "Internal (hanya staf)", and the restrictions of a user as a table: presentation only, and nothing is sent by drawing them. */
setupMockServer();
let calls;
const observe = ({ request }) => calls.push(new URL(request.url).pathname.replace('/api/v1', ''));
const FIRST = { timeout: 4000 };

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  calls = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

const open = (path, username) => renderApp(path, { user: STAFF_USERS[username] });

const FILL = ['border', 'border-line', 'bg-primary-soft'];

describe('UX-1B.9B role bands are a visible band, not the colour of the page', () => {
  it.each([['/staff/status-layanan', 'ops_trading_aji'], ['/staff/kontrol-simulasi', 'admin_bayu']])('Operations %s: the band has its own fill and a border, and keeps the words of the permission helper', async (path, username) => {
    open(path, username);
    await screen.findByRole('heading', { level: 1, name: /status layanan|kontrol simulasi/i }, FIRST);
    const band = await waitForBand('[data-ops-role]');
    for (const name of FILL) expect(band).toHaveClass(name);
    expect(band).not.toHaveClass('bg-bg');
    expect(band.textContent).toMatch(/^Peran Anda: /);
  });

  it.each(['/staff/riset', '/staff/riset/113'])('Research %s: the band has its own fill and a border, and still says the roles are not inherited', async (path) => {
    open(path, 'penerbit_hadi');
    const band = await waitForBand('[data-research-role]');
    for (const name of FILL) expect(band).toHaveClass(name);
    expect(band).not.toHaveClass('bg-bg');
    expect(band.textContent).toMatch(/^Peran Anda: Penerbit riset/);
    expect(band.textContent).not.toMatch(/Admin (dapat|bisa) (membuka|mengakses)/);
  });
});

const waitForBand = async (selector) => {
  await waitFor(() => expect(document.querySelector(selector)).not.toBeNull(), FIRST);
  return document.querySelector(selector);
};

describe('UX-1B.9B Research access label', () => {
  it('says "Internal (hanya staf)" in words and still sends the contract value INTERNAL', async () => {
    open('/staff/riset/baru', 'penerbit_hadi');
    const radio = await screen.findByRole('radio', { name: /Internal \(hanya staf\)/ }, FIRST);
    expect(radio).toHaveAttribute('value', 'INTERNAL');
    expect(screen.queryByRole('radio', { name: /^Internal$/ })).not.toBeInTheDocument();
  });
});

describe('UX-1B.9B the restrictions of a user', () => {
  it('are a table with column headers, a row header per restriction, a caption and a labelled region that scrolls by keyboard', async () => {
    open('/staff/moderasi/pengguna/102', 'moderator_dina');
    await screen.findByRole('heading', { level: 1, name: 'Pembatasan ar***s (ID 102)' }, FIRST);
    const table = await screen.findByRole('table', {}, FIRST);
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Cakupan', 'Mulai', 'Berakhir', 'Alasan', 'Status', 'Aksi']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByRole('rowheader')).toHaveTextContent('Pembatasan #1 · Menulis postingan');
    expect(within(rows[0]).getByText('Aktif')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Dicabut', { selector: 'span' })).toBeInTheDocument();
    expect(table.querySelector('caption')).not.toBeNull();
    const region = screen.getByRole('region', { name: /Tabel pembatasan/ });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('relative', 'overflow-x-auto');
  });

  it('keep ONE revoke control (the active one), and drawing or opening it sends nothing', async () => {
    open('/staff/moderasi/pengguna/102', 'moderator_dina');
    const button = await screen.findByRole('button', { name: /^Cabut pembatasan #1/ }, FIRST);
    expect(screen.getAllByRole('button', { name: /^Cabut pembatasan/ })).toHaveLength(1);
    const before = calls.filter((path) => path.includes('/restrictions')).length;
    await userEvent.click(button);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(calls.filter((path) => path.includes('/restrictions')).length).toBe(before);
  });

  it('a restriction that ended has no revoke control, the table says "Sudah berakhir", and a restriction without a way to revoke it shows no button', async () => {
    const view = open('/staff/moderasi/pengguna/101', 'moderator_dina');
    expect(await screen.findByText('Sudah berakhir', {}, FIRST)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cabut pembatasan/ })).not.toBeInTheDocument();
    view.unmount();
  });
});
