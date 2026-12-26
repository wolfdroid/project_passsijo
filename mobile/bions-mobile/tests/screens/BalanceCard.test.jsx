/** Guide v1.3 S7.02: saldo yang disembunyikan tidak boleh tersisa di layar maupun di teks pembaca layar. */
import { useState } from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import EquityCard from '../../src/components/molecules/EquityCard';
import { renderInApp } from './support/renderInApp';

const balance = {
  cash: { buyingPower: '4100000.00', reservedForBuyOrders: '300000.00' },
  performance: {
    totalEquity: '12500000.00',
    settledCash: '4400000.00',
    marketValue: '8100000.00',
    netContributions: '10000000.00',
    netProfitLoss: '2500000.00',
    realizedProfitLoss: '750000.00',
    valuationComplete: true,
    asOf: '2026-12-23T04:00:00.000Z',
  },
};

/** Seperti Beranda: kartunya tidak menyimpan sendiri apakah saldo terbuka. */
function LabCard() {
  const [hidden, setHidden] = useState(false);
  return (
    <EquityCard
      balance={balance}
      error={null}
      isLoading={false}
      hidden={hidden}
      onToggleHidden={() => setHidden((value) => !value)}
      onRetry={() => {}}
      onAddFunds={() => {}}
      onExplore={() => {}}
    />
  );
}

test('menyembunyikan saldo menghapus semua angka rupiah dari layar dan pembaca layar', async () => {
  const user = userEvent.setup();
  await renderInApp(<LabCard />);
  expect(screen.getByText('Rp12.500.000,00')).toBeOnTheScreen();

  await user.press(screen.getByLabelText('Sembunyikan saldo'));

  expect(screen.queryByText('Rp12.500.000,00')).toBeNull();
  expect(screen.queryAllByText(/Rp[\d.]/)).toHaveLength(0);
  expect(screen.queryAllByLabelText(/\d\.\d{3}/)).toHaveLength(0);
  expect(screen.getAllByText('Rp•••••••').length).toBeGreaterThan(0);
  expect(screen.getAllByLabelText('Saldo disembunyikan').length).toBeGreaterThan(0);

  await user.press(screen.getByLabelText('Tampilkan saldo'));
  expect(screen.getByText('Rp12.500.000,00')).toBeOnTheScreen();
});
