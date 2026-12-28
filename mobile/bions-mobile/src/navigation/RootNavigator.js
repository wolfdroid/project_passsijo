import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import GrowScreen from './GrowScreen';
import MainTabs from './MainTabs';
import { texts } from '../i18n/texts';
import AssistantScreen from '../screens/AssistantScreen';
import ChangePasswordScreen from '../screens/ChangePasswordScreen';
import CommunityProfileScreen from '../screens/CommunityProfileScreen';
import ComposeScreen from '../screens/ComposeScreen';
import ConsentsScreen from '../screens/ConsentsScreen';
import DevicesScreen from '../screens/DevicesScreen';
import DocumentsScreen from '../screens/DocumentsScreen';
import FollowListScreen from '../screens/FollowListScreen';
import HelpScreen from '../screens/HelpScreen';
import NewSupportCaseScreen from '../screens/NewSupportCaseScreen';
import OnboardingConsentScreen from '../screens/OnboardingConsentScreen';
import OnboardingReadyScreen from '../screens/OnboardingReadyScreen';
import OnboardingRiskScreen from '../screens/OnboardingRiskScreen';
import PostDetailScreen from '../screens/PostDetailScreen';
import PublicProfileScreen from '../screens/PublicProfileScreen';
import RegisterScreen from '../screens/RegisterScreen';
import SettingsScreen from '../screens/SettingsScreen';
import SupportCaseScreen from '../screens/SupportCaseScreen';
import FundsResultScreen from '../screens/FundsResultScreen';
import FundsReviewScreen from '../screens/FundsReviewScreen';
import FundsScreen from '../screens/FundsScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import OrderDetailScreen from '../screens/OrderDetailScreen';
import OrderFormScreen from '../screens/OrderFormScreen';
import OrderResultScreen from '../screens/OrderResultScreen';
import ResearchDetailScreen from '../screens/ResearchDetailScreen';
import ReviewOrderScreen from '../screens/ReviewOrderScreen';
import LegalTextScreen from '../screens/LegalTextScreen';
import LoginScreen from '../screens/LoginScreen';
import StockDetailScreen from '../screens/StockDetailScreen';
import SessionScreen from '../screens/SessionScreen';
import VerifyCodeScreen from '../screens/VerifyCodeScreen';
import { useOrderNoticeTap } from '../hooks/useOrderNotices';
import { usePrivacyGuard } from '../hooks/usePrivacyGuard';
import { useScreenShield } from '../hooks/useScreenShield';
import { useAuthStore } from '../store/useAuthStore';
import { useLanguage } from '../theme';

const Stack = createNativeStackNavigator();

/** Di Android halaman asalnya harus tetap tergambar di bawah; kalau tidak, layar berkedip putih saat memudar. */
const GROWING = { animation: 'fade', presentation: Platform.OS === 'android' ? 'transparentModal' : 'card' };

function ShieldedScreen({ children }) {
  useScreenShield(useIsFocused());
  return children;
}

/**
 * Penjaga akses (guide §6.3): Auth stack bila belum masuk, layar utama bila sudah.
 * Header bawaan dimatikan: header dibuat oleh Screen supaya label Simulasi ada di atasnya (file v2).
 * Layar berikutnya masuk dari kanan dan keluar ke kanan saat kembali.
 * @returns {JSX.Element}
 */
export default function RootNavigator() {
  useLanguage();
  const status = useAuthStore((s) => s.status);
  const restore = useAuthStore((s) => s.restore);
  usePrivacyGuard();
  useOrderNoticeTap();

  useEffect(() => {
    restore();
  }, [restore]);

  if (status === 'checking' || status === 'restoreFailed') return <SessionScreen />;

  return (
    <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
      {status === 'signedIn' ? (
        <>
          <Stack.Screen name="Main" component={MainTabs} />
          {/* Yang dibuka dari baris, kartu, atau tombolnya membesar dari titik yang ditekan. */}
          <Stack.Group screenOptions={GROWING} screenLayout={({ children }) => <GrowScreen>{children}</GrowScreen>}>
            <Stack.Screen name="StockDetail" component={StockDetailScreen} />
            {/* getId: notifikasi order lain membuka layar baru, bukan mengganti isi detail yang sedang terbuka. */}
            <Stack.Screen
              name="OrderDetail"
              component={OrderDetailScreen}
              getId={({ params }) => String(params?.orderId)}
              // Menggantikan bungkus grupnya: detail order menampilkan dana yang ditahan.
              layout={({ children }) => <ShieldedScreen><GrowScreen>{children}</GrowScreen></ShieldedScreen>}
            />
            <Stack.Screen name="ResearchDetail" component={ResearchDetailScreen} />
            <Stack.Screen name="PostDetail" component={PostDetailScreen} />
            <Stack.Screen name="PublicProfile" component={PublicProfileScreen} />
            <Stack.Screen name="SupportCase" component={SupportCaseScreen} />
            <Stack.Screen name="Assistant" component={AssistantScreen} />
          </Stack.Group>
          {/* Jumlah yang sedang diisi atau dikirim di layar-layar ini tetap terlihat walau saldo disembunyikan. */}
          <Stack.Group screenLayout={({ children }) => <ShieldedScreen>{children}</ShieldedScreen>}>
            <Stack.Screen name="OrderForm" component={OrderFormScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="ReviewOrder" component={ReviewOrderScreen} />
            <Stack.Screen name="OrderResult" component={OrderResultScreen} options={{ gestureEnabled: false }} />
            <Stack.Screen name="Funds" component={FundsScreen} />
            <Stack.Screen name="FundsReview" component={FundsReviewScreen} />
            <Stack.Screen name="FundsResult" component={FundsResultScreen} options={{ gestureEnabled: false }} />
          </Stack.Group>
          <Stack.Screen name="Notifications" component={NotificationsScreen} />
          <Stack.Screen name="Compose" component={ComposeScreen} options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="CommunityProfile" component={CommunityProfileScreen} />
          <Stack.Screen name="FollowList" component={FollowListScreen} />
          <Stack.Screen name="Documents" component={DocumentsScreen} />
          <Stack.Screen name="Help" component={HelpScreen} />
          <Stack.Screen name="NewSupportCase" component={NewSupportCaseScreen} />
          <Stack.Screen name="Settings" component={SettingsScreen} />
          <Stack.Screen name="Devices" component={DevicesScreen} />
          <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
          <Stack.Screen name="Consents" component={ConsentsScreen} />
          <Stack.Screen name="LegalText" component={LegalTextScreen} />
          <Stack.Screen name="OnboardingConsent" component={OnboardingConsentScreen} />
          <Stack.Screen name="OnboardingRisk" component={OnboardingRiskScreen} />
          <Stack.Screen name="OnboardingReady" component={OnboardingReadyScreen} options={{ gestureEnabled: false }} />
        </>
      ) : (
        <>
          <Stack.Screen name="Login" component={LoginScreen} options={{ title: texts.appName }} />
          <Stack.Screen name="VerifyCode" component={VerifyCodeScreen} options={{ title: texts.verifyHeader }} />
          <Stack.Screen name="Register" component={RegisterScreen} />
          <Stack.Screen name="LegalText" component={LegalTextScreen} />
        </>
      )}
    </Stack.Navigator>
  );
}
