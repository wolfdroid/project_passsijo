/** Daftar: nama pengguna dirapikan seperti di server, persetujuan wajib, dan penolakan server tampil di isiannya. */
import { screen, userEvent } from '@testing-library/react-native';
import RegisterScreen from '../../src/screens/RegisterScreen';
import { fakeServer } from './support/fakeServer';
import { renderInApp } from './support/renderInApp';

afterEach(() => jest.restoreAllMocks());

test('huruf besar dan spasi dirapikan saat diketik; tanpa persetujuan tidak ada yang dikirim', async () => {
  const refusal = { error: { code: 'VALIDATION_FAILED', details: [{ location: 'body', field: 'email', issue: 'INVALID_FORMAT' }] } };
  const server = fakeServer({ reads: {}, writes: [{ status: 400, body: refusal }] });
  const navigation = { goBack: jest.fn(), navigate: jest.fn(), replace: jest.fn() };
  const user = userEvent.setup();
  await renderInApp(<RegisterScreen navigation={navigation} />);
  await user.type(screen.getByLabelText('Nama pengguna'), 'Budi.S ');
  expect(screen.getByLabelText('Nama pengguna')).toHaveDisplayValue('budi.s');
  await user.type(screen.getByLabelText('Email'), 'a..b@contoh.id');
  await user.type(screen.getByLabelText('Sandi'), 'Rahasia-Panjang1');
  expect(screen.getByRole('button', { name: 'Daftar' })).toBeDisabled();

  await user.press(screen.getByRole('button', { name: 'Kebijakan privasi' }));
  expect(navigation.navigate).toHaveBeenCalledWith('LegalText', { name: 'privacy' });
  await user.press(screen.getByRole('checkbox'));
  await user.press(screen.getByRole('button', { name: 'Daftar' }));

  expect(await screen.findByText('Periksa lagi alamat email Anda')).toBeOnTheScreen();
  expect(server.sent[0].body.username).toBe('budi.s');
});
