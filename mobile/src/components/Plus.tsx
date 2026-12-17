import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Modal, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { space, useTheme } from '../theme';
import { usePlan } from '../data/plan';
import * as api from '../data/api';
import { Button, Card, Tap } from './ui';
import { Field, Muted } from './form';

const PERKS: [string, string][] = [
  ['chatbubbles', 'Ask questions about your money'], ['trending-up', 'Month-end forecast'],
  ['fitness', 'Financial health score'], ['document-text', 'Export and share reports'],
];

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
  const active = plan.premiumUntil && plan.premiumUntil > Date.now() ? new Date(plan.premiumUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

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
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + 48, gap: space.lg }}>
          <Tap onPress={onClose} label="Close"><Ionicons name="close" size={28} color={colors.text} /></Tap>
          <LinearGradient colors={design.hero.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 28, padding: 24, gap: 12 }}>
            <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>PaisaDuniya Plus</Text>
            {PERKS.map(([icon, text]) => (
              <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name={icon as never} size={18} color="#fff" /><Text style={{ color: '#fff', fontSize: 15 }}>{text}</Text>
              </View>
            ))}
          </LinearGradient>
          {active ? <Card><Text style={{ color: colors.text, fontWeight: '800' }}>Plus is active until {active}</Text><Muted>Buying again adds time after that date.</Muted></Card> : null}
          {plan.enabled ? (
            <>
              {plan.plans.map((p) => (
                <Tap key={p.id} onPress={() => setChosen(p.id)} label={`${p.label}, ${p.amount} rupees`} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 18, borderRadius: 18, backgroundColor: colors.card, borderWidth: 2, borderColor: chosen === p.id ? colors.brand : colors.border }}>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>{p.label}</Text>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 20 }}>₹{p.amount}</Text>
                </Tap>
              ))}
              <Field label="Mobile number (if not in your profile)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} />
              <Button title={busy ? 'Please wait…' : 'Pay securely with Cashfree'} onPress={pay} disabled={busy} />
              <Button title="I've paid — check now" variant="ghost" onPress={check} disabled={busy} />
              <Muted>A one-time payment. It does not renew by itself.</Muted>
            </>
          ) : <Muted>Plus isn't on sale right now.</Muted>}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
