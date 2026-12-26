/** Nama pengguna dan email tertutup sampai diminta, dan tertutup lagi dengan sendirinya. */
import { AppState } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import MaskedValue from '../../src/components/molecules/MaskedValue';
import { maskEmail, maskUsername } from '../../src/utils/credentialMask';
import { renderInApp } from './support/renderInApp';

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('topengnya sama dengan web', () => {
  expect(maskUsername('raka_demo')).toBe('ra***o');
  expect(maskUsername('edo')).toBe('e***');
  expect(maskUsername(null)).toBe('');
  expect(maskEmail('raka.demo@example.test')).toBe('r***@e***.test');
  expect(maskEmail('bukan-alamat')).toBe('b***');
  expect(maskEmail(undefined)).toBe('');
});

test('tertutup dulu, terbuka saat diminta, lalu tertutup lagi setelah 30 detik', async () => {
  await renderInApp(<MaskedValue value="raka_demo" mask={maskUsername} label="Nama pengguna" />);
  expect(screen.getByText('ra***o')).toBeOnTheScreen();
  expect(screen.queryByText('raka_demo')).toBeNull();

  jest.useFakeTimers();
  await fireEvent.press(screen.getByLabelText('Tampilkan Nama pengguna'));
  expect(screen.getByText('raka_demo')).toBeOnTheScreen();

  await act(async () => jest.advanceTimersByTime(30_000));
  expect(screen.queryByText('raka_demo')).toBeNull();
});

test('tertutup lagi saat app ditinggalkan', async () => {
  const listeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.push(listener);
    return { remove: () => {} };
  });
  await renderInApp(<MaskedValue value="raka_demo" mask={maskUsername} label="Nama pengguna" />);
  await fireEvent.press(screen.getByLabelText('Tampilkan Nama pengguna'));
  expect(screen.getByText('raka_demo')).toBeOnTheScreen();

  await act(async () => listeners.forEach((listener) => listener('background')));
  expect(screen.queryByText('raka_demo')).toBeNull();
});
