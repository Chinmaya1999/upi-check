import React, { useMemo, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatINR, summarizeDay, summarizeDayByApp, type PaymentApp, PAYMENT_APP_NAMES } from '@upi/core';
import { useTheme, space } from '../theme';
import { useStore } from '../data/store';
import { Ionicons } from '@expo/vector-icons';
import { Card, Tap } from '../components/ui';
import { SyncCard } from '../components/SyncCard';
import { CategoriesScreen } from './CategoriesScreen';
import { AnalyticsHeader } from '../components/AnalyticsHeader';

const APP_LABEL: Record<PaymentApp, string> = { ...PAYMENT_APP_NAMES, unknown: 'Bank / other' };

const dayLabel = (k: string) => new Date(`${k}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Per-day debit / credit, split by the payment app that made the payment. */
export function DailyScreen({ onHistory }: { onHistory?: () => void }) {
  const [cats, setCats] = useState(false);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns } = useStore();
  const [open, setOpen] = useState<string | null>(null);

  const days = useMemo(() => {
    const keys = [...new Set(txns.map((t) => t.dayKey))].sort().reverse();
    return keys.map((k) => ({ key: k, sum: summarizeDay(txns, k), apps: summarizeDayByApp(txns, k) }));
  }, [txns]);

  return (
    <>
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      data={days}
      keyExtractor={(d) => d.key}
      contentContainerStyle={{ paddingTop: insets.top + space.md, paddingBottom: 120, paddingHorizontal: space.lg, gap: space.md }}
      ListHeaderComponent={txns.length ? (
        <View style={{ gap: space.md }}>
          <AnalyticsHeader />
          <Tap onPress={() => setCats(true)} label="Open spending by category">
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ionicons name="pie-chart" size={24} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>EMI, SIP, salary & categories</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>How much, which date, matched to the bank SMS · pick any date range</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Card>
          </Tap>
          {onHistory ? (
            <Tap onPress={onHistory} label="Open full history">
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Ionicons name="calendar" size={24} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>Full history</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>Every month and day: debit, credit and each transaction</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </Card>
            </Tap>
          ) : null}
        </View>
      ) : <View style={{ gap: space.md }}><Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.8 }}>Reports</Text><SyncCard /></View>}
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
    </>
  );
}
