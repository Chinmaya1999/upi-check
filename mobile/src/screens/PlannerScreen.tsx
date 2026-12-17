import React, { useMemo, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Modal, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { newestFirst, CATEGORIES, addDays, dayKeyOf, forecastMonth, formatINR, goalProgress, healthScore, monthDays, monthsAhead, recurringPayments, type Goal, type Recurring, type Transaction } from '@upi/core';
import { radius, space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { Button, Card, Eyebrow, Tap } from '../components/ui';
import { ShareBar } from '../components/Viz';
import { TransactionRow } from '../components/TransactionRow';
import { TxnDetail } from '../components/TxnDetail';
import { dayLabel, monthLabel } from './HistoryScreen';
import { Plus } from '../components/Plus';
import { Chips, Line, Muted, rupees } from '../components/form';
import { AskMoney, Bills, Debts, MoneySnapshot, NetWorth } from './PlannerExtras';

export type Page = 'overview' | 'ask' | 'calendar' | 'goals' | 'recurring' | 'debts' | 'worth';
const PAGES = [['overview', 'Overview'], ['ask', 'Ask'], ['calendar', 'Calendar'], ['goals', 'Goals'], ['recurring', 'Bills'], ['debts', 'Debts'], ['worth', 'Net worth']] as const;

/** Money planner: health score and forecast, calendar, savings goals and monthly payments. */
export function PlannerScreen({ start, onClose }: { start: Page | null; onClose: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns, now } = useStore();
  const [page, setPage] = useState<Page>('overview');
  // Each way in names the page to show first.
  React.useEffect(() => { if (start) setPage(start); }, [start]);
  const [open, setOpen] = useState<Transaction | null>(null);
  const recurring = useMemo(() => recurringPayments(txns, now), [txns, now]);

  return (
    <Modal visible={start !== null} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <Tap onPress={onClose} label="Close"><Ionicons name="close" size={26} color={colors.text} /></Tap>
          <Text style={{ flex: 1, color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 }}>Money planner</Text>
        </View>
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}><Chips options={PAGES} value={page} onChange={setPage} /></View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + 40, gap: space.lg }}>
          {page === 'overview' ? <><Overview /><MoneySnapshot /></> : page === 'ask' ? <Plus feature="Ask"><AskMoney onOpen={setOpen} /></Plus> : page === 'calendar' ? <Calendar recurring={recurring} onOpen={setOpen} />
            : page === 'goals' ? <Goals /> : page === 'recurring' ? <><Bills /><RecurringList items={recurring} /><RecurringIncome /></> : page === 'debts' ? <Debts /> : <NetWorth />}
        </ScrollView>
        <TxnDetail t={open} onClose={() => setOpen(null)} />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const ADVICE = {
  savings: 'move a fixed amount aside on salary day, before spending.',
  budget: 'check the Ask tab for “Which expenses can I reduce?”.',
  stability: 'add category budgets to keep months alike.',
};

function Overview() {
  const { colors } = useTheme();
  const { txns, now, budgetPaise } = useStore();
  const h = useMemo(() => healthScore(txns, now, budgetPaise || null), [txns, now, budgetPaise]);
  const f = useMemo(() => forecastMonth(txns, now), [txns, now]);
  // The score as it stood on the last day of last month.
  const before = useMemo(() => {
    const end = new Date(Date.parse(`${dayKeyOf(now).slice(0, 7)}-01T00:00:00+05:30`) - 60_000);
    return healthScore(txns.filter((t) => t.dayKey <= dayKeyOf(end)), end, budgetPaise || null).score;
  }, [txns, now, budgetPaise]);
  const weakest = [...h.parts].filter((x) => x.score !== null && x.score < 70).sort((a, b) => a.score! - b.score!)[0];
  const over = !!(f && budgetPaise && f.projectedPaise > budgetPaise);
  return (
    <Plus feature="The forecast and health score">
      <Card style={{ gap: space.md }}>
        <Eyebrow>Month-end forecast</Eyebrow>
        {f ? (
          <>
            <Text style={{ color: over ? colors.expense : colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1 }}>{formatINR(f.projectedPaise)}</Text>
            <Muted>
              {formatINR(f.spentPaise)} spent so far{f.upcomingPaise ? `, ${formatINR(f.upcomingPaise)} in regular payments still due` : ''}.
              {budgetPaise ? (over ? ` That is ${formatINR(f.projectedPaise - budgetPaise)} over your budget.` : ` That is within your ${formatINR(budgetPaise)} budget.`) : ''}
            </Muted>
            <Muted>An estimate from this month's pace.</Muted>
          </>
        ) : <Muted>Shows from the 5th of the month, once there is some spending to go on.</Muted>}
      </Card>

      <Card style={{ gap: space.lg }}>
        <Eyebrow>Financial health</Eyebrow>
        {h.score !== null ? (
          <View style={{ alignItems: 'center' }}>
            <Text style={{ color: h.score >= 70 ? colors.income : h.score >= 40 ? colors.warning : colors.expense, fontSize: 56, fontWeight: '800' }}>{h.score}</Text>
            <Muted>out of 100{before !== null ? ` · last month ${before}` : ''}</Muted>
          </View>
        ) : <Muted>A score appears once at least two of the measures below have enough data.</Muted>}
        {h.parts.map((p) => (
          <View key={p.id} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{p.label}</Text>
              <Text style={{ color: colors.textMuted, fontWeight: '700' }}>{p.score ?? '–'}</Text>
            </View>
            <ShareBar pct={p.score ?? 0} color={colors.brand} />
            <Muted>{p.detail}</Muted>
          </View>
        ))}
        {weakest ? <Muted>Start here: {ADVICE[weakest.id]}</Muted> : null}
        <Muted>Based only on transactions the app has seen. This is not a credit score.</Muted>
      </Card>
    </Plus>
  );
}

function Calendar({ recurring, onOpen }: { recurring: Recurring[]; onOpen: (t: Transaction) => void }) {
  const { colors } = useTheme();
  const { txns, now } = useStore();
  const today = dayKeyOf(now);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const days = useMemo(() => monthDays(txns, month), [txns, month]);
  const lead = (new Date(`${month}-01T12:00:00Z`).getUTCDay() + 6) % 7; // Monday first
  const shift = (n: -1 | 1) => {
    const next = addDays(n < 0 ? `${month}-01` : days[days.length - 1]!.dayKey, n).slice(0, 7);
    setMonth(next);
    setDay(next === today.slice(0, 7) ? today : `${next}-01`);
  };
  const due = new Set(recurring.map((r) => r.nextDay).filter((k) => k >= today));
  const picked = txns.filter((t) => t.dayKey === day && t.status !== 'failed').sort(newestFirst);
  const short = (p: number) => { const r = Math.round(p / 100); return r >= 100_000 ? `${(r / 100_000).toFixed(1)}L` : r >= 1000 ? `${(r / 1000).toFixed(1)}k` : String(r); };
  const sel = days.find((d) => d.dayKey === day);
  return (
    <>
      <Card style={{ paddingHorizontal: space.sm, gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm }}>
          <Tap onPress={() => shift(-1)} label="Previous month"><Ionicons name="chevron-back" size={24} color={colors.text} /></Tap>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{monthLabel(month)}</Text>
          <Tap onPress={() => shift(1)} label="Next month"><Ionicons name="chevron-forward" size={24} color={colors.text} /></Tap>
        </View>
        <View style={{ flexDirection: 'row' }}>
          {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((w) => <Text key={w} style={{ flex: 1, textAlign: 'center', color: colors.textMuted, fontSize: 11 }}>{w}</Text>)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {Array.from({ length: lead }, (_, i) => <View key={`x${i}`} style={{ width: `${100 / 7}%` }} />)}
          {days.map((d) => {
            const on = d.dayKey === day;
            return (
              <View key={d.dayKey} style={{ width: `${100 / 7}%`, padding: 2 }}>
                <Tap onPress={() => setDay(d.dayKey)} label={`${dayLabel(d.dayKey)}, spent ${formatINR(d.expensePaise)}`}
                  style={{ height: 52, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.brand : 'transparent', borderWidth: due.has(d.dayKey) || d.dayKey === today ? 1 : 0, borderColor: due.has(d.dayKey) ? colors.warning : colors.brand }}>
                  <Text style={{ color: on ? colors.onBrand : colors.text, fontWeight: '700', fontSize: 13 }}>{Number(d.dayKey.slice(8))}</Text>
                  <Text numberOfLines={1} style={{ alignSelf: 'stretch', textAlign: 'center', color: on ? colors.onBrand : colors.expense, fontSize: 9.5 }}>{d.expensePaise ? short(d.expensePaise) : ' '}</Text>
                  <Text numberOfLines={1} style={{ alignSelf: 'stretch', textAlign: 'center', color: on ? colors.onBrand : colors.income, fontSize: 9.5 }}>{d.incomePaise ? `+${short(d.incomePaise)}` : ' '}</Text>
                </Tap>
              </View>
            );
          })}
        </View>
        {due.size ? <Muted>An amber outline marks a day a regular payment is expected.</Muted> : null}
      </Card>
      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{dayLabel(day)}{sel ? ` · spent ${formatINR(sel.expensePaise)}` : ''}</Text>
      {recurring.filter((r) => r.nextDay === day && day >= today).map((r) => <Muted key={r.merchant + r.amountPaise}>Expected: {r.merchant}, about {formatINR(r.amountPaise)}</Muted>)}
      {picked.length === 0 ? <Muted>No transactions on this day.</Muted> : picked.map((t) => (
        <View key={t.id} style={{ backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: space.md }}><TransactionRow t={t} onPress={onOpen} /></View>
      ))}
    </>
  );
}

function Goals() {
  const { colors } = useTheme();
  const { now } = useStore();
  const { lists, saveList } = useStore();
  const goals = lists.goals;
  const save = (next: Goal[]) => { saveList('goals', next).catch(() => Alert.alert('Could not save the goal')); };
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [months, setMonths] = useState(6);
  const [adding, setAdding] = useState<{ id: string; text: string } | null>(null);

  const create = () => {
    if (!name.trim() || rupees(target) < 100) { Alert.alert('Name the goal and enter an amount'); return; }
    save([...goals, { id: String(Date.now()), name: name.trim(), targetPaise: rupees(target), savedPaise: 0, byDay: months ? monthsAhead(now, months) : null }]);
    setName(''); setTarget(''); Keyboard.dismiss();
  };
  const addMoney = (g: Goal) => {
    const amount = rupees(adding!.text);
    if (amount) save(goals.map((x) => (x.id === g.id ? { ...x, savedPaise: x.savedPaise + amount } : x)));
    setAdding(null); Keyboard.dismiss();
  };
  const remove = (g: Goal) => Alert.alert(`Delete "${g.name}"?`, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => save(goals.filter((x) => x.id !== g.id)) }]);
  const input = { color: colors.text, backgroundColor: colors.cardAlt, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 } as const;

  return (
    <>
      {goals.map((g) => {
        const p = goalProgress(g, now);
        return (
          <Card key={g.id} style={{ gap: space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17 }}>{g.name}</Text>
                <Muted>{formatINR(g.savedPaise)} of {formatINR(g.targetPaise)} · {p.pct}%</Muted>
              </View>
              <Tap onPress={() => remove(g)} label={`Delete ${g.name}`}><Ionicons name="trash-outline" size={20} color={colors.textMuted} /></Tap>
            </View>
            <ShareBar pct={p.pct} color={colors.income} />
            <Muted>
              {!p.leftPaise ? 'Goal reached.' : p.overdue ? `The date has passed with ${formatINR(p.leftPaise)} to go.` : p.perMonthPaise ? `Save ${formatINR(p.perMonthPaise)} a month to reach it by ${dayLabel(g.byDay!)}.` : `${formatINR(p.leftPaise)} to go.`}
            </Muted>
            {adding?.id === g.id ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput autoFocus value={adding.text} onChangeText={(text) => setAdding({ id: g.id, text })} keyboardType="numeric" placeholder="₹ amount" placeholderTextColor={colors.textMuted} accessibilityLabel="Amount saved in rupees" style={[input, { flex: 1 }]} />
                <View style={{ width: 110 }}><Button title="Add" onPress={() => addMoney(g)} /></View>
              </View>
            ) : <Button title="Add savings" variant="ghost" onPress={() => setAdding({ id: g.id, text: '' })} />}
          </Card>
        );
      })}
      <Card style={{ gap: space.md }}>
        <Eyebrow>New goal</Eyebrow>
        <TextInput value={name} onChangeText={setName} maxLength={40} placeholder="e.g. Emergency fund" placeholderTextColor={colors.textMuted} accessibilityLabel="Goal name" style={input} />
        <TextInput value={target} onChangeText={setTarget} keyboardType="numeric" placeholder="Target in ₹" placeholderTextColor={colors.textMuted} accessibilityLabel="Target amount in rupees" style={input} />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {[3, 6, 12, 0].map((m) => (
            <Tap key={m} onPress={() => setMonths(m)} label={m ? `${m} months` : 'No date'} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: months === m ? colors.brand : colors.cardAlt }}>
              <Text style={{ color: months === m ? colors.onBrand : colors.text, fontWeight: '700', fontSize: 13 }}>{m ? `${m} months` : 'No date'}</Text>
            </Tap>
          ))}
        </View>
        <Button title="Create goal" onPress={create} />
        <Muted>Goals are stored on this phone only and are removed if you sign out.</Muted>
      </Card>
    </>
  );
}

function RecurringList({ items }: { items: Recurring[] }) {
  const { colors } = useTheme();
  if (!items.length) return <Card><Muted>No monthly payments found yet. A payment shows here after it has gone to the same payee for a similar amount three months in a row.</Muted></Card>;
  return (
    <>
      <Card style={{ gap: 4 }}>
        <Eyebrow>Every month</Eyebrow>
        <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800' }}>{formatINR(items.reduce((a, r) => a + r.amountPaise, 0))}</Text>
        <Muted>{items.length} regular {items.length === 1 ? 'payment' : 'payments'} found in your history.</Muted>
      </Card>
      {items.map((r) => {
        const cat = CATEGORIES.find((c) => c.id === r.categoryId) ?? CATEGORIES[CATEGORIES.length - 1]!;
        return (
          <Card key={r.merchant + r.amountPaise} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: cat.color, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={cat.icon as never} size={19} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '700' }}>{r.merchant}</Text>
              <Muted>Next expected {dayLabel(r.nextDay)}</Muted>
              {r.changePaise > 0 ? <Text style={{ color: colors.warning, fontSize: 12.5, fontWeight: '700' }}>Price went up by {formatINR(r.changePaise)}</Text> : null}
            </View>
            <Text style={{ color: colors.text, fontWeight: '800' }}>{formatINR(r.amountPaise)}</Text>
          </Card>
        );
      })}
    </>
  );
}

function RecurringIncome() {
  const { txns, now } = useStore();
  const items = useMemo(() => recurringPayments(txns, now, 'credit'), [txns, now]);
  if (!items.length) return null;
  return (
    <Card>
      <Eyebrow>Regular income</Eyebrow>
      {items.map((r) => <Line key={r.merchant + r.amountPaise} k={`${r.merchant} · next ${dayLabel(r.nextDay)}`} v={formatINR(r.amountPaise)} />)}
    </Card>
  );
}
