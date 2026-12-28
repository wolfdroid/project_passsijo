/** "Posisi Anda" di Detail saham ikut tertutup bersama saldo; lot dan harga rata-rata tetap terbaca. */
import { screen, userEvent } from '@testing-library/react-native';
import PositionSummary from '../../src/components/molecules/PositionSummary';
import { useUiStore } from '../../src/store/useUiStore';
import { renderInApp } from './support/renderInApp';

const position = { totalQuantity: 200, sellableQuantity: 200, averageCost: '5000.00' };
const holding = { marketValue: '1100000.00', unrealizedProfitLoss: '100000.00' };

function LabCard() {
  const { balanceVisible, toggleBalance } = useUiStore();
  return <PositionSummary position={position} holding={holding} hidden={!balanceVisible} onToggleHidden={toggleBalance} />;
}

test('nilai dan laba/rugi posisi mulai tertutup, dan terbuka dengan tombol mata', async () => {
  const user = userEvent.setup();
  useUiStore.getState().hideBalance();
  await renderInApp(<LabCard />);
  expect(screen.getAllByText('Rp•••••••')).toHaveLength(2);
  expect(screen.queryByText(/1\.100\.000|100\.000/)).toBeNull();
  expect(screen.queryByLabelText(/1\.100\.000|100\.000/)).toBeNull();
  expect(screen.getAllByLabelText(/: Saldo disembunyikan$/)).toHaveLength(2);
  expect(screen.getByLabelText(/5\.000/)).toBeOnTheScreen();

  await user.press(screen.getByLabelText('Tampilkan saldo'));
  expect(screen.getByText('Rp1.100.000,00')).toBeOnTheScreen();
  expect(screen.getByText('+Rp100.000,00')).toBeOnTheScreen();
  expect(useUiStore.getState().balanceVisible).toBe(true); // yang menyalakan pelindung pengalih aplikasi
});
