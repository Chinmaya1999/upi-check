import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { analyzeHistory } from '@upi/core';
import { space, useTheme } from '../theme';
import { useStore } from '../data/store';
import * as db from '../data/db';
import { SMS_ENABLED } from '../config';
import { hasSmsPermission, inboxAvailable, requestSmsPermission } from '../data/inbox';
import { bankOf } from '../data/banks';
import { Button, Card, Eyebrow } from '../components/ui';
import { HistorySummary, monthLabel } from './HistoryScreen';

type Phase = 'ask' | 'scan' | 'done' | 'blocked';

/**
 * Shown once, right after install: reads the phone's whole SMS inbox, keeps only genuine bank debit/credit alerts,
 * and shows the user their spend / credit history. Everything stays on the phone.
 */
export function HistoryIntro({ onFinish }: { onFinish: (openHistory: boolean) => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { syncDevice, txns } = useStore();
  const [phase, setPhase] = useState<Phase>('ask');
  const [msg, setMsg] = useState('');
  const h = useMemo(() => analyzeHistory(txns), [txns]);
  const banks = useMemo(() => [...new Set(txns.map((t) => bankOf(t).name))], [txns]);

  const scan = async () => {
    setPhase('scan');
    try {
      // full = from the very first SMS. The background poll may hold the sync lock for a moment: wait for it.
      let r = await syncDevice(false, true);
      for (let i = 0; i < 40 && r.message === 'Sync already running'; i++) { await new Promise((ok) => setTimeout(ok, 500)); r = await syncDevice(false, true); }
      setMsg(r.message);
      await db.setMeta('historyIntro', '1');
      setPhase('done');
    } catch (e) { setMsg((e as Error).message); setPhase('done'); }
  };
  const start = async () => {
    if (!(await hasSmsPermission().catch(() => false)) && !(await requestSmsPermission().catch(() => false))) { setPhase('blocked'); return; }
    scan();
  };
  // Back from system settings with the permission granted: go straight to the scan.
  useEffect(() => { if (phase === 'blocked') { const t = setInterval(async () => { if (await hasSmsPermission()) { clearInterval(t); scan(); } }, 1500); return () => clearInterval(t); } }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const skip = async () => { await db.setMeta('historyIntro', '1'); onFinish(false); };
  const big = { color: colors.text, fontSize: 28, fontWeight: '800' as const, letterSpacing: -0.8 };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.lg, paddingHorizontal: space.lg, gap: space.lg }}>
      {phase === 'scan' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <ActivityIndicator size="large" color={colors.brand} />
          <Text style={{ ...big, textAlign: 'center' }}>Analysing your SMS…</Text>
          <Text style={{ color: colors.textMuted, textAlign: 'center' }}>Reading every message on this phone and keeping only real bank debit and credit alerts. This can take a minute.</Text>
        </View>
      ) : phase === 'done' ? (
        <View style={{ flex: 1, gap: space.lg }}>
          <Text style={big}>{h.txnCount ? 'Your money history is ready' : 'No bank alerts found'}</Text>
          <Card style={{ gap: 12 }}>
            <Eyebrow>Found in your SMS</Eyebrow>
            <HistorySummary h={h} />
            {banks.length ? <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>Banks: {banks.slice(0, 6).join(', ')}{banks.length > 6 ? ` +${banks.length - 6} more` : ''}</Text> : null}
          </Card>
          {h.months.slice(0, 4).map((m) => (
            <View key={m.month} style={{ flexDirection: 'row' }}>
              <Text style={{ flex: 1.2, color: colors.text, fontWeight: '600' }}>{monthLabel(m.month)}</Text>
              <Text style={{ flex: 1, color: colors.expense, fontWeight: '700' }}>−{(m.debitPaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</Text>
              <Text style={{ flex: 1, color: colors.income, fontWeight: '700' }}>+{(m.creditPaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</Text>
            </View>
          ))}
          {!h.txnCount && msg ? <Text style={{ color: colors.textMuted }}>{msg}</Text> : null}
          <View style={{ flex: 1 }} />
          <Button title={h.txnCount ? 'See my history' : 'Continue'} onPress={() => onFinish(!!h.txnCount)} />
        </View>
      ) : (
        <View style={{ flex: 1, gap: space.lg }}>
          <View style={{ flex: 1, justifyContent: 'center', gap: 14 }}>
            <Ionicons name="analytics" size={44} color={colors.brand} />
            <Text style={big}>See all your spending, from day one</Text>
            <Text style={{ color: colors.textMuted, fontSize: 15, lineHeight: 22 }}>
              PaisaDuniya reads the bank SMS already on your phone and shows every debit and credit, day by day, week by week and month by month.
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 13.5, lineHeight: 20 }}>
              • Only genuine bank debit / credit alerts are counted{'\n'}• OTPs, offers and spam are ignored{'\n'}• Your messages never leave this phone
            </Text>
            {phase === 'blocked' ? (
              <Text style={{ color: colors.expense, fontSize: 13.5, lineHeight: 20 }}>
                Android blocked SMS access for this installed app. Open App info → ⋮ (top right) → “Allow restricted settings”, then Permissions → SMS → Allow, and come back.
              </Text>
            ) : null}
          </View>
          {phase === 'blocked' ? <Button title="Open app settings" onPress={() => Linking.openSettings()} variant="ghost" /> : null}
          {SMS_ENABLED && inboxAvailable ? <Button title={phase === 'blocked' ? 'Try again' : 'Analyse my SMS'} onPress={start} /> : null}
          <Button title="Skip for now" variant="ghost" onPress={skip} />
        </View>
      )}
    </View>
  );
}
