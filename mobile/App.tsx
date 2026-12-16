import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ThemeProvider, useTheme } from './src/theme';
import { StoreProvider } from './src/data/store';
import { loadProfile, unlock, type Profile } from './src/data/session';
import { getToken } from './src/data/api';
import { TabBar } from './src/navigation/TabBar';
import { SplashScreen } from './src/screens/SplashScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { TransactionsScreen } from './src/screens/TransactionsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { DailyScreen } from './src/screens/DailyScreen';
import { BudgetsScreen } from './src/screens/BudgetsScreen';
import { AddTransactionModal } from './src/screens/AddTransactionModal';
import { Button } from './src/components/ui';
import { useStore } from './src/data/store';
import { hasSmsPermission, inboxAvailable } from './src/data/inbox';
import * as db from './src/data/db';
import { HistoryIntro } from './src/screens/HistoryIntro';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { SMS_ENABLED } from './src/config';
import { AppState } from 'react-native';

const Tab = createBottomTabNavigator();
const EmptyScreen = () => null;

function Main({ profile, setProfile, signOut }: { profile: Profile; setProfile: (p: Profile) => void; signOut: () => void }) {
  const { colors, isDark } = useTheme();
  const [adding, setAdding] = useState(false);
  const { syncDevice, ready, txns } = useStore();
  // First launch after install: analyse the whole SMS history and show it. Existing users (already have data) skip it.
  const [intro, setIntro] = useState<'check' | 'show' | 'hide'>('check');
  const [history, setHistory] = useState(false);
  useEffect(() => {
    if (!ready || intro !== 'check') return;
    (async () => {
      const done = (await db.getMeta('historyIntro')) === '1';
      if (done || !SMS_ENABLED || !inboxAvailable || txns.length) { if (!done) await db.setMeta('historyIntro', '1'); setIntro('hide'); }
      else setIntro('show');
    })().catch(() => setIntro('hide'));
  }, [ready, intro, txns.length]);
  // Quietly pull new SMS/notifications on launch and whenever the app returns to the foreground.
  useEffect(() => {
    const run = () => { if (intro !== 'hide') return; hasSmsPermission().then((ok) => { if (ok || !SMS_ENABLED) return syncDevice(); }).catch(() => {}); };
    run();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') run(); });
    return () => sub.remove();
  }, [syncDevice, intro]);
  // Soft cross-fade whenever the theme flips.
  const fade = useSharedValue(1);
  useEffect(() => { fade.value = 0.55; fade.value = withTiming(1, { duration: 350 }); }, [isDark, fade]);
  const fadeS = useAnimatedStyle(() => ({ opacity: fade.value }));

  if (intro === 'check') return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (intro === 'show') return <HistoryIntro onFinish={(open) => { setIntro('hide'); if (open) setHistory(true); }} />;
  return (
    <Animated.View style={[{ flex: 1, backgroundColor: colors.bg }, fadeS]}>
      <NavigationContainer theme={{ ...(isDark ? DarkTheme : DefaultTheme), colors: { ...(isDark ? DarkTheme : DefaultTheme).colors, background: colors.bg, card: colors.card, text: colors.text, border: colors.border, primary: colors.brand } }}>
        <Tab.Navigator tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, animation: 'shift' }}>
          <Tab.Screen name="Home">{({ navigation }) => <HomeScreen profile={profile} onAdd={() => setAdding(true)} onSeeAll={() => navigation.navigate('Transactions')} onProfile={() => navigation.navigate('Profile')} />}</Tab.Screen>
          <Tab.Screen name="Transactions" component={TransactionsScreen} />
          <Tab.Screen name="Add" component={EmptyScreen} listeners={{ tabPress: (e) => { e.preventDefault(); setAdding(true); } }} />
          <Tab.Screen name="Analytics">{() => <DailyScreen onHistory={() => setHistory(true)} />}</Tab.Screen>
          <Tab.Screen name="Profile">{({ navigation }) => <ProfileScreen profile={profile} onProfile={setProfile} onSignOut={signOut} onBudgets={() => navigation.navigate('Budgets')} />}</Tab.Screen>
          <Tab.Screen name="Budgets" component={BudgetsScreen} />
        </Tab.Navigator>
      </NavigationContainer>
      <AddTransactionModal visible={adding} onClose={() => setAdding(false)} />
      <HistoryScreen visible={history} onClose={() => setHistory(false)} />
    </Animated.View>
  );
}

function Locked({ onUnlock }: { onUnlock: () => void }) {
  const { colors } = useTheme();
  const attempt = useCallback(async () => { if (await unlock()) onUnlock(); }, [onUnlock]);
  useEffect(() => { attempt(); }, [attempt]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
      <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>PaisaDuniya is locked</Text>
      <View style={{ width: '100%' }}><Button title="Unlock" onPress={attempt} /></View>
    </View>
  );
}

function Root() {
  const { colors, isDark } = useTheme();
  const [splash, setSplash] = useState(true);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [locked, setLocked] = useState(true);
  // A profile without a server session (e.g. created before accounts existed) must log in once.
  const [needsLogin, setNeedsLogin] = useState(false);

  useEffect(() => {
    (async () => { const p = await loadProfile(); setNeedsLogin(!!p && !(await getToken())); setProfile(p); })();
  }, []);
  const done = useCallback(() => setSplash(false), []);
  // Re-lock when the app has been in the background for more than 30 seconds.
  const leftAt = useRef(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') leftAt.current = Date.now();
      else if (st === 'active' && leftAt.current && Date.now() - leftAt.current > 30_000) { setLocked(true); leftAt.current = 0; }
    });
    return () => sub.remove();
  }, []);

  let body: React.ReactNode;
  if (splash || profile === undefined) body = <SplashScreen onDone={done} />;
  else if (!profile || needsLogin) body = <OnboardingScreen startAtForm={needsLogin} onDone={(p) => { setProfile(p); setNeedsLogin(false); setLocked(false); }} />;
  else if (profile.biometricLock && locked) body = <Locked onUnlock={() => setLocked(false)} />;
  else body = <Main profile={profile} setProfile={setProfile} signOut={() => { setProfile(null); setLocked(false); }} />;

  return (
    <View style={{ flex: 1, backgroundColor: splash ? '#101827' : colors.bg }}>
      <StatusBar style={splash || isDark ? 'light' : 'dark'} />
      {body}
    </View>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <StoreProvider>
            <Root />
          </StoreProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
