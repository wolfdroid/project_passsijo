/** Android tidak boleh memotret saldo untuk pengalih aplikasi (uji S13). */
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { act, renderHook } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useBalanceVisibility } from '../../src/hooks/useBalanceVisibility';
import { usePrivacyGuard } from '../../src/hooks/usePrivacyGuard';
import { useScreenShield } from '../../src/hooks/useScreenShield';
import RootNavigator from '../../src/navigation/RootNavigator';
import { useAuthStore } from '../../src/store/useAuthStore';
import { usePreferencesStore } from '../../src/store/usePreferencesStore';
import { useUiStore } from '../../src/store/useUiStore';
import { renderInApp } from './support/renderInApp';

// Sama dengan paketnya: layar baru boleh dipotret lagi setelah semua kunci dilepas.
const mockKeys = new Set();
jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: async (key) => void mockKeys.add(key),
  allowScreenCaptureAsync: async (key) => void mockKeys.delete(key),
}));
// Yang diuji pembungkusnya di RootNavigator, bukan isi layarnya.
jest.mock('expo-notifications', () => ({ useLastNotificationResponse: () => null, AndroidImportance: {} }));
jest.mock('../../src/navigation/MainTabs', () => () => null);
jest.mock('../../src/screens/OrderDetailScreen', () => () => null);
jest.mock('../../src/screens/OrderResultScreen', () => () => null);
jest.mock('../../src/screens/HelpScreen', () => () => null);
const isBlocked = () => mockKeys.size > 0;
const Stack = createNativeStackNavigator();
const Money = () => void useBalanceVisibility() ?? null;
/** Satu layar yang menampilkan uang dan satu yang tidak, dengan guard app di atasnya. */
async function openMoney() {
  const nav = createNavigationContainerRef();
  await renderHook(() => usePrivacyGuard());
  await renderInApp(
    <NavigationContainer ref={nav}>
      <Stack.Navigator>
        <Stack.Screen name="Money" component={Money} />
        <Stack.Screen name="Other">{() => null}</Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>,
  );
  return nav;
}
const choose = (hideBalances) => act(() => usePreferencesStore.setState({ hideBalances, isHideKnown: true }));
const isCovered = () => useUiStore.getState().isCovered;
const appState = (next) => act(() => listeners.forEach((listener) => listener(next)));
const wait = (ms) => act(() => jest.advanceTimersByTime(ms));

let listeners;
beforeEach(() => {
  jest.useFakeTimers();
  mockKeys.clear();
  listeners = [];
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(AppState, 'addEventListener').mockImplementation((name, listener) => {
    if (name === 'change') listeners.push(listener);
    return { remove: () => {} };
  });
  usePreferencesStore.getState().reset();
  useUiStore.getState().setCovered(false);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('the shield is up while the balance is open, also while the app is away; coming back shows the choice again', async () => {
  const nav = await openMoney();
  expect(isBlocked()).toBe(false);
  await choose(false);
  expect(isBlocked()).toBe(true);
  await appState('background');
  expect(isCovered()).toBe(true);
  await wait(5000);
  expect(isBlocked()).toBe(true);
  await appState('active');
  expect(isCovered()).toBe(false);
  expect(usePreferencesStore.getState().hideBalances).toBe(false);

  await act(() => nav.navigate('Other'));
  await wait(5000);
  expect(isBlocked()).toBe(false); // halaman tanpa uang tetap bisa dipotret
  await act(() => nav.goBack());
  expect(isBlocked()).toBe(true);
});

test('closing the balance lifts the shield only after Android could take its picture', async () => {
  await openMoney();
  await choose(false);
  await choose(true);
  await wait(900);
  expect(isBlocked()).toBe(true);
  await wait(200);
  expect(isBlocked()).toBe(false);
});

test('opening the balance again at once keeps the shield', async () => {
  await openMoney();
  await choose(false);
  await choose(true);
  await choose(false);
  await wait(5000);
  expect(isBlocked()).toBe(true);
});

test('hiding the balance does not lift the shield of a screen that shows cash', async () => {
  await openMoney();
  const screen = await renderHook(({ focused }) => useScreenShield(focused), { initialProps: { focused: true } });
  await choose(false);
  await choose(true);
  await wait(5000);
  expect(isBlocked()).toBe(true);
  await screen.rerender({ focused: false });
  await wait(5000);
  expect(isBlocked()).toBe(false);
});

test('order detail and order result show held cash, so they are shielded; other screens are not', async () => {
  useAuthStore.setState({ status: 'signedIn', user: { userId: 7 }, restore: () => {} });
  const nav = createNavigationContainerRef();
  await renderInApp(<NavigationContainer ref={nav}><RootNavigator /></NavigationContainer>);
  for (const [name, params] of [['OrderDetail', { orderId: 5 }], ['OrderResult', {}]]) {
    await act(() => nav.navigate('Help'));
    await wait(5000);
    expect(isBlocked()).toBe(false);
    await act(() => nav.navigate(name, params));
    expect([name, isBlocked()]).toEqual([name, true]);
  }
});
