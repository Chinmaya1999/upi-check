import React, { useMemo, useState } from 'react';
import { FlatList, Modal, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORIES, addDays, categoryReport, dayKeyOf, formatINR, type CategoryReportRow, type Transaction } from '@upi/core';
import { radius, space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { Card, Tap } from '../components/ui';
import { TxnDetail } from '../components/TxnDetail';
import { bankOf } from '../data/banks';

type Preset = 'month' | 'last' | '3m' | 'year' | 'all' | 'custom';
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'month', label: 'This month' }, { id: 'last', label: 'Last month' }, { id: '3m', label: '3 months' },
  { id: 'year', label: 'This year' }, { id: 'all', label: 'All time' }, { id: 'custom', label: 'Custom range' },
];
const fmt = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fmtShort = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Horizontal strip of recent days to pick a single date from. */
function DayStrip({ label, value, onPick, min }: { label: string; value: string; onPick: (k: string) => void; min?: string }) {
  const { colors } = useTheme();
  const { now } = useStore();
  const days = useMemo(() => { const t = dayKeyOf(now); return Array.from({ length: 400 }, (_, i) => addDays(t, -i)); }, [now]);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>{label}: <Text style={{ color: colors.text }}>{fmt(value)}</Text></Text>
      <FlatList horizontal showsHorizontalScrollIndicator={false} data={days} keyExtractor={(k) => k} contentContainerStyle={{ gap: 8 }}
        renderItem={({ item }) => {
          const on = item === value;
          const d = new Date(`${item}T12:00:00Z`);
          const off = !!min && item < min;
          return (
            <Tap onPress={() => !off && onPick(item)} label={`${label} ${item}`}
              style={{ width: 58, paddingVertical: 8, borderRadius: 14, alignItems: 'center', backgroundColor: on ? colors.chipOn : colors.card, opacity: off ? 0.35 : 1 }}>
              <Text style={{ color: on ? colors.onChip : colors.textMuted, fontSize: 10.5, fontWeight: '600' }}>{d.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}</Text>
              <Text style={{ color: on ? colors.onChip : colors.text, fontSize: 17, fontWeight: '800' }}>{d.getUTCDate()}</Text>
              <Text style={{ color: on ? colors.onChip : colors.textMuted, fontSize: 10 }}>{d.getUTCFullYear()}</Text>
            </Tap>
          );
        }} />
    </View>
  );
}

function Row({ t, onPress }: { t: Transaction; onPress: (t: Transaction) => void }) {
  const { colors } = useTheme();
  const bank = bankOf(t);
  const debit = t.direction === 'debit';
  return (
    <Tap onPress={() => onPress(t)} label={`${t.merchant} ${formatINR(t.amountPaise)} on ${t.dayKey}`}
      style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ flex: 1, color: colors.text, fontWeight: '700', fontSize: 14 }}>{fmt(t.dayKey)}</Text>
        <Text style={{ color: debit ? colors.expense : colors.income, fontWeight: '800', fontSize: 15 }}>{debit ? '−' : '+'}{formatINR(t.amountPaise)}</Text>
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 12 }}>{bank.name}{t.reference ? ` · Ref ${t.reference}` : ''}</Text>
      {t.sources.includes('sms') ? <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 11.5, fontStyle: 'italic' }}>SMS: {t.narration}</Text> : null}
    </Tap>
  );
}

export function CategoriesScreen({ visible, onClose, initialCategory }: { visible: boolean; onClose: () => void; initialCategory?: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns, now } = useStore();
  const today = dayKeyOf(now);
  const [preset, setPreset] = useState<Preset>('month');
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [cat, setCat] = useState<string | null>(initialCategory ?? null);
  const [open, setOpen] = useState<Transaction | null>(null);

  const bounds = useMemo((): { from: string | null; to: string | null } => {
    if (preset === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
    if (preset === 'last') { const e = addDays(`${today.slice(0, 7)}-01`, -1); return { from: `${e.slice(0, 7)}-01`, to: e }; }
    if (preset === '3m') return { from: addDays(today, -90), to: today };
    if (preset === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
    if (preset === 'custom') return { from, to: to < from ? from : to };
    return { from: null, to: null };
  }, [preset, from, to, today]);

  const rows = useMemo(() => categoryReport(txns, bounds.from, bounds.to), [txns, bounds.from, bounds.to]);
  const totals = useMemo(() => rows.reduce((a, r) => ({ d: a.d + r.debitPaise, c: a.c + r.creditPaise }), { d: 0, c: 0 }), [rows]);
  const meta = (id: string) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1]!;
  const selected: CategoryReportRow | undefined = cat ? rows.find((r) => r.categoryId === cat) : undefined;
  const rangeText = bounds.from ? `${fmtShort(bounds.from)} – ${fmt(bounds.to!)}` : 'All time';
  // The three the user asked about, surfaced first even when they are small.
  const KEY = ['salary', 'emi', 'sip'];
  const ordered = [...rows].sort((a, b) => (KEY.includes(b.categoryId) ? 1 : 0) - (KEY.includes(a.categoryId) ? 1 : 0));

  const back = () => (cat ? setCat(null) : onClose());

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={back}>
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, gap: 10, paddingBottom: 10 }}>
          <Tap onPress={back} label={cat ? 'Back to categories' : 'Close'}><Ionicons name={cat ? 'arrow-back' : 'close'} size={26} color={colors.text} /></Tap>
          <Text style={{ flex: 1, color: colors.text, fontSize: 22, fontWeight: '800' }}>{selected ? meta(selected.categoryId).label : cat ? meta(cat).label : 'Spending by category'}</Text>
        </View>
        <View style={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {PRESETS.map((p) => (
              <Tap key={p.id} onPress={() => setPreset(p.id)} label={`Range ${p.label}`}
                style={{ paddingHorizontal: 16, height: 38, borderRadius: 19, justifyContent: 'center', backgroundColor: preset === p.id ? colors.chipOn : colors.card }}>
                <Text style={{ color: preset === p.id ? colors.onChip : colors.textMuted, fontWeight: '700', fontSize: 13 }}>{p.label}</Text>
              </Tap>
            ))}
          </ScrollView>
          {preset === 'custom' ? (
            <View style={{ gap: 12 }}>
              <DayStrip label="From" value={from} onPick={(k) => { setFrom(k); if (to < k) setTo(k); }} />
              <DayStrip label="To" value={to} onPick={setTo} min={from} />
            </View>
          ) : null}
          <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>{rangeText} · only genuine bank debit/credit alerts</Text>

        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 60, gap: space.md }}>
          {!cat ? (
            <>
              <Card style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Total debit</Text><Text style={{ color: colors.expense, fontSize: 19, fontWeight: '800' }}>{formatINR(totals.d)}</Text></View>
                <View style={{ flex: 1 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Total credit</Text><Text style={{ color: colors.income, fontSize: 19, fontWeight: '800' }}>{formatINR(totals.c)}</Text></View>
              </Card>
              {!ordered.length ? <Card><Text style={{ color: colors.textMuted }}>No transactions in this period. Try another date range.</Text></Card> : null}
              {ordered.map((r) => {
                const m = meta(r.categoryId);
                const credit = r.creditPaise > r.debitPaise;
                const amt = credit ? r.creditPaise : r.debitPaise;
                const last = r.txns[0];
                return (
                  <Tap key={r.categoryId} onPress={() => setCat(r.categoryId)} label={`${m.label} ${formatINR(amt)}`}>
                    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: `${m.color}2A`, alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name={m.icon as never} size={21} color={m.color} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{m.label}</Text>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{r.count} transaction{r.count === 1 ? '' : 's'}{last ? ` · last ${fmtShort(last.dayKey)}` : ''}</Text>
                      </View>
                      <Text style={{ color: credit ? colors.income : colors.expense, fontWeight: '800', fontSize: 16 }}>{credit ? '+' : '−'}{formatINR(amt)}</Text>
                      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                    </Card>
                  </Tap>
                );
              })}
            </>
          ) : !selected ? (
            <Card><Text style={{ color: colors.textMuted }}>Nothing in {meta(cat).label} for this period.</Text></Card>
          ) : (
            <>
              <Card style={{ flexDirection: 'row', gap: 8 }}>
                {selected.debitPaise > 0 ? <View style={{ flex: 1 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Debited</Text><Text style={{ color: colors.expense, fontSize: 20, fontWeight: '800' }}>{formatINR(selected.debitPaise)}</Text></View> : null}
                {selected.creditPaise > 0 ? <View style={{ flex: 1 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Credited</Text><Text style={{ color: colors.income, fontSize: 20, fontWeight: '800' }}>{formatINR(selected.creditPaise)}</Text></View> : null}
                <View style={{ width: 60 }}><Text style={{ color: colors.textMuted, fontSize: 11 }}>Txns</Text><Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{selected.count}</Text></View>
              </Card>
              {selected.groups.map((g) => (
                <Card key={g.merchant} style={{ gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ flex: 1, color: colors.text, fontWeight: '800', fontSize: 15 }}>{g.merchant}</Text>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>{formatINR(g.totalPaise)}</Text>
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 4 }}>{g.count} time{g.count === 1 ? '' : 's'} · {g.txns.map((t) => fmtShort(t.dayKey)).slice(0, 6).join(', ')}{g.count > 6 ? '…' : ''}</Text>
                  {g.txns.map((t) => <Row key={t.id} t={t} onPress={setOpen} />)}
                </Card>
              ))}
            </>
          )}
        </ScrollView>
        <TxnDetail t={open} onClose={() => setOpen(null)} />
      </View>
    </Modal>
  );
}
