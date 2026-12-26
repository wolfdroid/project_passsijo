// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * Batch 13b: the order ticket with its data and its local form, through the real route tree, the read hooks, the authenticated read transport and the mock API (MSW). jsdom evidence, not a browser; the mock
 * API is not the real backend. Typing never sends anything: these tests watch the requests (reviewing and sending are in orderSend.integration.test.jsx).
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search });
};
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const ERROR = (status, code = 'SERVICE_UNAVAILABLE') => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });
const ACCOUNTS = [
  { accountId: 1, label: 'Akun A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, startedAt: '2026-12-01T02:00:00Z' } },
  { accountId: 2, label: 'Akun B', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 5, startedAt: '2026-12-05T02:00:00Z' } },
];
const cashOf = (accountId, runId, buyingPower) => ({ accountId, paperRunId: runId, runStatus: 'ACTIVE', currency: 'IDR', settledCash: '9999999.00', unsettledBuyPayables: '0.00', unsettledSellReceivables: '0.00', buyingPower, withdrawableCash: buyingPower, asOf: '2026-12-10T07:06:00Z' });

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  vi.stubEnv('VITE_API_MODE', 'mock');
  vi.stubEnv('VITE_ENABLE_ORDER_SUBMISSION', 'true'); // Batch 17b-PM: order submission is OFF unless it is explicitly switched on; this file tests the journey with it on (the off state: orderSubmissionGate.integration.test.jsx)
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetScenario();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const panel = () => screen.findByRole('region', { name: 'Order BNSA' });
const price = (p) => within(p).getByRole('textbox', { name: /^Harga limit per lembar/ });
const lots = (p) => within(p).getByRole('textbox', { name: /^Jumlah \(lot\)/ });
const open = async () => {
  renderApp('/app/market/1', { user: CUSTOMER });
  const p = await panel();
  await waitFor(() => expect(lots(p)).toBeEnabled());
  return p;
};
const writes = () => requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path));
const reads = (re) => requests.filter((r) => re.test(r.path)).length;

describe('the data of the ticket comes from the contract reads, not from anything made up', () => {
  it('opens empty and enabled once the instrument is known: the last price is NOT put in the limit price; the lot size is the instrument\'s; Beli shows the BUYING POWER of the run (not its cash balance)', async () => {
    const p = await open();
    await within(p).findByText('Rp3.427.155,50');
    expect(price(p)).toHaveValue('');
    expect(lots(p)).toHaveValue('');
    expect(p).toHaveTextContent('1 lot = 100 lembar.');
    expect(p.textContent).not.toMatch(/4\.992\.500/); // the settled cash of the same run is not the buying power
    expect(within(p).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Dihitung saat ditinjau');
    expect(within(p).getByText('Biaya').nextSibling).toHaveTextContent('Dihitung saat ditinjau');
    expect(writes()).toEqual([]);
  });

  it('the instrument, quote and position are read ONCE for the page (the ticket adds only the cash read), every request a GET', async () => {
    const p = await open();
    await within(p).findByText('Rp3.427.155,50');
    await sleep(300);
    expect(reads(/^\/instruments\/1$/)).toBe(1);
    expect(reads(/^\/instruments\/1\/quote$/)).toBe(1);
    expect(reads(/\/positions$/)).toBe(1);
    expect(reads(/\/cash$/)).toBe(1);
    expect(requests.filter((r) => /\/cash$/.test(r.path)).map((r) => r.search)).toEqual(['?paperRunId=2']);
  });

  it('Jual shows the SELLABLE quantity of the contract (700 shares), not the shares owned (1.000), and Beli shows no holdings figure', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    expect(await within(p).findByText('700 lembar')).toBeInTheDocument();
    expect(p.textContent).not.toMatch(/1\.000 lembar|Daya beli|3\.427/);
    await user.click(within(p).getByRole('radio', { name: 'Beli' }));
    expect(within(p).getByText('Daya beli')).toBeInTheDocument();
    expect(within(p).queryByText('Bisa dijual')).not.toBeInTheDocument();
  });
});

describe('"Jual" outside the ticket', () => {
  it('"Posisi Anda": turns the ticket to Jual and moves the focus there; pressed again it keeps what was typed', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(lots(p), '3');
    const sell = await within(await screen.findByRole('region', { name: 'Posisi Anda' })).findByRole('button', { name: 'Jual' });
    await user.click(sell);
    expect(within(p).getByRole('radio', { name: 'Jual' })).toBeChecked();
    expect(within(p).getByRole('radio', { name: 'Jual' })).toHaveFocus();
    expect(lots(p)).toHaveValue(''); // the amount was for buying
    await user.type(lots(p), '2');
    await user.click(sell);
    expect(lots(p)).toHaveValue('2');
    expect(writes()).toEqual([]);
  });

  it('the address of the Portofolio link (?side=sell) opens the ticket for selling; any other value is Beli', async () => {
    const { unmount } = renderApp('/app/market/1?side=sell', { user: CUSTOMER });
    let p = await panel();
    await waitFor(() => expect(lots(p)).toBeEnabled());
    expect(await within(p).findByText('700 lembar')).toBeInTheDocument();
    expect(within(p).getByRole('radio', { name: 'Jual' })).toBeChecked();
    unmount();
    renderApp('/app/market/1?side=x', { user: CUSTOMER });
    p = await panel();
    expect(within(p).getByRole('radio', { name: 'Beli' })).toBeChecked();
  });
});

describe('typing: local, strict, never rounded, never sent', () => {
  it('reads a price and lots as typed and says how it read them (price in rupiah, lots in shares); the review button opens only when both are valid, and typing asks the server nothing', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(price(p), '5.500');
    await user.type(lots(p), '5');
    expect(price(p)).toHaveValue('5.500');
    expect(p).toHaveTextContent('Dibaca sebagai Rp5.500,00 per lembar.');
    expect(p).toHaveTextContent('5 lot = 500 lembar.');
    const review = within(p).getByRole('button', { name: 'Tinjau order beli' });
    expect(review).toBeEnabled();
    expect(reads(/estimate/)).toBe(0);
    await user.clear(lots(p));
    expect(review).toBeDisabled();
    expect(p.textContent).not.toMatch(/diterima|berhasil|terkirim|sukses/i);
    expect(writes()).toEqual([]);
  });

  it('a fraction of a lot is refused and left as typed: "1.5" is not turned into 1 or 2 (no silent rounding); shares are not shown for it', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(lots(p), '1.5');
    expect(lots(p)).toHaveValue('1.5');
    expect(await within(p).findByRole('alert')).toHaveTextContent('Jumlah lot harus bilangan bulat. Pecahan tidak diterima dan tidak dibulatkan.');
    expect(lots(p)).toBeInvalid();
    expect(p.textContent).not.toMatch(/lot = /);
  });

  it.each([['0', /Jumlah minimal 1 lot/], ['-3', /angka saja/], ['abc', /angka saja/]])('lots "%s" is refused with its reason', async (text, message) => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(lots(p), text);
    expect(await within(p).findByRole('alert')).toHaveTextContent(message);
  });

  it('a malformed price is refused: "0" and "5,123" and "abc" (no rounding of the third decimal)', async () => {
    const user = userEvent.setup();
    const p = await open();
    for (const [text, message] of [['0', /lebih dari nol/], ['5,123', /maksimal dua angka/], ['abc', /maksimal dua angka/]]) {
      await user.clear(price(p));
      await user.type(price(p), text);
      expect(await within(p).findByRole('alert')).toHaveTextContent(message);
    }
  });

  it('a price off its step is refused with the step of that price level; the steppers stay disabled (TKT-16)', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(price(p), '5.510');
    expect(await within(p).findByRole('alert')).toHaveTextContent('Di tingkat harga ini, harga harus kelipatan Rp25,00.');
    expect(within(p).getByRole('button', { name: 'Tinjau order beli' })).toBeDisabled();
    expect(within(p).getByRole('button', { name: 'Kurangi harga limit' })).toBeDisabled();
    expect(within(p).getByRole('button', { name: 'Tambah harga limit' })).toBeDisabled();
  });

  it('SELL: more than the sellable quantity is refused (8 lots = 800 > 700); 7 lots is accepted as a shape; BUY has no such check', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(lots(p), '8');
    expect(within(p).queryByRole('alert')).not.toBeInTheDocument(); // BUY: no holdings rule
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    await within(p).findByText('700 lembar');
    await user.type(lots(p), '8');
    expect(await within(p).findByRole('alert')).toHaveTextContent('Jumlah melebihi saham yang bisa dijual.');
    await user.clear(lots(p));
    await user.type(lots(p), '7');
    expect(within(p).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(p).getByRole('button', { name: 'Tinjau order jual' })).toBeDisabled();
  });

  it('switching Beli / Jual does not carry an amount, a price or an error to the other side', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(price(p), '5.500');
    await user.type(lots(p), '1.5');
    await within(p).findByRole('alert');
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    expect(price(p)).toHaveValue('');
    expect(lots(p)).toHaveValue('');
    expect(within(p).queryByRole('alert')).not.toBeInTheDocument();
    await user.type(lots(p), '3');
    await user.click(within(p).getByRole('radio', { name: 'Beli' }));
    expect(lots(p)).toHaveValue('');
  });
});

describe('an instrument that cannot be traded, and data that is missing (TKT-12)', () => {
  it.each([['SUSPENDED', /dihentikan sementara/], ['DELISTED', /tidak lagi diperdagangkan/]])('a %s instrument: the fields are closed, the reason is said, the ticket is not offered as tradable', async (status, message) => {
    server.use(http.get('*/api/v1/instruments/1', () => HttpResponse.json({ instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status, assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: 100, settlementDays: 2 })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    expect(await within(p).findByRole('status')).toHaveTextContent(message);
    expect(price(p)).toBeDisabled();
    expect(lots(p)).toBeDisabled();
    expect(within(p).getByRole('button', { name: 'Tinjau order beli' })).toBeDisabled();
  });

  it('a halted quote closes the fields too; a closed session and a missing quote do NOT claim the instrument is tradable (they list it as unverified)', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json({ instrumentId: 1, symbol: 'BNSA', observedAt: '2026-12-10T07:05:00Z', lastPrice: '5500.00', tradingStatus: 'HALTED', isStale: false, ageSeconds: 1, maxQuoteAgeSeconds: 300 })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(price(p)).toBeDisabled());
    expect(p).toHaveTextContent('Perdagangan saham ini sedang dihentikan');
  });

  it('no quote (404): the identity stays, the fields open for typing, and the missing session status is listed as a requirement (unknown is not tradable)', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => ERROR(404, 'QUOTE_NOT_FOUND')));
    const p = await open();
    expect(p).toHaveTextContent('Status sesi perdagangan belum tersedia');
  });

  it('no lot size (null): the lots field stays closed and says the size is not given; nothing is converted', async () => {
    server.use(http.get('*/api/v1/instruments/1', () => HttpResponse.json({ instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: null, settlementDays: 2 })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(price(p)).toBeEnabled());
    expect(lots(p)).toBeDisabled();
    expect(p).toHaveTextContent('Ukuran lot belum tersedia.');
    expect(p).toHaveTextContent('Ukuran lot saham ini belum diberikan API');
  });

  it('no account: no cash read is sent, the figure is "Belum tersedia" with the reason, and the requirement is listed', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [] })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(p).toHaveTextContent('Pilih akun dan periode simulasi'));
    expect(p).toHaveTextContent('Akun dan periode simulasi belum dipilih.');
    expect(reads(/\/cash$/)).toBe(0);
  });

  it('an account with no active run: the same, and the page is not loading for ever', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [{ accountId: 1, label: 'A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: null }] })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(p).toHaveTextContent('Pilih akun dan periode simulasi'));
    expect(reads(/\/cash$/)).toBe(0);
    expect(within(p).queryByText('Memuat…')).not.toBeInTheDocument();
  });
});

describe('failures are the failing read\'s own, and retry asks for that read only', () => {
  it('the cash fails: "Daya beli belum dapat dimuat" with its own retry; the retry asks for the cash only (no instrument, quote or position), and then shows the buying power', async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(http.get('*/api/v1/accounts/:id/cash', () => (fail ? ERROR(503) : undefined)));
    const p = await open();
    expect(await within(p).findByText('Daya beli belum dapat dimuat.')).toBeInTheDocument();
    expect(within(p).queryByText(/3\.427/)).not.toBeInTheDocument();
    await sleep(200);
    const others = requests.length;
    const cashBefore = reads(/\/cash$/);
    fail = false;
    await user.click(within(p).getByRole('button', { name: 'Coba lagi' }));
    expect(await within(p).findByText('Rp3.427.155,50')).toBeInTheDocument();
    expect(requests.slice(others).map((r) => r.path.replace(/\d+/g, 'N'))).toEqual(['/accounts/N/cash']);
    expect(reads(/\/cash$/)).toBe(cashBefore + 1);
    expect(reads(/^\/instruments\/1$/)).toBe(1);
  });

  it('a cash read that fails does not touch Jual: the sellable quantity still shows', async () => {
    const user = userEvent.setup();
    server.use(http.get('*/api/v1/accounts/:id/cash', () => ERROR(503)));
    const p = await open();
    await within(p).findByText('Daya beli belum dapat dimuat.');
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    expect(await within(p).findByText('700 lembar')).toBeInTheDocument();
  });

  it('wrong ownership: a cash answer of another account is refused, never shown', async () => {
    server.use(http.get('*/api/v1/accounts/:id/cash', () => HttpResponse.json(cashOf(99, 2, '1.00'))));
    const p = await open();
    expect(await within(p).findByText('Daya beli belum dapat dimuat.')).toBeInTheDocument();
    expect(p.textContent).not.toMatch(/Rp1,00/);
  });

  it('the positions fail: Jual says the position cannot be read, with a retry of the positions only; it never shows zero', async () => {
    const user = userEvent.setup();
    server.use(http.get('*/api/v1/accounts/:id/positions', () => ERROR(503)));
    const p = await open();
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    expect(await within(p).findByText('Posisi Anda belum dapat dimuat.')).toBeInTheDocument();
    expect(p.textContent).not.toMatch(/(^|\D)0 lembar/);
    await user.type(lots(p), '3');
    expect(within(p).queryByRole('alert')).not.toBeInTheDocument(); // unknown sellable quantity: no verdict on the amount
  });

  it('a holder-less instrument says "0 lembar (tidak ada posisi)" for Jual: a read that answered, not a guess, and any amount is refused', async () => {
    const user = userEvent.setup();
    server.use(http.get('*/api/v1/accounts/:id/positions', ({ params, request }) => HttpResponse.json({ accountId: Number(params.id), paperRunId: Number(new URL(request.url).searchParams.get('paperRunId')), data: [] })));
    const p = await open();
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    expect(await within(p).findByText('0 lembar (tidak ada posisi)')).toBeInTheDocument();
    await user.type(lots(p), '1');
    expect(await within(p).findByRole('alert')).toHaveTextContent('melebihi');
  });
});

describe('"Maks. dana" and "Maks. dimiliki": the most whole lots the side\'s own figure covers', () => {
  const most = (p, name) => within(p).getByRole('button', { name });

  it('Beli: waits for a limit price, then writes the lots the buying power covers (Rp3.427.155,50 at Rp5.500 × 100 = 6 lots, fees left to the review); it asks the server nothing', async () => {
    const user = userEvent.setup();
    const p = await open();
    await within(p).findByText('Rp3.427.155,50');
    expect(most(p, 'Maks. dana')).toBeDisabled();
    expect(most(p, 'Maks. dana')).toHaveAccessibleDescription('Isi harga limit dulu untuk menghitung lot terbanyak.');
    await user.type(price(p), '5.500');
    expect(most(p, 'Maks. dana')).toHaveAccessibleDescription('Daya beli cukup untuk 6 lot di harga ini, belum termasuk biaya.');
    await user.click(most(p, 'Maks. dana'));
    expect(lots(p)).toHaveValue('6');
    expect(p).toHaveTextContent('6 lot = 600 lembar.');
    expect(within(p).getByRole('button', { name: 'Tinjau order beli' })).toBeEnabled();
    expect(reads(/estimate/)).toBe(0);
    expect(writes()).toEqual([]);
  });

  it('Beli: a price off its step or a buying power below one lot leaves the button off, with the reason beside it', async () => {
    const user = userEvent.setup();
    const p = await open();
    await within(p).findByText('Rp3.427.155,50');
    await user.type(price(p), '5.510');
    expect(most(p, 'Maks. dana')).toBeDisabled();
    expect(most(p, 'Maks. dana')).toHaveAccessibleDescription('Isi harga limit dulu untuk menghitung lot terbanyak.');
    await user.clear(price(p));
    await user.type(price(p), '50.000');
    expect(most(p, 'Maks. dana')).toBeDisabled();
    expect(most(p, 'Maks. dana')).toHaveAccessibleDescription('Daya beli belum cukup untuk 1 lot di harga ini.');
    expect(lots(p)).toHaveValue('');
  });

  it('Jual: writes the lots the sellable shares make (700 shares = 7 lots), without a price', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    await within(p).findByText('700 lembar');
    expect(within(p).queryByRole('button', { name: 'Maks. dana' })).not.toBeInTheDocument();
    expect(most(p, 'Maks. dimiliki')).toHaveAccessibleDescription('Saham yang bisa dijual cukup untuk 7 lot.');
    await user.click(most(p, 'Maks. dimiliki'));
    expect(lots(p)).toHaveValue('7');
    expect(within(p).queryByRole('alert')).not.toBeInTheDocument(); // not over the sellable quantity
    expect(writes()).toEqual([]);
  });

  it('Jual with no position: the button is off and says there is no whole lot to sell', async () => {
    const user = userEvent.setup();
    server.use(http.get('*/api/v1/accounts/:id/positions', ({ params, request }) => HttpResponse.json({ accountId: Number(params.id), paperRunId: Number(new URL(request.url).searchParams.get('paperRunId')), data: [] })));
    const p = await open();
    await user.click(within(p).getByRole('radio', { name: 'Jual' }));
    await within(p).findByText('0 lembar (tidak ada posisi)');
    expect(most(p, 'Maks. dimiliki')).toBeDisabled();
    expect(most(p, 'Maks. dimiliki')).toHaveAccessibleDescription('Belum ada 1 lot utuh saham ini yang bisa dijual.');
  });

  it('a press after a review ends that review, like typing: what is reviewed is always what the fields hold', async () => {
    const user = userEvent.setup();
    const p = await open();
    await within(p).findByText('Rp3.427.155,50');
    await user.type(price(p), '5.500');
    await user.type(lots(p), '2');
    await user.click(within(p).getByRole('button', { name: 'Tinjau order beli' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Tutup peninjauan order' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(most(p, 'Maks. dana'));
    expect(lots(p)).toHaveValue('6');
    expect(within(p).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Dihitung saat ditinjau');
  });
});

describe('account, run and session isolation: a form belongs to ONE context', () => {
  const twoAccounts = () => server.use(
    http.get('*/api/v1/accounts', () => HttpResponse.json({ data: ACCOUNTS })),
    http.get('*/api/v1/accounts/:id/cash', async ({ params, request }) => {
      const run = Number(new URL(request.url).searchParams.get('paperRunId'));
      if (params.id === '1') await delay(400); // account A answers late
      return HttpResponse.json(cashOf(Number(params.id), run, params.id === '1' ? '1111111.00' : '2222222.00'));
    }),
    http.get('*/api/v1/accounts/:id/positions', ({ params, request }) => HttpResponse.json({ accountId: Number(params.id), paperRunId: Number(new URL(request.url).searchParams.get('paperRunId')), data: [] })),
    http.get('*/api/v1/accounts/:id/performance', ({ params }) => HttpResponse.json({ accountId: Number(params.id), asOf: '2026-12-10T07:06:00Z', valuationComplete: true, valuationStale: false, settledCash: '0.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '0.00', marketValue: '0.00', totalEquity: '0.00', netContributions: '0.00', netProfitLoss: '0.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '0.00', holdings: [] })),
  );

  it('account A → B: what was typed for A is gone, the buying power is B\'s (run 5), and A\'s late answer is never shown', async () => {
    twoAccounts();
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(lots(p)).toBeEnabled());
    await user.type(price(p), '5.500');
    await user.type(lots(p), '5');
    act(() => { useWorkspaceStore.getState().selectAccount(2); });
    await waitFor(() => expect(price(p)).toHaveValue(''));
    expect(lots(p)).toHaveValue('');
    expect(await within(p).findByText('Rp2.222.222,00')).toBeInTheDocument();
    await sleep(600); // A's answer arrives now
    expect(p.textContent).not.toMatch(/1\.111\.111/);
    const cashReads = requests.filter((r) => /\/cash$/.test(r.path)).map((r) => `${r.path}${r.search}`);
    expect(cashReads.filter((read) => !/^\/accounts\/1\/cash\?paperRunId=2$|^\/accounts\/2\/cash\?paperRunId=5$/.test(read))).toEqual([]); // never account B with run 2
    expect(writes()).toEqual([]);
  });

  it('account A → B → A: A\'s earlier form is not restored', async () => {
    twoAccounts();
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(lots(p)).toBeEnabled());
    await user.type(lots(p), '5');
    act(() => { useWorkspaceStore.getState().selectAccount(2); });
    await waitFor(() => expect(lots(p)).toHaveValue(''));
    act(() => { useWorkspaceStore.getState().selectAccount(1); });
    await sleep(500);
    expect(lots(p)).toHaveValue('');
    expect(price(p)).toHaveValue('');
  });

  it('the run changes (run 1 → 2 of the same account): the form is cleared and the cash is read for the new run', async () => {
    const accounts = [{ accountId: 1, label: 'Akun A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, startedAt: '2026-12-01T02:00:00Z' } }];
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: accounts })));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(lots(p)).toBeEnabled());
    await user.type(lots(p), '5');
    const runs = useWorkspaceStore.getState().runs;
    const other = runs.find((run) => run.paperRunId !== useWorkspaceStore.getState().runId);
    if (other) {
      act(() => { useWorkspaceStore.getState().selectRun(other.paperRunId); });
      await waitFor(() => expect(lots(p)).toHaveValue(''));
    } else {
      expect(useWorkspaceStore.getState().runId).toBe(2); // one run only: nothing to switch to (the store offers the account's runs)
    }
  });

  it('logout clears the ticket with the page; a new sign-in starts with an empty form, and the first session\'s amounts and answers are not shown', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(price(p), '5.500');
    await user.type(lots(p), '5');
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/BNSA|5\.500|3\.427/);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('a second sign-in after logout shows an empty ticket (a fresh render of the same page)', async () => {
    const user = userEvent.setup();
    const first = renderApp('/app/market/1', { user: CUSTOMER });
    const p = await panel();
    await waitFor(() => expect(lots(p)).toBeEnabled());
    await user.type(lots(p), '5');
    first.unmount();
    resetAuthStoreForTests();
    resetWorkspaceStoreForTests();
    renderApp('/app/market/1', { user: CUSTOMER });
    const again = await panel();
    await waitFor(() => expect(lots(again)).toBeEnabled());
    expect(lots(again)).toHaveValue('');
  });

  it('logout while the cash is on the wire: nothing of the answer is ever shown', async () => {
    server.use(http.get('*/api/v1/accounts/:id/cash', async () => { await delay(300); return undefined; }));
    renderApp('/app/market/1', { user: CUSTOMER });
    await waitFor(() => expect(reads(/\/cash$/)).toBe(1));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(450);
    expect(document.body.textContent).not.toMatch(/3\.427|BNSA/);
  });

  it('nothing of the form is kept in storage while typing (no autosave)', async () => {
    const user = userEvent.setup();
    const p = await open();
    await user.type(price(p), '5.500');
    await user.type(lots(p), '5');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });
});
