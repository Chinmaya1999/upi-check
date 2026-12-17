import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Alert, AppState, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ThemeProvider, useTheme } from './src/theme';
import { StoreProvider } from './src/data/store';
import { clearProfile, loadProfile, unlock, type Profile } from './src/data/session';
import { clearToken, getToken, logout, onSessionExpired } from './src/data/api';
import { setAvatarLocal } from './src/data/avatar';
import { TabBar } from './src/navigation/TabBar';
import { SplashScreen } from './src/screens/SplashScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { PlanProvider, usePlan } from './src/data/plan';
import { PlusNav, type PlusFeature } from './src/components/Plus';
import { ReportsScreen } from './src/screens/ReportsScreen';
import { PlannerScreen, type Page as PlanPage } from './src/screens/PlannerScreen';
import { ToolsScreen } from './src/screens/ToolsScreen';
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

const Tab = createBottomTabNavigator();
const EmptyScreen = () => null;

function Main({ profile, setProfile, signOut }: { profile: Profile; setProfile: (p: Profile) => void; signOut: () => void }) {
  const { colors, isDark } = useTheme();
  const [adding, setAdding] = useState(false);
  const { syncDevice, ready, txns } = useStore();
  // First launch after install: analyse the whole SMS history and show it. Existing users (already have data) skip it.
  const [intro, setIntro] = useState<'check' | 'show' | 'hide'>('check');
  const [history, setHistory] = useState(false);
  const [planner, setPlanner] = useState<PlanPage | null>(null);
  const [report, setReport] = useState(false);
  const openPlus = useCallback((f: PlusFeature) => (f === 'report' ? setReport(true) : setPlanner(f)), []);
  // Signed in now: load this account's Plus status.
  const { refresh: refreshPlan } = usePlan();
  useEffect(() => { refreshPlan().catch(() => {}); }, [refreshPlan]);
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
    <PlusNav.Provider value={openPlus}>
    <Animated.View style={[{ flex: 1, backgroundColor: colors.bg }, fadeS]}>
      <NavigationContainer theme={{ ...(isDark ? DarkTheme : DefaultTheme), colors: { ...(isDark ? DarkTheme : DefaultTheme).colors, background: colors.bg, card: colors.card, text: colors.text, border: colors.border, primary: colors.brand } }}>
        <Tab.Navigator tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, animation: 'shift' }}>
          <Tab.Screen name="Home">{({ navigation }) => <HomeScreen profile={profile} onAdd={() => setAdding(true)} onSeeAll={() => navigation.navigate('Transactions')} onProfile={() => navigation.navigate('Profile')} onBudgets={() => navigation.navigate('Budgets')} onReports={() => navigation.navigate('Analytics')} onPlanner={(page) => setPlanner(page ?? 'overview')} />}</Tab.Screen>
          <Tab.Screen name="Transactions" component={TransactionsScreen} />
          <Tab.Screen name="Add" component={EmptyScreen} listeners={{ tabPress: (e) => { e.preventDefault(); setAdding(true); } }} />
          <Tab.Screen name="Analytics">{() => <DailyScreen onHistory={() => setHistory(true)} />}</Tab.Screen>
          <Tab.Screen name="Tools">{({ navigation }) => <ToolsScreen onPlanner={setPlanner} onBudgets={() => navigation.navigate('Budgets')} onReports={() => navigation.navigate('Analytics')} onHistory={() => setHistory(true)} />}</Tab.Screen>
          <Tab.Screen name="Profile">{({ navigation }) => <ProfileScreen profile={profile} onProfile={setProfile} onSignOut={signOut} onBack={() => navigation.navigate('Home')} />}</Tab.Screen>
          <Tab.Screen name="Budgets" component={BudgetsScreen} />
        </Tab.Navigator>
      </NavigationContainer>
      <AddTransactionModal visible={adding} onClose={() => setAdding(false)} />
      <HistoryScreen visible={history} onClose={() => setHistory(false)} />
      <PlannerScreen start={planner} onClose={() => setPlanner(null)} />
      <ReportsScreen visible={report} onClose={() => setReport(false)} />
    </Animated.View>
    </PlusNav.Provider>
  );
}

function Locked({ onUnlock, onSignOut }: { onUnlock: () => void; onSignOut: () => void }) {
  const { colors } = useTheme();
  const { reset } = useStore();
  const attempt = useCallback(async () => { if (await unlock().catch(() => false)) onUnlock(); }, [onUnlock]);
  // The way out when the phone's fingerprint or screen lock no longer works: erase, then log in again.
  const leave = () => Alert.alert('Sign out?', 'This erases the data on this phone, including goals, bills and debts, and anything not yet backed up.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: async () => {
      try {
        await logout().catch(() => {});
        await clearToken(); setAvatarLocal(null); await reset(); await clearProfile(); onSignOut();
      } catch (e) { Alert.alert('Could not sign out', (e as Error).message); }
    } },
  ]);
  useEffect(() => { attempt(); }, [attempt]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
      <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>PaisaDuniya is locked</Text>
      <View style={{ width: '100%', gap: 10 }}><Button title="Unlock" onPress={attempt} /><Button title="Sign out" variant="ghost" onPress={leave} /></View>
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

  const { refresh: refreshPlan } = usePlan();
  useEffect(() => {
    (async () => { const p = await loadProfile(); setNeedsLogin(!!p && !(await getToken())); if (!p?.biometricLock) setLocked(false); setProfile(p); })();
  }, []);
  // The server ended the session (signed out everywhere, password reset): ask for the password again.
  useEffect(() => onSessionExpired(() => { setNeedsLogin(true); refreshPlan().catch(() => {}); }), [refreshPlan]);
  const signOut = useCallback(() => { setProfile(null); setNeedsLogin(false); setLocked(false); refreshPlan().catch(() => {}); }, [refreshPlan]);
  // Switching the lock on from Profile must not lock the screen the user is already on.
  const updateProfile = useCallback((p: Profile) => { setLocked(false); setProfile(p); }, []);
  const done = useCallback(() => setSplash(false), []);
  // Re-lock when the app has been in the background for more than 30 seconds.
  const leftAt = useRef(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') leftAt.current = Date.now();
      else if (st === 'active') {
        if (leftAt.current && Date.now() - leftAt.current > 30_000) setLocked(true);
        leftAt.current = 0;
      }
    });
    return () => sub.remove();
  }, []);

  let body: React.ReactNode;
  if (splash || profile === undefined) body = <SplashScreen onDone={done} />;
  else if (!profile || needsLogin) body = <OnboardingScreen startAtForm={needsLogin} onDone={(p) => { setProfile(p); setNeedsLogin(false); setLocked(false); }} />;
  else if (profile.biometricLock && locked) body = <Locked onUnlock={() => setLocked(false)} onSignOut={signOut} />;
  else body = <Main profile={profile} setProfile={updateProfile} signOut={signOut} />;

  return (
    <View style={{ flex: 1, backgroundColor: splash ? '#0A0A0C' : colors.bg }}>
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
          <StoreProvider><PlanProvider>
            <Root />
          </PlanProvider></StoreProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
