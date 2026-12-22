import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, SectionList, Text, TextInput, View } from 'react-native';
import Animated, { FadeInDown, FadeInRight, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { newestFirst, addDays, dayKeyOf, filterTxns, formatINR, type Transaction } from '@upi/core';
import { FilterSheet, NO_MORE, countMore, describeMore, toFilter, type MoreFilters } from '../components/FilterSheet';
import { rowsToCsv } from '../data/reports';
import { shareReportFile } from '../data/inbox';
import { weekStart } from '../data/budgets';
import { useTheme, space, radius } from '../theme';
import { useStore } from '../data/store';
import { Card, Tap, TxnShell } from '../components/ui';
import { TransactionRow } from '../components/TransactionRow';
import { BankBadge } from '../components/BankBadge';
import { TxnDetail } from '../components/TxnDetail';
import { bankOf, type Bank } from '../data/banks';
import { buildPdf } from '../data/pdf';
import { saveReportFile } from '../data/inbox';
import { CATEGORIES } from '@upi/core';
import { timeLabel } from '../components/TransactionRow';

type Filter = 'all' | 'debit' | 'credit';
const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'debit', label: 'Debit' }, { id: 'credit', label: 'Credit' }];

const counted = (t: Transaction) => t.status === 'confirmed' && t.kind !== 'reversal' && t.kind !== 'self_transfer';
const dayTitle = (k: string) => {
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const yest = new Date(Date.now() + 330 * 60_000 - 864e5).toISOString().slice(0, 10);
  if (k === today) return 'Today';
  if (k === yest) return 'Yesterday';
  return new Date(`${k}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const sum = (list: Transaction[]) => list.filter(counted).reduce((a, t) => (t.direction === 'debit' ? { ...a, d: a.d + t.amountPaise } : { ...a, c: a.c + t.amountPaise }), { d: 0, c: 0 });

type Range = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'lastmonth' | 'pick';
// Opens on "Today"; every other range (including all time) is one tap away.
const RANGES: { id: Range; label: string }[] = [
  { id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' }, { id: 'week', label: 'This week' }, { id: 'month', label: 'This month' },
  { id: 'lastmonth', label: 'Last month' }, { id: 'pick', label: 'Pick a day' }, { id: 'all', label: 'All time' },
];
const fmtDate = (k: string) => `${k.slice(8)}-${k.slice(5, 7)}-${k.slice(0, 4)}`;
function rangeBounds(r: Range, now: Date, day: string | null): { from: string; to: string } | null {
  const today = dayKeyOf(now);
  if (r === 'today') return { from: today, to: today };
  if (r === 'yesterday') { const y = addDays(today, -1); return { from: y, to: y }; }
  if (r === 'week') return { from: weekStart(today), to: today };
  if (r === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (r === 'lastmonth') { const first = `${today.slice(0, 7)}-01`; const to = addDays(first, -1); return { from: `${to.slice(0, 7)}-01`, to }; }
  if (r === 'pick' && day) return { from: day, to: day };
  return null;
}

interface BankCard { bank: Bank; list: Transaction[]; d: number; c: number; last: Transaction }

export function TransactionsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const { txns: visible, hidden, ready, now } = useStore();
  const [more, setMore] = useState<MoreFilters>(NO_MORE);
  const [sheet, setSheet] = useState(false);
  const allTxns = more.showHidden ? hidden : visible;
  const [range, setRange] = useState<Range>('today');
  const [exporting, setExporting] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const bounds = rangeBounds(range, now, day);
  // Typed dates in the filter sheet replace the date chips.
  // Half-typed dates are ignored rather than silently widening the list to all time.
  const custom = !!(toFilter(more).from || toFilter(more).to);
  const txns = useMemo(() => filterTxns(allTxns, { ...toFilter(more), ...(custom || !bounds ? {} : bounds) }), [allTxns, more, custom, bounds?.from, bounds?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => { const have = new Set(allTxns.map((t) => t.dayKey)); const today = dayKeyOf(now); return Array.from({ length: 45 }, (_, i) => { const k = addDays(today, -i); return { k, has: have.has(k) }; }); }, [allTxns, now]);
  const [filter, setFilter] = useState<Filter>('all');
  const [bankId, setBankId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Transaction | null>(null);

  const banks = useMemo<BankCard[]>(() => {
    const m = new Map<string, BankCard>();
    for (const t of txns) {
      const b = bankOf(t);
      const c = m.get(b.id) ?? { bank: b, list: [], d: 0, c: 0, last: t };
      c.list.push(t); m.set(b.id, c);
    }
    return [...m.values()].map((c) => { const s = sum(c.list); return { ...c, d: s.d, c: s.c, last: [...c.list].sort(newestFirst)[0]! }; })
      .sort((a, b) => newestFirst(a.last, b.last));
  }, [txns]);
  const selected = banks.find((b) => b.bank.id === bankId) ?? null;

  const sections = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = txns
      .filter((t) => !selected || bankOf(t).id === selected.bank.id)
      .filter((t) => filter === 'all' || t.direction === filter)
      .filter((t) => !needle || t.merchant.toLowerCase().includes(needle) || (t.reference ?? '').includes(needle) || t.narration.toLowerCase().includes(needle) || bankOf(t).name.toLowerCase().includes(needle))
      .sort(newestFirst);
    const days = new Map<string, Transaction[]>();
    for (const t of rows) (days.get(t.dayKey) ?? days.set(t.dayKey, []).get(t.dayKey)!).push(t);
    return { rows, data: [...days].map(([k, list]) => ({ key: k, title: dayTitle(k), data: list, ...sum(list) })) };
  }, [txns, selected, filter, q]);
  const tot = sum(sections.rows);

  /** Saves exactly what is on screen (date range, bank, debit/credit, search) as a PDF in Downloads/Paisa. */
  const exportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const rangeLabel = custom ? 'Custom dates' : RANGES.find((r) => r.id === range)!.label;
      const span = custom ? `${more.from || 'start'} to ${more.to || 'today'}` : bounds ? (bounds.from === bounds.to ? fmtDate(bounds.from) : `${fmtDate(bounds.from)} to ${fmtDate(bounds.to)}`) : 'every transaction on record';
      const filters = [...describeMore(more), selected ? `Bank: ${selected.bank.name}` : null, filter !== 'all' ? `Type: ${filter === 'debit' ? 'Debit only' : 'Credit only'}` : null, q.trim() ? `Search: "${q.trim()}"` : null].filter(Boolean) as string[];
      const rows = [...sections.rows].sort((a, b) => newestFirst(b, a));
      const stamp = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
      const pdf = buildPdf({
        title: 'Transactions report',
        subtitle: [`Period: ${rangeLabel} (${span})`, filters.length ? `Filters: ${filters.join('  |  ')}` : 'Filters: none', `${rows.length} transaction${rows.length === 1 ? '' : 's'}`],
        summary: [{ label: 'Total spent', value: formatINR(tot.d), color: '#E5484D' }, { label: 'Total received', value: formatINR(tot.c), color: '#12B886' }, { label: 'Net', value: `${tot.c - tot.d < 0 ? '-' : ''}${formatINR(Math.abs(tot.c - tot.d))}`, color: '#141629' }],
        columns: [{ title: 'Date', w: 62 }, { title: 'Time', w: 52 }, { title: 'Merchant', w: 150 }, { title: 'Category', w: 88 }, { title: 'Bank / app', w: 78 }, { title: 'Amount', w: 93, align: 'right' }],
        rows: rows.map((t) => ({
          cells: [fmtDate(t.dayKey), timeLabel(t.occurredAt), t.merchant, CATEGORIES.find((c) => c.id === t.categoryId)?.label ?? 'Other', bankOf(t).name.replace(/ (Payments )?Bank$/, ''),
            `${t.direction === 'debit' ? '-' : '+'}${formatINR(t.amountPaise)}${t.status !== 'confirmed' ? ` (${t.status})` : ''}`],
          color: t.direction === 'debit' ? '#E5484D' : '#12B886',
        })),
        footer: `Generated by PaisaDuniya on ${stamp}`,
      });
      const name = `PaisaDuniya-transactions-${range}-${dayKeyOf(now)}-${Date.now() % 100000}.pdf`;
      const where = await saveReportFile(name, pdf, 'application/pdf');
      Alert.alert('PDF saved', `${rows.length} transactions saved to ${where}\n\nOpen your Files or Downloads app to view or share it.`);
    } catch (e) {
      Alert.alert('Could not create the PDF', (e as Error).message);
    } finally { setExporting(false); }
  };

  const exportCsv = async () => {
    try {
      await shareReportFile(`PaisaDuniya-transactions-${dayKeyOf(now)}-${Date.now() % 100000}.csv`, rowsToCsv(sections.rows), 'text/csv', 'PaisaDuniya transactions');
    } catch (e) { Alert.alert('Could not export', (e as Error).message); }
  };

  const bankStrip = (
    <View style={{ marginHorizontal: -space.lg }}>
      <FlatList
        horizontal showsHorizontalScrollIndicator={false} data={[{ all: true } as never, ...banks]} keyExtractor={(b: BankCard | { all: true }, i) => ('all' in b ? 'all' : b.bank.id) + i}
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: 8, paddingVertical: 2 }}
        renderItem={({ item, index }: { item: BankCard | { all: true }; index: number }) => {
          const isAll = 'all' in item;
          const on = isAll ? !selected : selected?.bank.id === item.bank.id;
          const c = isAll ? null : item;
          return (
            <Animated.View entering={reduce ? undefined : FadeInRight.delay(index * 70).duration(380)}>
              <Tap onPress={() => setBankId(isAll ? null : item.bank.id)} label={isAll ? 'All banks' : item.bank.name}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 8, paddingRight: 14, height: 46, borderRadius: 23, backgroundColor: on ? (c ? c.bank.bg : colors.chipOn) : colors.card, borderWidth: on ? 0 : 1, borderColor: colors.border }}>
                {c ? <BankBadge bank={on ? { ...c.bank, bg: 'rgba(255,255,255,0.22)' } : c.bank} size={30} /> : (
                  <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: on ? 'rgba(255,255,255,0.2)' : colors.cardAlt, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="apps" size={16} color={on ? '#fff' : colors.text} /></View>
                )}
                <View>
                  <Text numberOfLines={1} style={{ color: on ? '#fff' : colors.text, fontWeight: '800', fontSize: 12.5 }}>{c ? c.bank.name.replace(/ (Payments )?Bank$/, '') : 'All banks'}</Text>
                  <Text numberOfLines={1} style={{ color: on ? 'rgba(255,255,255,0.8)' : colors.textMuted, fontSize: 11 }}>{c ? `${c.list.length} txn${c.list.length === 1 ? '' : 's'} · −${formatINR(c.d)}` : `${txns.length} txn${txns.length === 1 ? '' : 's'}`}</Text>
                </View>
              </Tap>
            </Animated.View>
          );
        }}
      />
    </View>
  );

  const [searching, setSearching] = useState(false);
  const net = tot.c - tot.d;
  const activeExtras = [selected ? selected.bank.name.replace(/ (Payments )?Bank$/, '') : null, filter !== 'all' ? (filter === 'debit' ? 'Spent only' : 'Received only') : null, q.trim() ? `“${q.trim()}”` : null, ...describeMore(more)].filter(Boolean) as string[];
  const clearAll = () => { setBankId(null); setFilter('all'); setQ(''); setMore(NO_MORE); setSearching(false); };
  const exportMenu = () => Alert.alert('Export these transactions', `${sections.rows.length} transaction${sections.rows.length === 1 ? '' : 's'} as shown on screen.`, [
    { text: 'PDF report', onPress: exportPdf }, { text: 'CSV spreadsheet', onPress: exportCsv }, { text: 'Cancel', style: 'cancel' },
  ]);
  const iconBtn = (name: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, badge = 0, on = false) => (
    <Tap onPress={onPress} label={label} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.brand : colors.card }}>
      <Ionicons name={name} size={20} color={on ? colors.onBrand : colors.text} />
      {badge > 0 && <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><Text style={{ color: colors.onBrand, fontSize: 11, fontWeight: '800' }}>{badge}</Text></View>}
    </Tap>
  );

  /** Pinned part: title, three small actions, and one row of date chips. Everything else scrolls away. */
  const header = (
    <View style={{ gap: space.sm, paddingTop: insets.top + space.sm, paddingBottom: space.sm, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.8 }}>Transactions</Text>
        {iconBtn('search', 'Search', () => { setSearching(!searching); if (searching) setQ(''); }, 0, searching)}
        {iconBtn('options-outline', 'More filters', () => setSheet(true), countMore(more))}
        {exporting ? <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.brand} /></View> : iconBtn('download-outline', 'Export as PDF or CSV', exportMenu)}
      </View>
      {searching && (
        <Animated.View entering={reduce ? undefined : FadeInDown.duration(220)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: 14, height: 44 }}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput autoFocus value={q} onChangeText={setQ} placeholder="Search merchant, bank or reference" placeholderTextColor={colors.textMuted}
            accessibilityLabel="Search transactions" style={{ flex: 1, color: colors.text, fontSize: 15 }} autoCorrect={false} />
          {!!q && <Tap onPress={() => setQ('')} label="Clear search"><Ionicons name="close-circle" size={18} color={colors.textMuted} /></Tap>}
        </Animated.View>
      )}
      <View style={{ marginHorizontal: -space.lg }}>
        <FlatList horizontal showsHorizontalScrollIndicator={false} data={RANGES} keyExtractor={(x) => x.id} contentContainerStyle={{ paddingHorizontal: space.lg, gap: 8 }}
          renderItem={({ item }) => {
            const on = range === item.id && !custom;
            return (
              <Tap onPress={() => { setRange(item.id); if (item.id !== 'pick') setDay(null); }} label={`Date: ${item.label}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: on ? colors.brand : colors.card, borderWidth: on ? 0 : 1, borderColor: colors.border }}>
                {item.id === 'pick' && <Ionicons name="calendar" size={14} color={on ? colors.onBrand : colors.textMuted} />}
                <Text style={{ color: on ? colors.onBrand : colors.textMuted, fontWeight: '700', fontSize: 13 }}>{item.id === 'pick' && day ? dayTitle(day) : item.label}</Text>
              </Tap>
            );
          }} />
        {range === 'pick' && (
          <FlatList horizontal showsHorizontalScrollIndicator={false} data={days} keyExtractor={(d) => d.k} style={{ marginTop: 10 }} contentContainerStyle={{ paddingHorizontal: space.lg, gap: 8 }}
            renderItem={({ item }) => {
              const on = day === item.k;
              const d = new Date(`${item.k}T12:00:00Z`);
              return (
                <Tap onPress={() => setDay(item.k)} label={`Show ${item.k}`}
                  style={{ width: 54, paddingVertical: 10, borderRadius: 16, alignItems: 'center', gap: 2, backgroundColor: on ? colors.chipOn : colors.card, opacity: item.has || on ? 1 : 0.45 }}>
                  <Text style={{ color: on ? colors.onChip : colors.textMuted, fontSize: 11, fontWeight: '600' }}>{d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</Text>
                  <Text style={{ color: on ? colors.onChip : colors.text, fontSize: 18, fontWeight: '800' }}>{d.getUTCDate()}</Text>
                  <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: item.has ? (on ? colors.onChip : colors.brand) : 'transparent' }} />
                </Tap>
              );
            }} />
        )}
      </View>
    </View>
  );

  /** Scrolls with the list: one summary card whose Spent / Received halves double as the debit/credit filter, then banks. */
  const summary = (
    <View style={{ gap: space.md, paddingTop: space.md }}>
      <View style={{ backgroundColor: colors.card, borderRadius: 22, padding: 16, gap: 14, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Text style={{ color: colors.textMuted, fontSize: 12.5, fontWeight: '700', letterSpacing: 0.5 }}>{(custom ? 'CUSTOM DATES' : RANGES.find((r) => r.id === range)!.label).toUpperCase()}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>{sections.rows.length} transaction{sections.rows.length === 1 ? '' : 's'}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {([['debit', 'Spent', tot.d, colors.expense, 'arrow-up'], ['credit', 'Received', tot.c, colors.income, 'arrow-down']] as const).map(([id, label, amt, col, icon]) => {
            const on = filter === id;
            return (
              <Tap key={id} onPress={() => setFilter(on ? 'all' : id)} label={on ? `Showing ${label}. Tap to show all` : `Show only ${label}`}
                style={{ flex: 1, borderRadius: 16, padding: 12, backgroundColor: on ? col + '22' : colors.cardAlt, borderWidth: 1.5, borderColor: on ? col : 'transparent' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: col + '26', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={12} color={col} /></View>
                  <Text style={{ color: colors.textMuted, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
                  {on && <Ionicons name="checkmark-circle" size={14} color={col} style={{ marginLeft: 'auto' }} />}
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ color: col, fontSize: 22, fontWeight: '800', letterSpacing: -0.5, marginTop: 6 }}>{formatINR(amt)}</Text>
              </Tap>
            );
          })}
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>Net <Text style={{ color: net < 0 ? colors.expense : colors.income, fontWeight: '800' }}>{net < 0 ? '−' : '+'}{formatINR(Math.abs(net))}</Text>  ·  tap Spent or Received to filter</Text>
      </View>
      {banks.length > 1 && (
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.textMuted, fontSize: 12.5, fontWeight: '700', letterSpacing: 0.5 }}>BY BANK OR APP</Text>
          {bankStrip}
        </View>
      )}
      {activeExtras.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: colors.textMuted, fontSize: 12.5 }}>Filtered: {activeExtras.join(' · ')}</Text>
          <Tap onPress={clearAll} label="Clear all filters"><Text style={{ color: colors.brand, fontWeight: '800', fontSize: 13 }}>Clear all</Text></Tap>
        </View>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingHorizontal: space.lg }}>{header}</View>
      <SectionList
        sections={sections.data}
        keyExtractor={(t) => t.id}
        stickySectionHeadersEnabled
        ListHeaderComponent={summary}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 130 }}
        ListEmptyComponent={ready ? (
          <Card style={{ alignItems: 'center', marginTop: space.lg }}>
            <Ionicons name="receipt-outline" size={34} color={colors.textMuted} />
            <Text style={{ color: colors.text, fontWeight: '700', marginTop: 6 }}>{!allTxns.length ? 'No transactions yet' : range === 'today' && !activeExtras.length ? 'No transactions today yet' : 'Nothing matches'}</Text>
            <Text style={{ color: colors.textMuted, marginTop: 4, textAlign: 'center' }}>{!allTxns.length ? 'Allow SMS access from the Home tab to load your bank alerts, or import a statement from Profile.' : range === 'today' && !activeExtras.length ? 'New payments appear here the moment they happen. Tap “All time” or another date above to see earlier ones.' : 'Try a different date or clear the filters.'}</Text>
            {activeExtras.length > 0 && <View style={{ marginTop: 10 }}><Tap onPress={clearAll} label="Clear all filters"><Text style={{ color: colors.brand, fontWeight: '800' }}>Clear all filters</Text></Tap></View>}
          </Card>
        ) : undefined}
        renderSectionHeader={({ section: s }) => (
          <View style={{ backgroundColor: colors.bg, paddingTop: space.md, paddingBottom: 6, flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, color: colors.text, fontWeight: '800', fontSize: 14.5 }}>{s.title}</Text>
            <Text style={{ color: colors.expense, fontWeight: '700', fontSize: 12.5 }}>−{formatINR(s.d)}</Text>
            <Text style={{ color: colors.income, fontWeight: '700', fontSize: 12.5, marginLeft: 10 }}>+{formatINR(s.c)}</Text>
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <TxnShell index={index} count={section.data.length}>
            <TransactionRow t={item} index={index} onPress={setOpen} />
          </TxnShell>
        )}
      />
      <TxnDetail t={open} onClose={() => setOpen(null)} />
      <FilterSheet visible={sheet} value={more} onChange={setMore} onClose={() => setSheet(false)} />
    </View>
  );
}
