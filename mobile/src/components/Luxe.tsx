import React, { useEffect, useMemo, useState } from 'react';
import { PlusCard } from './Plus';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient as SvgGradient, Stop, Text as SvgText } from 'react-native-svg';
import { CATEGORIES, addDays, categoryBreakdown, monthDays, formatINR, monthStart, recurringPayments, safeToSpendToday, summarizeRange, type Dashboard, type Transaction } from '@upi/core';
import { TxnDetail } from './TxnDetail';
import { radius, space, useTheme } from '../theme';
import { useStore } from '../data/store';
import * as db from '../data/db';
import { spentIn } from '../data/budgets';
import { AnimatedAmount } from './AnimatedAmount';
import { TransactionRow } from './TransactionRow';
import { ShareBar } from './Viz';
import { AiTile, Card, Tap } from './ui';
import type { Page } from '../screens/PlannerScreen';

// The metal card keeps its own colours in light and dark mode, like a real card.
const INK = '#F5F1E8';
const SOFT = 'rgba(245,241,232,0.62)';
const GOLD = '#D9B872';

/** A small stack of gold coins that floats on the card. Drawn here, so there is no image to download. */
function Coins() {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => { if (!reduce) y.value = withRepeat(withTiming(-7, { duration: 2200, easing: Easing.inOut(Easing.sin) }), -1, true); }, [reduce, y]);
  const float = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const coin = (cy: number, key: number) => (
    <G key={key}>
      <Ellipse cx={46} cy={cy + 7} rx={34} ry={13} fill="#7A5C22" />
      <Ellipse cx={46} cy={cy} rx={34} ry={13} fill="url(#gold)" />
      <Ellipse cx={46} cy={cy} rx={25} ry={9} fill="none" stroke="#8D6B29" strokeWidth={1.2} />
    </G>
  );
  return (
    <Animated.View style={[{ position: 'absolute', right: 12, top: 10 }, float]} pointerEvents="none">
      <Svg width={76} height={82} viewBox="0 0 96 104">
        <Defs>
          <SvgGradient id="gold" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FBE9B7" /><Stop offset="0.45" stopColor={GOLD} /><Stop offset="1" stopColor="#A67C33" />
          </SvgGradient>
        </Defs>
        {[78, 64, 50].map((cy, i) => coin(cy, i))}
        <Circle cx={46} cy={24} r={19} fill="url(#gold)" />
        <Circle cx={46} cy={24} r={14} fill="none" stroke="#8D6B29" strokeWidth={1.2} />
        <SvgText x={46} y={31} textAnchor="middle" fontSize={19} fontWeight="bold" fill="#6E511B">₹</SvgText>
      </Svg>
    </Animated.View>
  );
}

type SpendPeriod = 'day' | 'week' | 'month' | 'year';
const SPEND_PERIODS: [SpendPeriod, string, string][] = [['day', 'Today', 'SPENT TODAY'], ['week', 'Week', 'SPENT THIS WEEK'], ['month', 'Month', 'SPENT THIS MONTH'], ['year', 'Year', 'SPENT THIS YEAR']];

function MoneyCard({ d, onBudgets }: { d: Dashboard; onBudgets: () => void }) {
  const { txns, limits, now } = useStore();
  const [period, setPeriod] = useState<SpendPeriod>('month');
  const [pick, setPick] = useState(false);
  useEffect(() => { db.getMeta('homePeriod').then((v) => { if (v === 'day' || v === 'week' || v === 'month' || v === 'year') setPeriod(v); }).catch(() => {}); }, []);
  const choose = (p: SpendPeriod) => { setPeriod(p); setPick(false); db.setMeta('homePeriod', p).catch(() => {}); };
  const today = d.today.dayKey;
  const range = useMemo(() => {
    const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
    return period === 'day' ? { from: today, to: today } : period === 'week' ? { from: monday, to: today } : period === 'year' ? { from: `${today.slice(0, 4)}-01-01`, to: today } : { from: monthStart(today), to: today };
  }, [period, today]);
  const view = useMemo(() => (period === 'month' ? { spent: d.month.expensePaise, got: d.month.incomePaise } : (() => { const r = summarizeRange(txns, range.from, range.to); return { spent: r.expensePaise, got: r.incomePaise }; })()), [period, range, txns, d.month]);
  const [, chipLabel, title] = SPEND_PERIODS.find((x) => x[0] === period)!;
  // Monthly budget first; if only a weekly or daily limit was set, show that one instead of "Set a budget".
  const fallback = !d.budget ? (['week', 'day'] as const).map((p) => ({ p, limit: limits[p] })).find((x) => x.limit) : undefined;
  const fb = fallback ? (() => { const spent = spentIn(txns, fallback.p, now); const lim = fallback.limit!; return { monthlyPaise: lim, remainingPaise: lim - spent, usedPct: Math.round((spent / lim) * 100) }; })() : null;
  const b = d.budget ?? fb;
  const bLabel = d.budget ? '' : fallback ? (fallback.p === 'week' ? 'WEEKLY ' : 'DAILY ') : '';
  const safe = d.budget ? safeToSpendToday(d.budget, d.today.expensePaise) : null;
  const stat = (label: string, value: string, color = INK) => (
    <View style={{ flex: 1 }}>
      <Text style={{ color: SOFT, fontSize: 11.5 }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ color, fontSize: 16, fontWeight: '800', marginTop: 2 }}>{value}</Text>
    </View>
  );
  return (
    <LinearGradient colors={['#2B2820', '#141419', '#0E0E12']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ borderRadius: radius.lg + 4, padding: 16, borderWidth: 1, borderColor: 'rgba(217,184,114,0.35)', overflow: 'hidden' }}>
      <Coins />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, zIndex: 3 }}>
        <Text style={{ color: GOLD, fontSize: 11, fontWeight: '800', letterSpacing: 2 }}>{title}</Text>
        {/* Negative margins keep this row as tall as the label alone, so the card does not grow. */}
        <Tap onPress={() => setPick((v) => !v)} label={`Change period, now ${chipLabel}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: -9, height: 26, paddingHorizontal: 9, borderRadius: 13, borderWidth: 1, borderColor: pick ? GOLD : 'rgba(217,184,114,0.45)', backgroundColor: pick ? 'rgba(217,184,114,0.18)' : 'rgba(245,241,232,0.06)' }}>
          <Ionicons name="options-outline" size={14} color={GOLD} />
          <Text style={{ color: GOLD, fontSize: 11, fontWeight: '800' }}>{chipLabel}</Text>
          <Ionicons name={pick ? 'chevron-up' : 'chevron-down'} size={11} color={GOLD} />
        </Tap>
      </View>
      {pick ? (
        <View style={{ position: 'absolute', top: 38, left: 14, zIndex: 5, flexDirection: 'row', gap: 6, padding: 5, borderRadius: 999, backgroundColor: 'rgba(20,20,25,0.96)', borderWidth: 1, borderColor: 'rgba(217,184,114,0.5)' }}>
          {SPEND_PERIODS.map(([id, name]) => {
            const on = id === period;
            return (
              <Tap key={id} onPress={() => choose(id)} label={`Show ${name}`} style={{ height: 30, paddingHorizontal: 13, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? GOLD : 'transparent' }}>
                <Text style={{ color: on ? '#1B1608' : INK, fontWeight: '800', fontSize: 12.5 }}>{name}</Text>
              </Tap>
            );
          })}
        </View>
      ) : null}
      <AnimatedAmount paise={view.spent} style={{ color: INK, fontSize: 34, fontWeight: '800', letterSpacing: -0.8, marginTop: 4, marginRight: 80 }} />
      {b ? (() => {
        const over = b.remainingPaise < 0, hot = !over && b.usedPct >= 85;
        const tone = over ? '#F2766B' : hot ? '#F5A94E' : '#3CCB8F';
        return (
          <Tap onPress={onBudgets} label={`${bLabel.toLowerCase()}budget ${formatINR(b.monthlyPaise)}, spent ${formatINR(b.monthlyPaise - b.remainingPaise)}, ${over ? 'over by' : 'left'} ${formatINR(Math.abs(b.remainingPaise))}. Tap to change`}
            style={{ alignSelf: 'flex-start', maxWidth: '100%', marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: 'rgba(217,184,114,0.6)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
            <Ionicons name="wallet-outline" size={15} color={GOLD} />
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, color: SOFT, fontSize: 12 }}>
              {bLabel ? `${bLabel[0]}${bLabel.slice(1).toLowerCase()}`.trim() + ' ' : ''}Budget <Text style={{ color: INK, fontWeight: '800' }}>{formatINR(b.monthlyPaise)}</Text>
              {'  ·  '}Spent <Text style={{ color: GOLD, fontWeight: '800' }}>{formatINR(b.monthlyPaise - b.remainingPaise)}</Text>
              {'  ·  '}{over ? 'Over' : 'Left'} <Text style={{ color: tone, fontWeight: '800' }}>{formatINR(Math.abs(b.remainingPaise))}</Text>
            </Text>
          </Tap>
        );
      })()
      : (
        <Tap onPress={onBudgets} label="Set a budget" style={{ alignSelf: 'flex-start', marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: 'rgba(217,184,114,0.6)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
          <Ionicons name="add-circle-outline" size={15} color={GOLD} />
          <Text style={{ color: GOLD, fontWeight: '700', fontSize: 12.5 }}>Set a budget</Text>
        </Tap>
      )}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(245,241,232,0.1)' }}>
        {stat('Today', formatINR(d.today.expensePaise))}
        {stat(period === 'month' ? 'Received' : `Received · ${chipLabel.toLowerCase()}`, formatINR(view.got), '#3CCB8F')}
        {safe ? stat(safe.leftPaise < 0 ? 'Over today' : 'Safe today', formatINR(Math.abs(safe.leftPaise)), safe.leftPaise < 0 ? '#F2766B' : GOLD) : stat('Payments today', String(d.today.count))}
      </View>
    </LinearGradient>
  );
}

/** The month with what went out (red) and came in (green) under each date. Arrows change month; tap a day for its totals. An amber outline marks a regular payment that is due. */
function HomeCalendar({ today, onOpen }: { today: string; onOpen: () => void }) {
  const { colors } = useTheme();
  const { txns, now } = useStore();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState(today);
  const days = useMemo(() => monthDays(txns, month), [txns, month]);
  const dueDays = useMemo(() => new Set(recurringPayments(txns, now).map((r) => r.nextDay).filter((k) => k >= today)), [txns, now, today]);
  const lead = (new Date(`${month}-01T12:00:00Z`).getUTCDay() + 6) % 7; // Monday first
  const picked = days.find((x) => x.dayKey === sel);
  const short = (p: number) => { const r = Math.round(p / 100); return r >= 100_000 ? `${(r / 100_000).toFixed(1)}L` : r >= 1000 ? `${(r / 1000).toFixed(1)}k` : String(r); };
  const label = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const title = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const shift = (n: -1 | 1) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const next = new Date(Date.UTC(y, m - 1 + n, 1, 12)).toISOString().slice(0, 7);
    setMonth(next);
    setSel(next === today.slice(0, 7) ? today : `${next}-01`);
  };
  return (
    <Card style={{ gap: 4, paddingVertical: space.sm, paddingHorizontal: space.md, alignSelf: 'stretch' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm }}>
        <Tap onPress={() => shift(-1)} label="Previous month"><Ionicons name="chevron-back" size={22} color={colors.text} /></Tap>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{title}</Text>
        <Tap onPress={() => shift(1)} label="Next month"><Ionicons name="chevron-forward" size={22} color={colors.text} /></Tap>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((w) => <Text allowFontScaling={false} key={w} style={{ flex: 1, textAlign: 'center', color: colors.textMuted, fontSize: 11 }}>{w}</Text>)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {Array.from({ length: lead }, (_, i) => <View key={`x${i}`} style={{ width: `${100 / 7}%` }} />)}
        {days.map((x) => {
          const on = x.dayKey === sel, isToday = x.dayKey === today, due = dueDays.has(x.dayKey);
          return (
            <View key={x.dayKey} style={{ width: `${100 / 7}%`, padding: 1.5 }}>
              <Tap onPress={() => setSel(x.dayKey)} label={`${label(x.dayKey)}, spent ${formatINR(x.expensePaise)}${x.incomePaise ? `, received ${formatINR(x.incomePaise)}` : ''}`}
                style={{ height: 41, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.brand : 'transparent', borderWidth: due || isToday ? 1 : 0, borderColor: due ? colors.warning : colors.brand }}>
                <Text allowFontScaling={false} style={{ color: on ? colors.onBrand : colors.text, fontWeight: '700', fontSize: 13, lineHeight: 16 }}>{Number(x.dayKey.slice(8))}</Text>
                <Text allowFontScaling={false} numberOfLines={1} style={{ alignSelf: 'stretch', textAlign: 'center', color: on ? colors.onBrand : colors.expense, fontSize: 9.5, lineHeight: 11 }}>{x.expensePaise ? short(x.expensePaise) : ' '}</Text>
                <Text allowFontScaling={false} numberOfLines={1} style={{ alignSelf: 'stretch', textAlign: 'center', color: on ? colors.onBrand : colors.income, fontSize: 9.5, lineHeight: 11 }}>{x.incomePaise ? `+${short(x.incomePaise)}` : ' '}</Text>
              </Tap>
            </View>
          );
        })}
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6, paddingHorizontal: space.sm, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12.5 }}>{label(sel)}{sel === today ? ' · Today' : ''}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', marginTop: 2 }}>
            <Text style={{ color: colors.expense }}>Debit {formatINR(picked?.expensePaise ?? 0)}</Text>
            <Text style={{ color: colors.textMuted }}>  ·  </Text>
            <Text style={{ color: colors.income }}>Credit {formatINR(picked?.incomePaise ?? 0)}</Text>
          </Text>
        </View>
        <Tap onPress={onOpen} label="Open calendar" style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={{ color: colors.brand, fontWeight: '700', fontSize: 13 }}>Details</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.brand} />
        </Tap>
      </View>
    </Card>
  );
}

/** Insights sheet: this month's spending as a donut and a ranked list, opened from the Insights shortcut on Home. */
function InsightsSheet({ visible, today, onClose, onReports }: { visible: boolean; today: string; onClose: () => void; onReports: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns } = useStore();
  const cats = useMemo(() => categoryBreakdown(txns, monthStart(today), today), [txns, today]);
  const total = cats.reduce((a, c) => a + c.paise, 0);
  const PALETTE = [colors.brand, '#3CCB8F', '#5B8DEF', '#F2766B', '#B28DFF', '#F5A94E'];
  const shown = cats.slice(0, 6), rest = cats.slice(6).reduce((a, c) => a + c.paise, 0);
  const rows = [...shown.map((c, i) => ({ key: c.categoryId, name: CATEGORIES.find((x) => x.id === c.categoryId)?.label ?? 'Other', paise: c.paise, color: PALETTE[i]! })), ...(rest ? [{ key: 'rest', name: 'Everything else', paise: rest, color: colors.textMuted }] : [])];
  const month = new Date(`${today.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const R = 56, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close insights" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} />
      <View style={{ backgroundColor: colors.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '82%', paddingBottom: insets.bottom + 12 }}>
        <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: colors.border, marginTop: 10 }} />
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View>
              <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 }}>Insights</Text>
              <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>Where it went · {month}</Text>
            </View>
            <Tap onPress={onClose} label="Close"><Ionicons name="close" size={26} color={colors.text} /></Tap>
          </View>

          {rows.length ? (
            <>
              <View style={{ alignItems: 'center' }}>
                <View style={{ width: 168, height: 168, alignItems: 'center', justifyContent: 'center' }}>
                  <Svg width={168} height={168} viewBox="0 0 168 168" style={{ position: 'absolute' }}>
                    <G rotation={-90} origin="84, 84">
                      <Circle cx={84} cy={84} r={R} stroke={colors.cardAlt} strokeWidth={22} fill="none" />
                      {rows.map((r) => {
                        const len = (r.paise / total) * C, el = <Circle key={r.key} cx={84} cy={84} r={R} stroke={r.color} strokeWidth={22} fill="none" strokeDasharray={`${Math.max(0, len - 2)} ${C}`} strokeDashoffset={-offset} />;
                        offset += len;
                        return el;
                      })}
                    </G>
                  </Svg>
                  <Text style={{ color: colors.textMuted, fontSize: 11.5, fontWeight: '600' }}>Spent</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: colors.text, fontSize: 20, fontWeight: '800', maxWidth: 100, textAlign: 'center' }}>{formatINR(total)}</Text>
                </View>
              </View>
              <Card style={{ gap: space.md }}>
                {rows.map((r) => (
                  <View key={r.key} style={{ gap: 7 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: r.color }} />
                      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '600' }}>{r.name}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>{Math.round((r.paise / total) * 100)}%</Text>
                      <Text style={{ color: colors.text, fontWeight: '800', minWidth: 84, textAlign: 'right' }}>{formatINR(r.paise)}</Text>
                    </View>
                    <ShareBar pct={(r.paise / rows[0]!.paise) * 100} color={r.color} />
                  </View>
                ))}
              </Card>
            </>
          ) : (
            <View style={{ alignItems: 'center', gap: 8, paddingVertical: space.xl }}>
              <Ionicons name="pie-chart-outline" size={40} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, textAlign: 'center' }}>No spending yet this month. Your categories will show up here.</Text>
            </View>
          )}
          <Tap onPress={() => { onClose(); onReports(); }} label="Open full report" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.brand }}>
            <Text style={{ color: colors.brand, fontWeight: '800' }}>Open full report</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.brand} />
          </Tap>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Heading({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 }}>{title}</Text>
      {action && onPress ? <Tap onPress={onPress} label={action}><Text style={{ color: colors.brand, fontWeight: '700', fontSize: 13 }}>{action}</Text></Tap> : null}
    </View>
  );
}

export function LuxeHome({ d, onBudgets, onSeeAll, onReports, onPlanner }: { d: Dashboard; onBudgets: () => void; onSeeAll: () => void; onReports: () => void; onPlanner: (page?: Page) => void }) {
  const { colors, motion } = useTheme();
  const reduce = useReducedMotion() || motion.enterMs === 0;
  const { txns, now } = useStore();
  const [open, setOpen] = useState<Transaction | null>(null);
  const [insights, setInsights] = useState(false);
  const enter = (i: number) => (reduce ? undefined : FadeInDown.delay(80 + i * motion.staggerMs).duration(motion.enterMs));
  const today = d.today.dayKey;
  const due = useMemo(() => recurringPayments(txns, now).slice(0, 3), [txns, now]);
  const actions = [
    ['sparkles-outline', 'Ask', () => onPlanner('ask')], ['pie-chart-outline', 'Insights', () => setInsights(true)],
    ['receipt-outline', 'Bills', () => onPlanner('recurring')], ['flag-outline', 'Goals', () => onPlanner('goals')],
  ] as const;

  return (
    <>
      <Animated.View entering={enter(0)}><MoneyCard d={d} onBudgets={onBudgets} /></Animated.View>

      <Animated.View entering={enter(1)} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {actions.map(([icon, label, go]) => (
          <Tap key={label} onPress={go} label={label} style={{ alignItems: 'center', width: 76, gap: 8 }}>
            {label === 'Ask' ? (
              <AiTile />
            ) : (
              <View style={{ width: 58, height: 58, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={icon} size={24} color={colors.brand} />
              </View>
            )}
            <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
          </Tap>
        ))}
      </Animated.View>

      <PlusCard />

      {due.length ? (
        <Animated.View entering={enter(2)}>
          <Heading title="Coming up" action="All bills" onPress={() => onPlanner('recurring')} />
          <Card style={{ gap: space.md }}>
            {due.map((r) => (
              <View key={r.merchant + r.amountPaise} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 44, paddingVertical: 6, borderRadius: 12, backgroundColor: colors.cardAlt, alignItems: 'center' }}>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{Number(r.nextDay.slice(8))}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 10.5 }}>{new Date(`${r.nextDay}T12:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}</Text>
                </View>
                <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '600' }}>{r.merchant}</Text>
                <Text style={{ color: colors.text, fontWeight: '800' }}>{formatINR(r.amountPaise)}</Text>
              </View>
            ))}
          </Card>
        </Animated.View>
      ) : null}

      <Animated.View entering={enter(3)}>
        <Heading title="Calendar" action="Open" onPress={() => onPlanner('calendar')} />
        <HomeCalendar today={today} onOpen={() => onPlanner('calendar')} />
      </Animated.View>

      {d.recent.length ? (
        <Animated.View entering={enter(4)}>
          <Heading title="Recent" action="See all" onPress={onSeeAll} />
          <Card style={{ paddingVertical: 4 }}>
            {d.recent.slice(0, 5).map((t) => <TransactionRow key={t.id} t={t} showDate onPress={setOpen} />)}
          </Card>
        </Animated.View>
      ) : null}
      <TxnDetail t={open} onClose={() => setOpen(null)} />
      <InsightsSheet visible={insights} today={today} onClose={() => setInsights(false)} onReports={onReports} />
    </>
  );
}
