import React, { useEffect, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, Switch, Text, TextInput, View, type TextInputProps } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { space, radius } from '../theme';
import { Tap } from '../components/ui';
import { AppLogo } from '../components/AppLogo';
import { SpamHint } from '../components/SpamHint';
import { biometricsAvailable, saveProfile, validateContact, validateEmail, validatePhoneOptional, type Profile } from '../data/session';
import { setAvatarLocal } from '../data/avatar';
import * as api from '../data/api';
import { useStore } from '../data/store';

type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';
const RESEND_SEC = 45;

/** The auth screens are always dark and gold, matching the splash, whatever theme the app uses inside. */
const P = {
  bg: '#0A0A0C', card: 'rgba(255,255,255,0.07)', text: '#FFFFFF', textMuted: 'rgba(255,255,255,0.62)', border: 'rgba(255,255,255,0.14)',
  brand: '#D9B872', expense: '#F2766B', income: '#3CCB8F', warning: '#E8B14A', onBrand: '#17130A',
};

function Orb({ size, color, style, dx, dy, ms, reduce }: { size: number; color: string; style: object; dx: number; dy: number; ms: number; reduce: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => { if (!reduce) t.value = withRepeat(withSequence(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: ms, easing: Easing.inOut(Easing.sin) })), -1); }, [reduce, ms, t]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: dx * t.value }, { translateY: dy * t.value }, { scale: 1 + 0.2 * t.value }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style, a]} />;
}

/** Text box with a leading icon and a gold glow while focused. */
function FInput({ icon, bad, right, ...p }: TextInputProps & { icon: keyof typeof Ionicons.glyphMap; bad?: string; right?: React.ReactNode }) {
  const [focus, setFocus] = useState(false);
  const f = useSharedValue(0);
  useEffect(() => { f.value = withTiming(focus ? 1 : 0, { duration: 180 }); }, [focus, f]);
  const glow = useAnimatedStyle(() => ({ shadowOpacity: 0.45 * f.value, transform: [{ scale: 1 + 0.006 * f.value }] }));
  const color = bad ? P.expense : focus ? P.brand : P.border;
  return (
    <Animated.View style={[{ height: 56, borderRadius: 16, backgroundColor: focus ? 'rgba(217,184,114,0.07)' : P.card, borderWidth: 1.5, borderColor: color, flexDirection: 'row', alignItems: 'center', shadowColor: P.brand, shadowRadius: 14, shadowOffset: { width: 0, height: 0 } }, glow]}>
      <Ionicons name={icon} size={20} color={focus ? P.brand : P.textMuted} style={{ marginLeft: 16 }} />
      <TextInput {...p} placeholderTextColor="rgba(255,255,255,0.35)" selectionColor={P.brand} onFocus={(e) => { setFocus(true); p.onFocus?.(e); }} onBlur={(e) => { setFocus(false); p.onBlur?.(e); }}
        style={{ flex: 1, height: 56, paddingHorizontal: 12, color: P.text, fontSize: 16 }} />
      {right}
    </Animated.View>
  );
}

/** One-time-code box: big, centred, numeric; autofills from the SMS/clipboard suggestion where the OS offers it. */
function OtpInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <TextInput value={value} onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" placeholderTextColor="rgba(255,255,255,0.3)" selectionColor={P.brand}
      keyboardType="number-pad" maxLength={6} textContentType="oneTimeCode" autoComplete="one-time-code" accessibilityLabel="6-digit code" autoFocus
      style={{ backgroundColor: P.card, borderRadius: 18, height: 68, textAlign: 'center', color: P.text, fontSize: 30, fontWeight: '800', letterSpacing: 12,
        borderWidth: 1.5, borderColor: value.length === 6 ? P.brand : P.border }} />
  );
}

/** Gold call-to-action with a light sweep. */
function GoldButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const reduce = useReducedMotion();
  const x = useSharedValue(-1);
  useEffect(() => { if (!reduce && !disabled) x.value = withRepeat(withSequence(withDelay(1400, withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.quad) })), withTiming(-1, { duration: 0 })), -1); }, [reduce, disabled, x]);
  const sweep = useAnimatedStyle(() => ({ transform: [{ translateX: interpolate(x.value, [-1, 1], [-120, 380]) }, { skewX: '-20deg' }] }));
  return (
    <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={title}
      onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); onPress(); }}
      style={({ pressed }) => ({ opacity: disabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
      <LinearGradient colors={['#EBD7A6', '#D9B872', '#B38F4A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ height: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: P.brand, shadowOpacity: 0.5, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 10 }}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, width: 64, backgroundColor: 'rgba(255,255,255,0.35)' }, sweep]} />
        <Text style={{ color: P.onBrand, fontSize: 17, fontWeight: '800', letterSpacing: 0.2 }}>{title}</Text>
      </LinearGradient>
    </Pressable>
  );
}

/** Log in / Sign up switch with a sliding gold pill. */
function Segmented({ value, onChange }: { value: 'login' | 'register'; onChange: (m: 'login' | 'register') => void }) {
  const [w, setW] = useState(0);
  const p = useSharedValue(value === 'login' ? 0 : 1);
  useEffect(() => { p.value = withSpring(value === 'login' ? 0 : 1, { damping: 18, stiffness: 220 }); }, [value, p]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * (w / 2 - 4) }] }));
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', backgroundColor: P.card, borderRadius: 16, padding: 4, borderWidth: 1, borderColor: P.border }}>
      {w > 0 && <Animated.View style={[{ position: 'absolute', top: 4, left: 4, width: w / 2 - 4, bottom: 4, borderRadius: 12, backgroundColor: P.brand }, pill]} />}
      {([['login', 'Log in'], ['register', 'Sign up']] as const).map(([m, t]) => (
        <Pressable key={m} onPress={() => { if (m !== value) { Haptics.selectionAsync().catch(() => {}); onChange(m); } }} accessibilityRole="tab" accessibilityState={{ selected: value === m }} style={{ flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: value === m ? P.onBrand : P.textMuted, fontWeight: '800', fontSize: 15 }}>{t}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Four-step strength bar for a new password. */
function Strength({ pw }: { pw: string }) {
  if (!pw) return null;
  const score = (pw.length >= 8 ? 1 : 0) + (/[A-Z]/.test(pw) && /[a-z]/.test(pw) ? 1 : 0) + (/\d/.test(pw) ? 1 : 0) + (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12 ? 1 : 0);
  const col = ['#F2766B', '#F2766B', '#E8B14A', '#9BCB5A', '#3CCB8F'][score]!;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {[0, 1, 2, 3].map((i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < score ? col : 'rgba(255,255,255,0.12)' }} />)}
      <Text style={{ color: col, fontSize: 12, fontWeight: '700', width: 52, textAlign: 'right' }}>{['Weak', 'Weak', 'Fair', 'Good', 'Strong'][score]}</Text>
    </View>
  );
}

export function AuthForm({ initial, onDone }: { initial: 'login' | 'register'; onDone: (p: Profile) => void }) {
  const colors = P;
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const { signIn } = useStore();
  const one = useSharedValue(1);
  const [mode, setMode] = useState<Mode>(initial);
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [show, setShow] = useState(false);
  const [otp, setOtp] = useState('');
  const [bio, setBio] = useState(false);
  const [bioOk, setBioOk] = useState(false);
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState<Record<string, string | undefined>>({});
  useEffect(() => { biometricsAvailable().then((ok) => { setBioOk(ok); setBio(ok); }).catch(() => setBioOk(false)); }, []);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const go = (m: Mode) => { setMode(m); setErr({}); setFormErr(null); setOtp(''); };
  // Android back steps back through the form instead of closing the app.
  useEffect(() => {
    if (mode !== 'verify' && mode !== 'forgot' && mode !== 'reset') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { go(mode === 'verify' ? 'register' : 'login'); return true; });
    return () => sub.remove();
  }, [mode]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setFormErr(null);
    try { await fn(); } catch (ex) { setFormErr((ex as Error).message); } finally { setBusy(false); }
  };

  /** Signed in and backup restored, profile saved, then into the app. */
  const finish = async (r: api.AuthResult) => {
    await signIn(r);
    setAvatarLocal(r.user.avatar);
    const p: Profile = { name: r.user.name, contact: r.user.contact, email: r.user.email, phone: r.user.phone, biometricLock: bio && bioOk, createdAt: new Date().toISOString() };
    await saveProfile(p);
    onDone(p);
  };

  const doLogin = () => {
    const e = { login: validateContact(login) ?? undefined, password: password ? undefined : 'Enter your password' };
    setErr(e); if (e.login || e.password) return;
    run(async () => finish(await api.login(login.trim(), password)));
  };
  const doRegister = () => {
    const e = {
      name: name.trim().length < 2 ? 'Enter your name' : undefined,
      email: validateEmail(email) ?? undefined,
      phone: validatePhoneOptional(phone) ?? undefined,
      password: password.length < 8 ? 'Use at least 8 characters' : undefined,
    };
    setErr(e); if (Object.values(e).some(Boolean)) return;
    run(async () => { await api.registerStart(name.trim(), email.trim(), phone.trim(), password); setWait(RESEND_SEC); setNotice(null); go('verify'); });
  };
  const doVerify = () => {
    if (otp.length !== 6) { setErr({ otp: 'Enter the 6-digit code' }); return; }
    run(async () => finish(await api.registerVerify(email.trim(), otp)));
  };
  const doResend = () => run(async () => {
    await (mode === 'verify' ? api.registerResend(email.trim()) : api.forgotPassword(email.trim()));
    setWait(RESEND_SEC); setNotice('A new code is on its way.');
  });
  const doForgot = () => {
    const e = validateEmail(email); setErr({ email: e ?? undefined }); if (e) return;
    run(async () => { await api.forgotPassword(email.trim()); setWait(RESEND_SEC); setNotice(null); go('reset'); });
  };
  const doReset = () => {
    const e = { otp: otp.length === 6 ? undefined : 'Enter the 6-digit code', password: password.length < 8 ? 'Use at least 8 characters' : undefined, password2: password2 !== password ? 'Passwords don’t match' : undefined };
    setErr(e); if (e.otp || e.password || e.password2) return;
    run(async () => {
      await api.resetPassword(email.trim(), otp, password);
      setLogin(email.trim()); setPassword(''); setPassword2(''); go('login'); setNotice('Password updated. Log in with your new password.');
    });
  };


  const field = (label: string, node: React.ReactNode, e?: string, hint?: string) => (
    <View style={{ gap: 7 }}>
      <Text style={{ color: 'rgba(255,255,255,0.8)', fontWeight: '700', fontSize: 13.5, letterSpacing: 0.3 }}>{label}</Text>
      {node}
      {!!e && <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Ionicons name="alert-circle" size={14} color={P.expense} /><Text style={{ color: P.expense, fontSize: 13 }}>{e}</Text></View>}
      {!e && !!hint && <Text style={{ color: P.textMuted, fontSize: 12.5 }}>{hint}</Text>}
    </View>
  );
  const pwField = (label: string, v: string, set: (s: string) => void, e?: string, ph = 'At least 8 characters', meter = false) => field(label, (
    <View style={{ gap: 10 }}>
      <FInput icon="lock-closed-outline" bad={e} value={v} onChangeText={set} placeholder={ph} accessibilityLabel={label} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false}
        right={<Tap onPress={() => setShow(!show)} label={show ? 'Hide password' : 'Show password'} style={{ height: 56, width: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={P.textMuted} />
        </Tap>} />
      {meter && <Strength pw={v} />}
    </View>
  ), e);

  const head: Record<Mode, [string, string]> = {
    login: ['Welcome back', 'Log in to restore your transactions on this phone.'],
    register: ['Create your account', 'Back up your transactions securely and restore them on any new phone.'],
    verify: ['Check your email', `We sent a 6-digit code to ${email.trim().toLowerCase()}. Enter it to finish creating your account.`],
    forgot: ['Forgot password?', 'Enter your account email and we’ll send a code to reset your password.'],
    reset: ['Reset password', `Enter the code we sent to ${email.trim().toLowerCase()} and choose a new password.`],
  };
  const resendRow = (
    <Tap onPress={wait > 0 || busy ? undefined : doResend} label="Resend code" disabled={wait > 0 || busy} style={{ alignItems: 'center', paddingVertical: 6 }}>
      <Text style={{ color: wait > 0 ? P.textMuted : P.brand, fontWeight: '700' }}>{wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}</Text>
    </Tap>
  );
  const link = (t: string, m: Mode) => (
    <Tap onPress={() => go(m)} label={t} style={{ alignItems: 'center', paddingVertical: 8 }}><Text style={{ color: P.brand, fontWeight: '700' }}>{t}</Text></Tap>
  );
  const tabbed = mode === 'login' || mode === 'register';
  const enter = (d: number) => (reduce ? undefined : FadeInDown.delay(d).duration(500).springify().damping(16));
  const iconBadge = (name: keyof typeof Ionicons.glyphMap) => (
    <View style={{ width: 68, height: 68, borderRadius: 22, backgroundColor: 'rgba(217,184,114,0.14)', borderWidth: 1, borderColor: 'rgba(217,184,114,0.4)', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={32} color={P.brand} />
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: P.bg }} behavior="padding">
      <LinearGradient colors={['#0A0A0C', '#121009', '#1D180D']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <Orb size={340} color="rgba(217,184,114,0.07)" style={{ right: -130, top: -70 }} dx={-40} dy={60} ms={5600} reduce={reduce} />
      <Orb size={300} color="rgba(217,184,114,0.04)" style={{ left: -140, bottom: 80 }} dx={50} dy={-40} ms={4800} reduce={reduce} />
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 40, paddingHorizontal: space.xl, gap: space.lg, flexGrow: 1 }}>
        {tabbed && (
          <Animated.View entering={enter(0)} style={{ alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <AppLogo size={72} draw={one} pop={one} />
            <Text style={{ color: P.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.6 }}>Paisa<Text style={{ color: P.brand }}>Duniya</Text></Text>
            <Text style={{ color: P.textMuted, fontSize: 12.5, letterSpacing: 1.6, fontWeight: '600' }}>YOUR MONEY. YOUR WORLD.</Text>
          </Animated.View>
        )}
        {tabbed && <Animated.View entering={enter(80)}><Segmented value={mode} onChange={(m) => go(m)} /></Animated.View>}

        <Animated.View key={mode} entering={reduce ? undefined : FadeIn.duration(350)} style={{ gap: space.lg }}>
          {(mode === 'verify' || mode === 'forgot' || mode === 'reset') && (
            <Tap onPress={() => go(mode === 'verify' ? 'register' : 'login')} label="Back" style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: P.card, borderWidth: 1, borderColor: P.border, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="arrow-back" size={22} color={P.text} />
            </Tap>
          )}
          {(mode === 'verify' || mode === 'reset' || mode === 'forgot') && iconBadge(mode === 'verify' ? 'mail-open-outline' : mode === 'reset' ? 'key-outline' : 'help-buoy-outline')}
          <View style={{ gap: 6 }}>
            <Text style={{ color: P.text, fontSize: tabbed ? 28 : 30, fontWeight: '800', letterSpacing: -0.7 }}>{head[mode][0]}</Text>
            <Text style={{ color: P.textMuted, fontSize: 15, lineHeight: 22 }}>{head[mode][1]}</Text>
          </View>
          {!!notice && <View style={{ backgroundColor: P.income + '22', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: P.income + '55' }}><Text style={{ color: P.income, fontWeight: '600' }} accessibilityLiveRegion="polite">{notice}</Text></View>}

          {mode === 'register' && <>
            {field('Name', <FInput icon="person-outline" bad={err.name} value={name} onChangeText={setName} placeholder="Your name" accessibilityLabel="Name" autoCapitalize="words" />, err.name)}
            {field('Email', <FInput icon="mail-outline" bad={err.email} value={email} onChangeText={setEmail} placeholder="you@email.com" accessibilityLabel="Email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" />, err.email, 'We’ll email a code to verify it.')}
            {field('Mobile number (optional)', <FInput icon="call-outline" bad={err.phone} value={phone} onChangeText={setPhone} placeholder="98765 43210" accessibilityLabel="Mobile number, optional" keyboardType="phone-pad" maxLength={14} />, err.phone)}
            {pwField('Password', password, setPassword, err.password, 'At least 8 characters', true)}
          </>}

          {mode === 'login' && <>
            {field('Email or mobile number', <FInput icon="person-outline" bad={err.login} value={login} onChangeText={setLogin} placeholder="you@email.com or 98765 43210" accessibilityLabel="Email or mobile number" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />, err.login)}
            {pwField('Password', password, setPassword, err.password, 'Your password')}
            <Tap onPress={() => { setEmail(login.includes('@') ? login : email); go('forgot'); }} label="Forgot password?" style={{ alignSelf: 'flex-end' }}>
              <Text style={{ color: P.brand, fontWeight: '700' }}>Forgot password?</Text>
            </Tap>
          </>}

          {tabbed && (
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: P.card, borderRadius: 16, padding: 14, gap: 12, opacity: bioOk ? 1 : 0.55, borderWidth: 1, borderColor: P.border }}>
              <Ionicons name="finger-print" size={26} color={P.brand} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: P.text, fontWeight: '700' }}>Biometric lock</Text>
                <Text style={{ color: P.textMuted, fontSize: 12.5 }}>{bioOk ? 'Ask for fingerprint / face when opening the app' : 'Not available — no biometrics enrolled on this device'}</Text>
              </View>
              <Switch value={bio && bioOk} onValueChange={setBio} disabled={!bioOk} trackColor={{ true: P.brand, false: 'rgba(255,255,255,0.18)' }} thumbColor="#FFFFFF" accessibilityLabel="Enable biometric lock" />
            </View>
          )}

          {mode === 'verify' && <>
            <OtpInput value={otp} onChange={(v) => { setOtp(v); setErr({}); }} />
            {!!err.otp && <Text style={{ color: P.expense, fontSize: 13 }}>{err.otp}</Text>}
            {resendRow}
            <SpamHint dark email={email.trim().toLowerCase()} />
          </>}

          {mode === 'forgot' && field('Email', <FInput icon="mail-outline" bad={err.email} value={email} onChangeText={setEmail} placeholder="you@email.com" accessibilityLabel="Email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoFocus />, err.email)}

          {mode === 'reset' && <>
            <OtpInput value={otp} onChange={(v) => { setOtp(v); setErr({}); }} />
            {!!err.otp && <Text style={{ color: P.expense, fontSize: 13 }}>{err.otp}</Text>}
            {resendRow}
            <SpamHint dark email={email.trim().toLowerCase()} />
            {pwField('New password', password, setPassword, err.password, 'At least 8 characters', true)}
            {pwField('Confirm new password', password2, setPassword2, err.password2, 'Repeat the password')}
          </>}
        </Animated.View>
        <View style={{ flex: 1 }} />
        {!!formErr && <Text style={{ color: P.expense, fontSize: 14, textAlign: 'center' }} accessibilityLiveRegion="polite">{formErr}</Text>}
        {mode === 'login' && <GoldButton title={busy ? 'Please wait…' : 'Log in'} disabled={busy} onPress={doLogin} />}
        {mode === 'register' && <GoldButton title={busy ? 'Sending code…' : 'Create account'} disabled={busy} onPress={doRegister} />}
        {mode === 'verify' && <GoldButton title={busy ? 'Verifying…' : 'Verify & create account'} disabled={busy || otp.length !== 6} onPress={doVerify} />}
        {mode === 'forgot' && <><GoldButton title={busy ? 'Sending code…' : 'Send reset code'} disabled={busy} onPress={doForgot} />{link('Back to log in', 'login')}</>}
        {mode === 'reset' && <GoldButton title={busy ? 'Updating…' : 'Update password'} disabled={busy} onPress={doReset} />}
        {tabbed && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Ionicons name="shield-checkmark" size={14} color={P.textMuted} />
            <Text style={{ color: P.textMuted, fontSize: 12.5 }}>No UPI PIN or bank password, ever.</Text>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
