import React, { useMemo, useState } from 'react';
import { FlatList, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatINR, summarizeDay, summarizeDayByApp, type PaymentApp, PAYMENT_APP_NAMES } from '@upi/core';
import { useTheme, space } from '../theme';
import { useStore } from '../data/store';
import { Ionicons } from '@expo/vector-icons';
import { Card, Tap } from '../components/ui';
import { SyncCard } from '../components/SyncCard';
import { CategoriesScreen } from './CategoriesScreen';
import { ReportsScreen } from './ReportsScreen';
import { AnalyticsHeader } from '../components/AnalyticsHeader';

const APP_LABEL: Record<PaymentApp, string> = { ...PAYMENT_APP_NAMES, unknown: 'Bank / other' };

const dayLabel = (k: string) => new Date(`${k}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Per-day debit / credit, split by the payment app that made the payment. */
export function DailyScreen({ onHistory }: { onHistory?: () => void }) {
  const [cats, setCats] = useState(false);
  const [report, setReport] = useState(false);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns } = useStore();
  const [open, setOpen] = useState<string | null>(null);

  const days = useMemo(() => {
    const keys = [...new Set(txns.map((t) => t.dayKey))].sort().reverse();
    return keys.map((k) => ({ key: k, sum: summarizeDay(txns, k), apps: summarizeDayByApp(txns, k) }));
  }, [txns]);

  const chip = (icon: string, text: string, on: () => void) => (
    <Tap onPress={on} label={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, height: 42, borderRadius: 21, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <Ionicons name={icon as never} size={18} color={colors.brand} />
      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13.5 }}>{text}</Text>
    </Tap>
  );
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    {/* Pinned header: title + quick links. The links scroll sideways; the body below scrolls up and down. */}
    <View style={{ paddingTop: insets.top + space.md, gap: space.sm, paddingBottom: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.8, paddingHorizontal: space.lg }}>Insights</Text>
      {txns.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: 8 }}>
          {chip('document-text', 'Report builder', () => setReport(true))}
          {chip('pie-chart', 'EMI · SIP · Salary · Categories', () => setCats(true))}
          {onHistory ? chip('calendar', 'Full history', onHistory) : null}
        </ScrollView>
      ) : null}
    </View>
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      data={days}
      keyExtractor={(d) => d.key}
      contentContainerStyle={{ paddingTop: space.md, paddingBottom: 120, paddingHorizontal: space.lg, gap: space.md }}
      ListHeaderComponent={txns.length ? (
        <View style={{ gap: space.md }}>
          <AnalyticsHeader />
        </View>
      ) : <SyncCard />}
      renderItem={({ item: d }) => (
        <Card style={{ gap: 10 }}>
          <Tap onPress={() => setOpen(open === d.key ? null : d.key)} label={`Day ${dayLabel(d.key)}`}>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{dayLabel(d.key)}</Text>
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Debit</Text>
                <Text style={{ color: colors.expense, fontSize: 18, fontWeight: '800' }}>{formatINR(d.sum.grossExpensePaise)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Credit</Text>
                <Text style={{ color: colors.income, fontSize: 18, fontWeight: '800' }}>{formatINR(d.sum.incomePaise + d.sum.refundPaise)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Txns</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>{d.sum.count}</Text>
              </View>
            </View>
          </Tap>
          {open === d.key && d.apps.map((a) => (
            <View key={a.app} style={{ flexDirection: 'row', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ flex: 1.2, color: colors.text, fontWeight: '600' }}>{APP_LABEL[a.app]}</Text>
              <Text style={{ flex: 1, color: colors.expense, fontWeight: '700' }}>−{formatINR(a.debitPaise)}</Text>
              <Text style={{ flex: 1, color: colors.income, fontWeight: '700' }}>+{formatINR(a.creditPaise)}</Text>
            </View>
          ))}
        </Card>
      )}
    />
    <CategoriesScreen visible={cats} onClose={() => setCats(false)} />
    <ReportsScreen visible={report} onClose={() => setReport(false)} />
    </View>
  );
}
