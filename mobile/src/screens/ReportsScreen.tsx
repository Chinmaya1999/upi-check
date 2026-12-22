import React, { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { newestFirst, CATEGORIES, addDays, dayKeyOf, formatINR, parseDayInput, periodReport, type Transaction } from '@upi/core';
import { space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { Button, Card, Eyebrow, Tap } from '../components/ui';
import { Chips, Field, Line, Muted } from '../components/form';
import { DEFAULT_GST, buildGst, gstRows, isTaxable, loadGst, saveGst, type GstMap } from '../data/gst';
import { bankOf } from '../data/banks';
import { weekStart } from '../data/budgets';
import { buildPdf } from '../data/pdf';
import { rowsToCsv, sheetOf } from '../data/reports';
import { saveReportFile, shareReportFile } from '../data/inbox';
import { timeLabel } from '../components/TransactionRow';
import { dayLabel } from './HistoryScreen';
import { Plus } from '../components/Plus';

type Span = 'day' | 'week' | 'month' | 'lastmonth' | 'year' | 'custom';
const SPANS = [['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['year', 'This year'], ['custom', 'Custom']] as const;
const catName = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? 'Other';
const account = (t: Transaction) => { const b = bankOf(t); return b.last4 ? `${b.name} ••${b.last4}` : b.name; };

/** Daily to annual (or any dates): income, expense, savings, categories and banks, with PDF, spreadsheet and share. */
export function ReportsScreen({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns, now } = useStore();
  const [span, setSpan] = useState<Span>('month');
  const [fromText, setFrom] = useState('');
  const [toText, setTo] = useState('');
  const today = dayKeyOf(now);
  const [gstOn, setGstOn] = useState(false);
  const [editGst, setEditGst] = useState(false);
  const [gst, setGst] = useState<GstMap>(DEFAULT_GST);
  useEffect(() => { loadGst().then(setGst); }, []);
  const setEntry = (id: string, patch: Partial<GstMap[string]>) => setGst((g) => { const n = { ...g, [id]: { ...{ hsn: '', rate: 0 }, ...g[id], ...patch } }; saveGst(n).catch(() => {}); return n; });
  const monthFirst = `${today.slice(0, 7)}-01`;
  const lastEnd = addDays(monthFirst, -1);
  const [from, to] = span === 'day' ? [today, today] : span === 'week' ? [weekStart(today), today] : span === 'month' ? [monthFirst, today]
    : span === 'lastmonth' ? [`${lastEnd.slice(0, 7)}-01`, lastEnd] : span === 'year' ? [`${today.slice(0, 4)}-01-01`, today]
    : [parseDayInput(fromText), toText.trim() ? parseDayInput(toText) : today];
  const valid = !!from && !!to && from <= to;
  const r = useMemo(() => (valid ? periodReport(txns, from!, to!, account) : null), [txns, from, to, valid]);

  const rows = () => txns.filter((t) => t.dayKey >= from! && t.dayKey <= to! && t.status === 'confirmed' && t.kind !== 'reversal' && t.kind !== 'self_transfer').sort((a, b) => newestFirst(b, a));
  const name = (ext: string) => `PaisaDuniya-report-${from}-to-${to}-${Date.now() % 100000}.${ext}`;
  const summary = () => [
    ['PaisaDuniya report', `${from} to ${to}`], ['Income', (r!.incomePaise / 100).toFixed(2)], ['Expense', (r!.expensePaise / 100).toFixed(2)], ['Savings', (r!.savingsPaise / 100).toFixed(2)], [],
    ['Category', 'Spent'], ...r!.categories.map((c) => [catName(c.categoryId), (c.paise / 100).toFixed(2)]), [],
    ['Account', 'Debit', 'Credit'], ...r!.accounts.map((a) => [a.key, (a.debitPaise / 100).toFixed(2), (a.creditPaise / 100).toFixed(2)]),
  ];
  const run = async (what: () => Promise<unknown>) => { try { await what(); } catch (e) { Alert.alert('Could not export', (e as Error).message); } };
  const pdf = () => buildPdf({
    title: 'Money report',
    subtitle: [`${dayLabel(from!)} to ${dayLabel(to!)}`, `${r!.count} transactions`, `Top categories: ${r!.categories.slice(0, 4).map((c) => `${catName(c.categoryId)} ${formatINR(c.paise)}`).join(', ') || 'none'}`],
    summary: [{ label: 'Income', value: formatINR(r!.incomePaise), color: '#12B886' }, { label: 'Expense', value: formatINR(r!.expensePaise), color: '#E5484D' }, { label: 'Savings', value: `${r!.savingsPaise < 0 ? '-' : ''}${formatINR(Math.abs(r!.savingsPaise))}`, color: '#141629' }],
    columns: [{ title: 'Date', w: 62 }, { title: 'Time', w: 52 }, { title: 'Merchant', w: 150 }, { title: 'Category', w: 88 }, { title: 'Bank / app', w: 78 }, { title: 'Amount', w: 93, align: 'right' }],
    rows: rows().map((t) => ({ cells: [t.dayKey, timeLabel(t.occurredAt), t.merchant, catName(t.categoryId), bankOf(t).name, `${t.direction === 'debit' ? '-' : '+'}${formatINR(t.amountPaise)}`], color: t.direction === 'debit' ? '#E5484D' : '#12B886' })),
    footer: 'Generated by PaisaDuniya',
  });

  const delta = r ? r.expensePaise - r.previous.expensePaise : 0;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <Tap onPress={onClose} label="Close"><Ionicons name="close" size={26} color={colors.text} /></Tap>
          <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>Report builder</Text>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + 40, gap: space.lg }}>
          <Chips options={SPANS} value={span} onChange={setSpan} />
          {span === 'custom' ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Field label="From DD-MM-YYYY" value={fromText} onChangeText={setFrom} keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
              <Field label="To (today)" value={toText} onChangeText={setTo} keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
            </View>
          ) : null}
          {!r ? <Muted>Enter a start date that is not after the end date.</Muted> : (
            <>
              <Card>
                <Line k="Income" v={formatINR(r.incomePaise)} color={colors.income} />
                <Line k="Expense" v={formatINR(r.expensePaise)} color={colors.expense} />
                <Line k="Savings" v={`${r.savingsPaise < 0 ? '−' : ''}${formatINR(Math.abs(r.savingsPaise))}`} />
                <Line k="Transactions" v={String(r.count)} />
                <Line k="Average spend a day" v={formatINR(r.avgDailyExpensePaise)} />
                {r.highestDay ? <Line k={`Highest day · ${dayLabel(r.highestDay.dayKey)}`} v={formatINR(r.highestDay.paise)} /> : null}
                <Muted>{r.previous.expensePaise ? `Spending is ${formatINR(Math.abs(delta))} ${delta >= 0 ? 'more' : 'less'} than in the ${r.days} days before.` : `Nothing recorded in the ${r.days} days before to compare with.`}</Muted>
              </Card>
              {r.categories.length ? <Card><Eyebrow>By category</Eyebrow>{r.categories.map((c) => <Line key={c.categoryId} k={catName(c.categoryId)} v={formatINR(c.paise)} />)}</Card> : null}
              {r.accounts.length ? <Card><Eyebrow>By bank and account</Eyebrow>{r.accounts.map((a) => <Line key={a.key} k={a.key} v={`−${formatINR(a.debitPaise)}  +${formatINR(a.creditPaise)}`} />)}</Card> : null}
              {r.incomeSources.length ? <Card><Eyebrow>Income from</Eyebrow>{r.incomeSources.slice(0, 10).map((s) => <Line key={s.name} k={s.name} v={formatINR(s.paise)} color={colors.income} />)}</Card> : null}
              <Plus feature="Report export">
              <Card style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>GST working sheet</Text>
                    <Muted>Adds HSN/SAC, GST rate, taxable value and CGST/SGST to the spreadsheet, with a total for each code and rate.</Muted>
                  </View>
                  <Switch value={gstOn} onValueChange={setGstOn} trackColor={{ true: colors.brand }} accessibilityLabel="Include GST working sheet" />
                </View>
                {gstOn && (
                  <>
                    <Tap onPress={() => setEditGst(!editGst)} label="Edit HSN and GST rates" style={{ alignSelf: 'flex-start' }}>
                      <Text style={{ color: colors.brand, fontWeight: '800' }}>{editGst ? 'Hide HSN/SAC and rates' : 'Edit HSN/SAC and rates by category'}</Text>
                    </Tap>
                    {editGst && CATEGORIES.filter((c) => isTaxable(c.id)).map((c) => (
                      <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ flex: 1.3, color: colors.text, fontSize: 13.5 }}>{c.label}</Text>
                        <Field label="HSN/SAC" value={gst[c.id]?.hsn ?? ''} onChangeText={(v) => setEntry(c.id, { hsn: v.replace(/\D/g, '').slice(0, 8) })} keyboardType="number-pad" style={{ flex: 1.2 }} />
                        <Field label="GST %" value={String(gst[c.id]?.rate ?? 0)} onChangeText={(v) => setEntry(c.id, { rate: Math.min(40, Number(v.replace(/[^0-9.]/g, '')) || 0) })} keyboardType="decimal-pad" style={{ flex: 0.8 }} />
                      </View>
                    ))}
                    <Muted>These are starting guesses by category. The right code and rate depend on what you bought and are printed on the supplier’s invoice. A bank alert is not a tax invoice, so use this as a working sheet for your accountant, not as proof for claiming input tax credit.</Muted>
                  </>
                )}
              </Card>
              <Button title="Save PDF" onPress={() => run(async () => Alert.alert('Saved', `Saved to ${await saveReportFile(name('pdf'), pdf(), 'application/pdf')}`))} />
              <Button title="Share PDF (email, WhatsApp…)" variant="ghost" onPress={() => run(() => shareReportFile(name('pdf'), pdf(), 'application/pdf', 'PaisaDuniya report'))} />
              <Button title="Share spreadsheet (opens in Excel)" variant="ghost" onPress={() => run(() => shareReportFile(name('csv'), (gstOn ? sheetOf(gstRows(buildGst(rows(), gst), `${from} to ${to}`)) : rowsToCsv(rows(), summary())), 'text/csv', 'PaisaDuniya report'))} />
              </Plus>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
