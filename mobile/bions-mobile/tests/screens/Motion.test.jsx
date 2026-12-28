/** Gerakan yang membawa arti: titik asal layar, arah pindah, dan tanda yang bergeser. Tanpa gerakan bila pengguna memintanya. */
import { StyleSheet, Text } from 'react-native';
import { act, render, renderHook, screen, userEvent } from '@testing-library/react-native';
import AppText from '../../src/components/atoms/AppText';
import ChangeMark from '../../src/components/atoms/ChangeMark';
import Dimmed from '../../src/components/atoms/Dimmed';
import Loading from '../../src/components/atoms/Loading';
import PressFace from '../../src/components/atoms/PressFace';
import ThemeCircle from '../../src/components/atoms/ThemeCircle';
import PostPicture from '../../src/components/molecules/PostPicture';
import RunningLine from '../../src/components/molecules/RunningLine';
import SegmentedControl from '../../src/components/molecules/SegmentedControl';
import SessionIntro from '../../src/components/molecules/SessionIntro';
import StockSummary from '../../src/components/molecules/StockSummary';
import { useWay } from '../../src/hooks/useWay';
import { texts } from '../../src/i18n/texts';
import GrowScreen from '../../src/navigation/GrowScreen';
import { usePreferencesStore } from '../../src/store/usePreferencesStore';
import { useLanguage } from '../../src/theme';
import { palettes } from '../../src/theme/colors';
import { rememberPress } from '../../src/utils/pressPoint';
import { renderInApp } from './support/renderInApp';

// Versi tiruan library ini meneruskan gaya gerakannya, jadi bisa diperiksa.
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));
let mockReduced = false;
jest.mock('../../src/hooks/useReduceMotion', () => ({ useReduceMotion: () => mockReduced }));
jest.mock('../../src/hooks/useCommunityData', () => ({ usePostPicture: () => ({ data: 'file:///gambar.png', error: null, isLoading: false }) }));

const styleAround = (text) => StyleSheet.flatten(screen.getByText(text).parent.props.style);

afterEach(() => {
  mockReduced = false;
  jest.restoreAllMocks();
});

test('layar membesar dari titik yang ditekan; tanpa sentuhan baru, dari tengah', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(5000);
  rememberPress({ nativeEvent: { pageX: 40, pageY: 600 } });
  const view = await renderInApp(<GrowScreen><Text>Detail</Text></GrowScreen>);
  expect(styleAround('Detail')).toMatchObject({ transformOrigin: [40, 600, 0], animationName: { from: { transform: [{ scale: 0.9 }] } } });
  // Bingkai pertama memakai keadaan awal, supaya layar yang sudah jadi tidak sempat berkedip.
  expect(styleAround('Detail')).toMatchObject({ transform: [{ scale: 0.9 }], animationFillMode: 'forwards' });
  await view.unmount();
  now.mockReturnValue(6000);
  await renderInApp(<GrowScreen><Text>Detail</Text></GrowScreen>);
  expect(styleAround('Detail').transformOrigin).toBeUndefined();
});

test('pengguna yang mengurangi gerakan melihat isinya langsung', async () => {
  mockReduced = true;
  await renderInApp(
    <GrowScreen>
      <Text>Detail</Text>
      <Loading><Text>Memuat</Text></Loading>
    </GrowScreen>,
  );
  expect(styleAround('Detail').animationName).toBeUndefined();
  expect(screen.getByText('Memuat').parent.props.exiting).toBeUndefined();
});

test('arah: maju dari kanan, mundur dari kiri, dan diam selama belum pindah', async () => {
  const { result, rerender } = await renderHook(({ index }) => useWay(index), { initialProps: { index: 0 } });
  expect(result.current).toBeNull();
  await rerender({ index: 2 });
  expect(result.current).toBe('next');
  await rerender({ index: 1 });
  expect(result.current).toBe('prev');
});

test('latar segmen berada di pilihan yang aktif setelah ukurannya diketahui', async () => {
  const items = [{ key: 'a', label: 'Satu' }, { key: 'b', label: 'Dua' }];
  await renderInApp(<SegmentedControl label="Pilihan" items={items} value="b" onChange={() => {}} />);
  const isPainted = () => StyleSheet.flatten(screen.getByRole('radio', { name: 'Dua' }).props.style).backgroundColor !== undefined;
  expect(isPainted()).toBe(true);
  await act(async () => {
    screen.getByRole('radio', { name: 'Dua' }).props.onLayout({ nativeEvent: { layout: { x: 104, y: 4, width: 100, height: 40 } } });
  });
  expect(isPainted()).toBe(false);
  expect(StyleSheet.flatten(screen.getByLabelText('Pilihan').children[0].props.style)).toMatchObject({
    width: 100,
    transform: [{ translateX: 104 }, { translateY: 4 }],
  });
});

test('tombol tetap menjalankan aksinya, dan tidak saat dimatikan', async () => {
  const onPress = jest.fn();
  const user = userEvent.setup();
  const view = await renderInApp(<PressFace accessibilityRole="button" onPress={onPress}><Text>Kirim</Text></PressFace>);
  await user.press(screen.getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
  await view.unmount();
  await renderInApp(<PressFace accessibilityRole="button" disabled onPress={onPress}><Text>Kirim</Text></PressFace>);
  await user.press(screen.getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('harga yang masih dimuat tampil sebagai kerangka; "Belum tersedia" hanya bila memang tidak ada', async () => {
  const summary = (isLoading) => (
    <StockSummary symbol="BNSA" name="Bank" session={null} lastPrice={null} change={null} observedAt={null} isLoading={isLoading} isOld={false} />
  );
  const view = await renderInApp(summary(true));
  expect(screen.queryByText('Belum tersedia')).toBeNull();
  expect(screen.getByLabelText('Memuat…')).toBeTruthy();
  await view.unmount();
  await renderInApp(summary(false));
  expect(screen.getByText('Belum tersedia')).toBeTruthy();
  expect(screen.queryByLabelText('Memuat…')).toBeNull();
});

test('bahasa diganti: tulisan yang berganti memudar masuk, yang sama (uang) tidak berkedip', async () => {
  function Sample() {
    useLanguage();
    return <><AppText>{texts.displayLanguage}</AppText><AppText>Rp5.000,00</AppText></>;
  }
  const fadeOf = (text) => screen.getByText(text).props.entering;
  const choose = (languageCode) => act(() => usePreferencesStore.getState().saveDisplay({ languageCode }));
  await renderInApp(<Sample />);
  const before = texts.displayLanguage;
  expect(fadeOf(before)).toBeUndefined();
  await choose('en');
  expect(texts.displayLanguage).not.toBe(before);
  expect(fadeOf(texts.displayLanguage)).toBeDefined();
  expect(fadeOf('Rp5.000,00')).toBeUndefined();
  mockReduced = true;
  await choose('id');
  expect(fadeOf(before)).toBeUndefined();
});

test('tanda di samping nilai: hanya saat nilainya benar-benar berganti', async () => {
  const { rerender, toJSON } = await render(<ChangeMark value="5000.00" />);
  const markAfter = async (props) => {
    await rerender(<ChangeMark {...props} />);
    return toJSON();
  };
  expect(toJSON()).toBeNull(); // nilai pertama
  expect(await markAfter({ value: '5000.00' })).toBeNull();
  expect(await markAfter({ value: '5025.00', paused: true })).toBeNull(); // data lama
  expect(await markAfter({ value: null })).toBeNull();
  const mark = await markAfter({ value: '5025.00' });
  expect(StyleSheet.flatten(mark.props.style)).toMatchObject({ opacity: 0, animationName: { from: { opacity: 1 } } });
  mockReduced = true;
  expect(await markAfter({ value: '5050.00' })).toBeNull();
});

test('pita berjalan: hanya bila tidak muat, dengan tombol berhenti; salinannya tidak dibacakan', async () => {
  const measure = (node, width) => {
    let owner = node;
    while (!owner.props.onLayout) owner = owner.parent;
    return act(async () => owner.props.onLayout({ nativeEvent: { layout: { width } } }));
  };
  const show = async (lineWidth) => {
    const view = await renderInApp(<RunningLine label="Pantauan"><Text>BNSA</Text></RunningLine>);
    await measure(screen.getByText('BNSA'), lineWidth);
    await measure(screen.getByLabelText('Pantauan').parent, 390);
    return view;
  };
  const copies = () => screen.getAllByText('BNSA', { includeHiddenElements: true }).length;

  let view = await show(300);
  expect([copies(), screen.queryByRole('button')]).toEqual([1, null]);
  await view.unmount();

  view = await show(900);
  expect([copies(), screen.getAllByText('BNSA').length]).toEqual([2, 1]);
  await userEvent.setup().press(screen.getByRole('button', { name: texts.watchStripPause }));
  expect(screen.getByRole('button', { name: texts.watchStripRun })).toBeTruthy();
  await view.unmount();

  mockReduced = true;
  await show(900);
  expect([copies(), screen.queryByRole('button')]).toEqual([1, null]);
});

test('pembuka: "Lewati animasi" hanya menyembunyikan gambarnya, pemeriksaannya tetap berjalan', async () => {
  await renderInApp(<SessionIntro />);
  expect(screen.getByTestId('session-intro-mark')).toBeTruthy();
  await userEvent.setup().press(screen.getByRole('button', { name: texts.introSkip }));
  expect(screen.queryByTestId('session-intro-mark')).toBeNull();
  expect(screen.getByText(texts.loading)).toBeTruthy();
  expect(screen.getByRole('button', { name: texts.introWaiting })).toBeDisabled();
});

test('tema baru terbuka dari titik yang ditekan, lalu lingkarannya dilepas; tanpa sentuhan, langsung', async () => {
  const choose = (theme) => act(() => usePreferencesStore.getState().saveDisplay({ theme }));
  const { toJSON } = await renderInApp(<ThemeCircle />);
  const circle = () => JSON.stringify(toJSON()).includes('animationName');
  await choose('LIGHT');
  rememberPress({ nativeEvent: { pageX: 40, pageY: 600 } });
  await choose('DARK');
  expect(circle()).toBe(true);
  expect(JSON.stringify(toJSON())).toContain(palettes.light.bg); // warna tema lama, dengan lubang yang membesar
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  expect(circle()).toBe(false);
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000);
  await choose('LIGHT');
  expect(circle()).toBe(false);
});

test('isi lama yang sedang diganti meredup dan tidak bisa ditekan', async () => {
  await renderInApp(<Dimmed isBusy><Text>Lama</Text></Dimmed>);
  expect(styleAround('Lama').opacity).toBe(0.6);
  expect(screen.getByText('Lama').parent.props.pointerEvents).toBe('none');
});

test('gambar postingan memudar masuk setelah termuat', async () => {
  await renderInApp(<PostPicture postId={1} picture={{ status: 'CLEAN' }} authorName="Budi" />);
  const image = () => screen.getByLabelText(texts.postPictureAlt('Budi')).children[0];
  const opacity = () => StyleSheet.flatten(image().props.style).opacity;
  expect(opacity()).toBe(0);
  await act(async () => image().props.onLoad({ nativeEvent: { source: { width: 4, height: 3 } } }));
  expect(opacity()).toBe(1);
});
