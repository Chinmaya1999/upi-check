import React, { createContext, useContext, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Modal, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { space, useTheme } from '../theme';
import { usePlan, type PlanState } from '../data/plan';
import * as api from '../data/api';
import { Button, Card, Tap } from './ui';
import { Field, Muted } from './form';

/** Where each advanced feature lives, so members can open it straight from the Plus screen. */
export type PlusFeature = 'ask' | 'overview' | 'report';
export const PlusNav = createContext<(f: PlusFeature) => void>(() => {});

const PERKS: [string, string, string, PlusFeature][] = [
  ['chatbubbles', 'Ask your money', 'Answers from your own transactions', 'ask'],
  ['trending-up', 'Month-end forecast', 'See where this month is heading', 'overview'],
  ['fitness', 'Financial health score', 'Saving, budget pace and steadiness', 'overview'],
  ['document-text', 'Report export', 'PDF and spreadsheet from the report builder', 'report'],
];
const FREE = 'Tracking, budgets, goals, bills, debts, net worth and calendar';

const day = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

/** Member, expired or never subscribed. A date saved while offline can run out before the server says so. */
function membership({ premiumUntil, expiredAt }: PlanState) {
  if (premiumUntil && premiumUntil > Date.now()) return { active: day(premiumUntil), expired: null };
  const ended = premiumUntil || expiredAt;
  return { active: null, expired: ended ? day(ended) : null };
}

/** The doorway to Plus on Home and Profile (direct app only). Gone when the admin switches paid plans off, except for people who already bought it. */
export function PlusCard() {
  const { colors, design } = useTheme();
  const { plan } = usePlan();
  const [open, setOpen] = useState(false);
  const { active, expired } = membership(plan);
  // An older server does not say `offered`; show the card as before.
  // Members get a diamond in the Home header instead (see PlusBadge), not this card.
  if (active || plan.offered === false || !plan.plans.length) return null;
  const from = Math.min(...plan.plans.map((p) => p.amount));
  const sub = active ? `Active until ${active}` : expired ? `Your plan ended on ${expired}` : plan.enabled ? `Unlock advanced features · from ₹${from}` : 'Advanced features · opening soon';
  const action = active ? 'Open' : expired ? 'Renew' : 'Subscribe';
  return (
    <>
      <Tap onPress={() => setOpen(true)} label="PaisaDuniya Plus">
        <LinearGradient colors={design.hero.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: colors.brand }}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="diamond" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800' }}>PaisaDuniya Plus</Text>
            <Text style={{ color: 'rgba(255,255,255,0.78)', fontSize: 12.5, marginTop: 2 }}>{sub}</Text>
          </View>
          <View style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.brand }}>
            <Text style={{ color: colors.onBrand, fontSize: 12.5, fontWeight: '800' }}>{action}</Text>
          </View>
        </LinearGradient>
      </Tap>
      {open ? <PremiumScreen visible onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** For Plus members only: a small diamond for the Home header. Tapping it opens the Plus screen (features, extend, expiry). */
export function PlusBadge() {
  const { colors } = useTheme();
  const { plan } = usePlan();
  const [open, setOpen] = useState(false);
  const { active } = membership(plan);
  if (!active) return null;
  return (
    <>
      <Tap onPress={() => setOpen(true)} label={`PaisaDuniya Plus, active until ${active}`} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="diamond" size={19} color={colors.brand} />
      </Tap>
      {open ? <PremiumScreen visible onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Shows `children` to Plus members (or when paid plans are off); everyone else sees what it is and how to get it. */
export function Plus({ feature, children }: { feature: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  const { locked } = usePlan();
  const [open, setOpen] = useState(false);
  if (!locked) return <>{children}</>;
  return (
    <Card style={{ gap: space.sm, alignItems: 'center' }}>
      <Ionicons name="lock-closed" size={24} color={colors.brand} />
      <Text style={{ color: colors.text, fontWeight: '800', textAlign: 'center' }}>{feature} is part of Plus</Text>
      <View style={{ alignSelf: 'stretch' }}><Button title="See Plus" onPress={() => setOpen(true)} /></View>
      <PremiumScreen visible={open} onClose={() => setOpen(false)} />
    </Card>
  );
}

export function PremiumScreen({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors, design } = useTheme();
  const insets = useSafeAreaInsets();
  const { plan, refresh } = usePlan();
  const [chosen, setChosen] = useState('yearly');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const { active, expired } = membership(plan);
  const open = useContext(PlusNav);
  const [extend, setExtend] = useState(false);
  // Prices can change in the admin panel, so ask again each time this opens.
  useEffect(() => { if (visible) refresh().catch(() => {}); }, [visible, refresh]);
  // Members get their features first; plan options only when they ask to add time.
  const showPlans = !active || (extend && plan.enabled);
  const monthly = plan.plans.find((p) => p.id === 'monthly')?.amount ?? 0;

  const pay = async () => {
    setBusy(true);
    try {
      const { url } = await api.startPayment(chosen, phone);
      if (!url.startsWith('https://')) throw new Error('The payment link was not valid.');
      await Linking.openURL(url);
    }
    catch (e) { Alert.alert('Could not start the payment', (e as Error).message); }
    finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true);
    try {
      const next = await refresh();
      Alert.alert(next.premiumUntil ? 'You have Plus' : 'No payment found yet', next.premiumUntil ? 'Thank you for supporting PaisaDuniya.' : 'If money left your account, wait a minute and try again.');
    } catch (e) { Alert.alert('Could not check', (e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + 48, gap: space.lg }}>
          <Tap onPress={onClose} label="Close"><Ionicons name="close" size={28} color={colors.text} /></Tap>
          <LinearGradient colors={design.hero.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 28, padding: 24, gap: 8, borderWidth: 1, borderColor: colors.brand }}>
            <Ionicons name="diamond" size={34} color="#fff" />
            <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800', letterSpacing: -0.6 }}>PaisaDuniya Plus</Text>
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 14, lineHeight: 20 }}>{active ? `You're a Plus member until ${active}. Tap a feature to open it.` : expired ? `Your plan ended on ${expired}. Choose a plan to get the advanced features back.` : 'Understand your money, not just record it. Subscribe to get the advanced features.'}</Text>
          </LinearGradient>

          <Card style={{ gap: space.lg }}>
            {PERKS.map(([icon, title, text, feature]) => {
              const row = (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={icon as never} size={20} color={colors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{title}</Text>
                    <Muted>{text}</Muted>
                  </View>
                  {active ? <Ionicons name="chevron-forward" size={20} color={colors.brand} /> : <Ionicons name="lock-closed" size={16} color={colors.textMuted} />}
                </View>
              );
              return active ? <Tap key={title} label={`Open ${title}`} onPress={() => { onClose(); open(feature); }}>{row}</Tap> : <View key={title}>{row}</View>;
            })}
          </Card>
          <Muted>Free for everyone: {FREE}.</Muted>

          {active && plan.enabled && !extend ? <Button title="Add more time" variant="ghost" onPress={() => setExtend(true)} /> : null}

          {showPlans ? (
            <>
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17 }}>{active ? 'Add more time' : expired ? 'Renew your plan' : 'Choose your plan'}</Text>
              {plan.plans.map((p) => {
                const on = chosen === p.id;
                const saved = p.id === 'yearly' ? monthly * 12 - p.amount : 0;
                return (
                  <Tap key={p.id} onPress={() => setChosen(p.id)} label={`${p.label}, ${p.amount} rupees`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, borderRadius: 20, backgroundColor: colors.card, borderWidth: 2, borderColor: on ? colors.brand : colors.border }}>
                    <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? colors.brand : colors.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text, fontWeight: '800' }}>{p.label}</Text>
                      {saved > 0 ? <Text style={{ color: colors.income, fontSize: 12.5, fontWeight: '700', marginTop: 2 }}>Save ₹{saved} against monthly</Text> : null}
                    </View>
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 22 }}>₹{p.amount}</Text>
                  </Tap>
                );
              })}

              {plan.enabled ? (
                <>
                  <Field label="Mobile number (if not in your profile)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} />
                  <Button title={busy ? 'Please wait…' : `${active ? 'Add time' : expired ? 'Renew' : 'Subscribe'} · pay with Cashfree`} onPress={pay} disabled={busy} />
                  <Button title="I've paid — check now" variant="ghost" onPress={check} disabled={busy} />
                  <Muted>A one-time payment. It does not renew by itself.</Muted>
                </>
              ) : (
                <>
                  <Button title="Payments open soon" onPress={() => {}} disabled />
                  <Muted>Buying isn't open yet, so nothing is locked: you can use these features free for now.</Muted>
                </>
              )}
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
