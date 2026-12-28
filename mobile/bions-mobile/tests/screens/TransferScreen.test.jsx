/** Guide v1.3 S7.03 dan S7.04: dana virtual ditolak di layar sebelum dikirim, dan gagal kirim tidak menghasilkan transfer ganda. */
import { Alert, AppState } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, screen, userEvent } from '@testing-library/react-native';
import { queryClient } from '../../src/query/queryClient';
import FundsResultScreen from '../../src/screens/FundsResultScreen';
import FundsReviewScreen from '../../src/screens/FundsReviewScreen';
import FundsScreen from '../../src/screens/FundsScreen';
import { loadPendingTransfer } from '../../src/services/transferSubmission';
import { useAccountStore } from '../../src/store/useAccountStore';
import { useAuthStore } from '../../src/store/useAuthStore';
import { usePreferencesStore } from '../../src/store/usePreferencesStore';
import { watchAndroidBack } from './support/androidBack';
import { fakeServer } from './support/fakeServer';
import { renderInApp } from './support/renderInApp';

const Stack = createNativeStackNavigator();

/** Tarik dana, dengan layar tinjau dan hasil yang asli. */
function FundsFlow() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Funds" component={FundsScreen} initialParams={{ direction: 'WITHDRAW' }} />
        <Stack.Screen name="FundsReview" component={FundsReviewScreen} />
        <Stack.Screen name="FundsResult" component={FundsResultScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const cashOf = (amount) => ({
  settledCash: amount, withdrawableCash: amount, buyingPower: amount, reservedForBuyOrders: '0.00',
});
const done = {
  transferId: 31, direction: 'WITHDRAW', amount: '100000.00', status: 'COMPLETED',
  completedAt: '2026-12-23T04:00:00.000Z', createdAt: '2026-12-23T04:00:00.000Z',
};
let userId = 7;
const SEND = { name: 'Tarik dana virtual' };
const AGREE = { name: 'Saya setuju menarik Rp100.000,00 uang virtual' };
/** Persetujuan kedua, lalu kirim. */
async function agreeAndSend(user) {
  expect(await screen.findByRole('button', SEND)).toBeDisabled();
  await user.press(await screen.findByRole('checkbox', { ...AGREE, disabled: false }));
  await user.press(screen.getByRole('button', SEND));
}

beforeEach(() => {
  AppState.currentState = 'active'; // app sedang dibuka; selain itu pengiriman ditahan (query/sendGuard)
  userId += 1; // catatan transfer yang belum pasti milik satu pengguna, jadi tidak terbawa ke tes berikutnya
  useAuthStore.setState({ status: 'signedIn', user: { userId } });
  usePreferencesStore.setState({ hideBalances: false, isHideKnown: true });
  useAccountStore.setState({
    status: 'ready', activeAccountId: 1, activePaperRunId: 11, activeRunNumber: 1, accountLabel: 'Akun simulasi utama',
  });
});

afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
});

/** Mengisi jumlah lalu membuka layar tinjau. */
async function review(user, digits) {
  await user.type(screen.getByLabelText('Jumlah uang virtual'), digits);
  await user.press(screen.getByRole('button', { name: 'Tinjau tarik dana' }));
}

test('jumlah di atas kas yang bisa ditarik ditolak di layar, tanpa permintaan ke server', async () => {
  const server = fakeServer({ reads: { '/cash': cashOf('500000.00'), '/transfers': { data: [] } } });
  const user = userEvent.setup();
  await renderInApp(<FundsFlow />);
  expect(await screen.findByText('Bisa ditarik Rp500.000,00')).toBeOnTheScreen();
  expect(screen.getByPlaceholderText('0')).toBe(screen.getByLabelText('Jumlah uang virtual'));
  const before = globalThis.fetch.mock.calls.length;

  await review(user, '900000');

  expect(screen.getByText('Kas yang bisa ditarik hanya Rp500.000,00')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Tinjau tarik dana' })).toBeDisabled();
  expect(screen.queryByRole('button', SEND)).toBeNull();
  expect(server.sent).toHaveLength(0);
  expect(globalThis.fetch).toHaveBeenCalledTimes(before);
});

test('saldo disembunyikan: kas, riwayat, dan pesannya tanpa angka; jumlah yang diketik tetap terbaca', async () => {
  usePreferencesStore.setState({ hideBalances: true });
  fakeServer({ reads: { '/cash': cashOf('500000.00'), '/transfers': { data: [{ ...done, amount: '250000.00' }] } } });
  const user = userEvent.setup();
  await renderInApp(<FundsFlow />);
  expect(await screen.findByText('Bisa ditarik Rp•••••••')).toBeOnTheScreen();
  await user.type(screen.getByLabelText('Jumlah uang virtual'), '900000');

  expect(screen.getByLabelText('Jumlah uang virtual')).toHaveDisplayValue('900.000');
  expect(screen.getByText('Kas yang bisa ditarik tidak cukup untuk jumlah ini')).toBeOnTheScreen();
  expect(screen.queryByText(/500\.000|250\.000/)).toBeNull();
  expect(screen.queryByLabelText(/500\.000|250\.000/)).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Tampilkan saldo' }));
  expect(screen.getByText('Bisa ditarik Rp500.000,00')).toBeOnTheScreen();
});

test('server sibuk: pesannya tampil, tombol tetap bisa dipakai, dan tidak ada catatan yang tertinggal', async () => {
  const server = fakeServer({
    reads: { '/cash': cashOf('5000000.00'), '/transfers': { data: [] } },
    writes: [{ status: 503, body: { error: { code: 'DATABASE_BUSY', message: 'busy' } } }, { status: 201, body: done }],
  });
  const pressBack = watchAndroidBack();
  const user = userEvent.setup();
  await renderInApp(<FundsFlow />);
  await screen.findByText('Bisa ditarik Rp5.000.000,00');
  await review(user, '100000');

  await agreeAndSend(user);

  expect(await screen.findByText('Transfer belum terkirim')).toBeOnTheScreen();
  expect(screen.getByRole('button', SEND)).toBeEnabled();
  expect(server.sent).toHaveLength(1);
  expect(await loadPendingTransfer(userId)).toBeNull(); // server menolak sebelum memproses: jumlah lain boleh dikirim

  await user.press(screen.getByRole('button', SEND));

  expect(await screen.findByText('−Rp100.000,00')).toBeOnTheScreen();
  expect(server.sent).toHaveLength(2);
  expect(server.sent[1].body).toEqual(server.sent[0].body);

  // Kembali ke Dana virtual: jumlah yang sudah dikirim tidak tertinggal di isiannya.
  await pressBack();
  expect(await screen.findByLabelText('Jumlah uang virtual')).toHaveDisplayValue('');
});

test('sambungan putus saat mengirim: app memeriksa hasilnya dan tidak mengirim lagi', async () => {
  const server = fakeServer({
    reads: { '/cash': cashOf('5000000.00'), '/transfers': { data: [] } },
    writes: [new TypeError('Network request failed')],
  });
  const user = userEvent.setup();
  await renderInApp(<FundsFlow />);
  await screen.findByText('Bisa ditarik Rp5.000.000,00');
  await review(user, '100000');

  await agreeAndSend(user);

  expect(await screen.findByText('Memastikan hasil transfer')).toBeOnTheScreen();
  expect(await screen.findByRole('button', { name: 'Periksa status sekarang' })).toBeOnTheScreen();
  expect(server.sent).toHaveLength(1);
  const checks = globalThis.fetch.mock.calls.filter(([url]) => String(url).includes(`/requests/${server.sent[0].key}`));
  expect(checks.length).toBeGreaterThan(0);
});

test('kirim ulang yang ditolak tetap belum pasti; kuncinya sama, dan catatannya baru lepas atas permintaan pengguna', async () => {
  jest.useFakeTimers();
  try {
    const server = fakeServer({
      reads: { '/cash': cashOf('5000000.00'), '/transfers': { data: [] } },
      writes: [new TypeError('Network request failed'), { status: 503, body: { error: { code: 'DATABASE_BUSY', message: 'busy' } } }],
    });
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await renderInApp(<FundsFlow />);
    await screen.findByText('Bisa ditarik Rp5.000.000,00');
    await review(user, '100000');
    await agreeAndSend(user);
    await screen.findByText('Memastikan hasil transfer');
    for (let check = 0; check < 3; check += 1) await act(async () => jest.advanceTimersByTimeAsync(5000)); // belum ada hasilnya

    await user.press(screen.getByRole('button', { name: 'Kirim ulang permintaan yang sama' }));
    expect(alert).toHaveBeenLastCalledWith('Hasil belum pasti', expect.any(String));
    expect(screen.getByText('Memastikan hasil transfer')).toBeOnTheScreen();
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]).toEqual(server.sent[0]);
    expect((await loadPendingTransfer(userId)).idempotencyKey).toBe(server.sent[0].key);

    await user.press(screen.getByRole('button', { name: 'Lepaskan catatan' }));
    await act(async () => alert.mock.lastCall[2].at(-1).onPress());
    expect(await loadPendingTransfer(userId)).toBeNull();
    expect(await screen.findByLabelText('Jumlah uang virtual')).toBeEnabled();
    expect(server.sent).toHaveLength(2);
  } finally {
    jest.useRealTimers();
  }
});

test('run yang berganti saat Tinjau terbuka menggugurkan persetujuan', async () => {
  fakeServer({ reads: { '/cash': cashOf('5000000.00'), '/transfers': { data: [] } } });
  const user = userEvent.setup();
  await renderInApp(<FundsFlow />);
  await screen.findByText('Bisa ditarik Rp5.000.000,00');
  await review(user, '100000');
  await user.press(await screen.findByRole('checkbox', { ...AGREE, disabled: false }));
  expect(screen.getByRole('button', SEND)).toBeEnabled();
  await act(async () => useAccountStore.setState({ activePaperRunId: 12, activeRunNumber: 2 }));
  expect(screen.getByRole('checkbox', AGREE)).not.toBeChecked();
  expect(screen.getByRole('button', SEND)).toBeDisabled();
});
