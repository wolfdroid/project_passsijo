/** "Posisi Anda" di Detail saham ikut tertutup bersama saldo; lot dan harga rata-rata tetap terbaca. */
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { screen, userEvent } from '@testing-library/react-native';
import PositionSummary from '../../src/components/molecules/PositionSummary';
import { useBalanceVisibility } from '../../src/hooks/useBalanceVisibility';
import { usePreferencesStore } from '../../src/store/usePreferencesStore';
import { fakeServer } from './support/fakeServer';
import { renderInApp } from './support/renderInApp';

const position = { totalQuantity: 200, sellableQuantity: 200, averageCost: '5000.00' };
const holding = { marketValue: '1100000.00', unrealizedProfitLoss: '100000.00' };

const Stack = createNativeStackNavigator();
function LabCard() {
  const { hidden, toggle } = useBalanceVisibility();
  return <PositionSummary position={position} holding={holding} hidden={hidden} onToggleHidden={toggle} />;
}

test('nilai dan laba/rugi posisi mulai tertutup, dan terbuka dengan tombol mata', async () => {
  const user = userEvent.setup();
  const server = fakeServer({ reads: {}, writes: [{ status: 200, body: { hideBalances: false } }] });
  await renderInApp(
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="Stock" component={LabCard} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
  expect(screen.getAllByText('Rp•••••••')).toHaveLength(2);
  expect(screen.queryByText(/1\.100\.000|100\.000/)).toBeNull();
  expect(screen.queryByLabelText(/1\.100\.000|100\.000/)).toBeNull();
  expect(screen.getAllByLabelText(/: Saldo disembunyikan$/)).toHaveLength(2);
  expect(screen.getByLabelText(/5\.000/)).toBeOnTheScreen();

  await user.press(screen.getByLabelText('Tampilkan saldo'));
  expect(screen.getByText('Rp1.100.000,00')).toBeOnTheScreen();
  expect(screen.getByText('+Rp100.000,00')).toBeOnTheScreen();
  expect(server.sent.map(({ path, body }) => [path, body])).toEqual([['/me/preferences', { hideBalances: false }]]);
  expect(usePreferencesStore.getState().hideBalances).toBe(false);
});
