import { StatusBar } from 'expo-status-bar';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ThemeCircle from './src/components/atoms/ThemeCircle';
import ErrorBoundary from './src/components/molecules/ErrorBoundary';
import RootNavigator from './src/navigation/RootNavigator';
import { AppQueryProvider } from './src/query/AppQueryProvider';
import { usePreferencesStore } from './src/store/usePreferencesStore';
import { ThemeProvider, useTheme } from './src/theme';
import { rememberPress } from './src/utils/pressPoint';

// Sebelum layar pertama digambar, supaya app tidak sempat tampil dengan tema atau bahasa lain.
usePreferencesStore.getState().restoreDisplay();

/** Navigasi dan status bar mengikuti tema; `key` tidak dipakai, jadi layar dan isiannya tetap saat tema berganti. */
function ThemedApp() {
  const { scheme, colors } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <>
      <NavigationContainer
        theme={{
          ...base,
          colors: {
            primary: colors.primaryInk,
            background: colors.bg,
            card: colors.panel,
            text: colors.ink,
            border: colors.line,
            notification: colors.orange,
          },
        }}
      >
        <RootNavigator />
      </NavigationContainer>
      <ThemeCircle />
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
    </>
  );
}

/**
 * Root app: satu akar gestur, satu cache data server, satu NavigationContainer (guide v1.3 §6.1).
 * @returns {JSX.Element}
 */
export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }} onTouchStart={rememberPress}>
      <SafeAreaProvider>
        <AppQueryProvider>
          <ThemeProvider>
            <ErrorBoundary>
              <ThemedApp />
            </ErrorBoundary>
          </ThemeProvider>
        </AppQueryProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
