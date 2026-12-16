import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { analyzeHistory, formatINR, type HistoryAnalysis, type Transaction } from '@upi/core';
import { radius, space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { Card, Eyebrow, Tap } from '../components/ui';
import { TransactionRow } from '../components/TransactionRow';
import { TxnDetail } from '../components/TxnDetail';

type Filter = 'all' | 'debit' | 'credit';
const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'debit', label: 'Debit' }, { id: 'credit', label: 'Credit' }];
export const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayLabel = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const counted = (t: Transaction) => t.status === 'confirmed' && t.kind !== 'reversal' && t.kind !== 'self_transfer';

/** Debit / credit / count trio used by every row of the history. */
function Trio({ d, c, n, big }: { d: number; c: number; n: number; big?: boolean }) {
  const { colors } = useTheme();
  const f = big ? 20 : 15;
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ flex: 1 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Debit</Text><Text style={{ color: colors.expense, fontSize: f, fontWeight: '800' }}>{formatINR(d)}</Text></View>
      <View style={{ flex: 1 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Credit</Text><Text style={{ color: colors.income, fontSize: f, fontWeight: '800' }}>{formatINR(c)}</Text></View>
      <View style={{ width: 52 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Txns</Text><Text style={{ color: colors.text, fontSize: f, fontWeight: '800' }}>{n}</Text></View>
    </View>
  );
}

/** The "what we found" numbers, shared by the first-scan result and the top of the history. */
export function HistorySummary({ h }: { h: HistoryAnalysis }) {
  const { colors } = useTheme();
  if (!h.txnCount) return <Text style={{ color: colors.textMuted }}>No bank debit or credit alerts found in your SMS yet.</Text>;
  return (
    <View style={{ gap: 10 }}>
      <Trio d={h.debitPaise} c={h.creditPaise} n={h.txnCount} big />
      <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>
        {dayLabel(h.firstDay!)} → {dayLabel(h.lastDay!)} · {h.spanDays} days · avg spend {formatINR(h.avgDebitPerActiveDayPaise)} on days you spent
      </Text>
    </View>
  );
}

/** Whole-history browser: months → days → the individual debit / credit transactions. Genuine bank alerts only (the parser already drops promos and OTPs). */
export function HistoryScreen({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns } = useStore();
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Transaction | null>(null);
  const h = useMemo(() => analyzeHistory(txns), [txns]);

  const back = () => { if (day) setDay(null); else if (month) setMonth(null); else onClose(); };
  const title = day ? dayLabel(day) : month ? monthLabel(month) : 'Your full history';

  type Row = { kind: 'month'; key: string; d: number; c: number; n: number } | { kind: 'day'; key: string; d: number; c: number; n: number } | { kind: 'txn'; t: Transaction };
  const rows = useMemo<Row[]>(() => {
    const keep = (d: number, c: number) => (filter === 'all' ? true : filter === 'debit' ? d > 0 : c > 0);
    if (day) return txns.filter((t) => t.dayKey === day && counted(t) && (filter === 'all' || t.direction === filter)).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).map((t) => ({ kind: 'txn', t }));
    if (month) return h.days.filter((x) => x.dayKey.startsWith(month) && keep(x.debitPaise, x.creditPaise)).map((x) => ({ kind: 'day', key: x.dayKey, d: x.debitPaise, c: x.creditPaise, n: x.count }));
    return h.months.filter((x) => keep(x.debitPaise, x.creditPaise)).map((x) => ({ kind: 'month', key: x.month, d: x.debitPaise, c: x.creditPaise, n: x.count }));
  }, [h, txns, month, day, filter]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={back}>
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <Tap onPress={back} label={day || month ? 'Back' : 'Close'}><Ionicons name={day || month ? 'chevron-back' : 'close'} size={26} color={colors.text} /></Tap>
          <Text style={{ flex: 1, color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 }} numberOfLines={1}>{title}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          {FILTERS.map((f) => (
            <Tap key={f.id} onPress={() => setFilter(f.id)} label={`Show ${f.label}`} style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, backgroundColor: filter === f.id ? colors.chipOn : colors.card, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ color: filter === f.id ? colors.onChip : colors.text, fontWeight: '700' }}>{f.label}</Text>
            </Tap>
          ))}
        </View>
        <FlatList
          data={rows}
          keyExtractor={(r, i) => (r.kind === 'txn' ? r.t.id : `${r.kind}:${r.key}:${i}`)}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + 40, gap: space.sm }}
          ListHeaderComponent={!month && !day ? <Card style={{ marginBottom: space.sm, gap: 8 }}><Eyebrow>All time</Eyebrow><HistorySummary h={h} /></Card> : undefined}
          ListEmptyComponent={<Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 40 }}>Nothing here for this filter.</Text>}
          renderItem={({ item }) => item.kind === 'txn'
            ? <View style={{ backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: space.md }}><TransactionRow t={item.t} onPress={setOpen} /></View>
            : (
              <Card>
                <Tap onPress={() => (item.kind === 'month' ? setMonth(item.key) : setDay(item.key))} label={item.kind === 'month' ? monthLabel(item.key) : dayLabel(item.key)} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ flex: 1, color: colors.text, fontWeight: '800', fontSize: 15 }}>{item.kind === 'month' ? monthLabel(item.key) : dayLabel(item.key)}</Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </View>
                  <Trio d={item.d} c={item.c} n={item.n} />
                </Tap>
              </Card>
            )}
        />
        <TxnDetail t={open} onClose={() => setOpen(null)} />
      </View>
    </Modal>
  );
}
