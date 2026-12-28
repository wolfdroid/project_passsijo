/** Catatan settle di Detail order harus sesuai sisinya: Beli tentang saham, Jual tentang uang. */
import { screen } from '@testing-library/react-native';
import OrderDetailCards from '../../src/components/molecules/OrderDetailCards';
import { renderInApp } from './support/renderInApp';

const fill = { fillId: 1, quantity: 100, settlement: { status: 'PENDING', dueAt: '2026-12-30T01:00:00.000Z', settledAt: null } };

test.each([
  ['BUY', /^Saham terisi sudah bisa dijual/, /^Uang hasil jual/],
  ['SELL', /^Uang hasil jual baru bisa dipakai/, /^Saham terisi/],
])('order %s menampilkan catatan settle sisinya saja', async (side, shown, hidden) => {
  const order = { side, limitPrice: '5425.00', quantity: 100, fills: [fill] };
  await renderInApp(<OrderDetailCards order={order} lotSize={100} timeline={[]} />);
  expect(screen.getByText(shown)).toBeOnTheScreen();
  expect(screen.queryByText(hidden)).toBeNull();
});
