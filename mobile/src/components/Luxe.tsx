import React, { useEffect, useMemo, useState } from 'react';
import { PlusCard } from './Plus';
import { Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient as SvgGradient, Stop, Text as SvgText } from 'react-native-svg';
import { CATEGORIES, categoryBreakdown, formatINR, monthStart, recurringPayments, safeToSpendToday, type Dashboard, type Transaction } from '@upi/core';
import { TxnDetail } from './TxnDetail';
import { radius, space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { AnimatedAmount } from './AnimatedAmount';
import { TransactionRow } from './TransactionRow';
import { ShareBar } from './Viz';
import { Card, Tap } from './ui';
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
    <Animated.View style={[{ position: 'absolute', right: 14, top: 14 }, float]} pointerEvents="none">
      <Svg width={96} height={104}>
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

function MoneyCard({ d, onBudgets }: { d: Dashboard; onBudgets: () => void }) {
  const b = d.budget;
  const safe = b ? safeToSpendToday(b, d.today.expensePaise) : null;
  const stat = (label: string, value: string, color = INK) => (
    <View style={{ flex: 1 }}>
      <Text style={{ color: SOFT, fontSize: 11.5 }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ color, fontSize: 17, fontWeight: '800', marginTop: 3 }}>{value}</Text>
    </View>
  );
  return (
    <LinearGradient colors={['#2B2820', '#141419', '#0E0E12']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ borderRadius: radius.lg + 4, padding: 22, borderWidth: 1, borderColor: 'rgba(217,184,114,0.35)', overflow: 'hidden' }}>
      <Coins />
      <Text style={{ color: GOLD, fontSize: 11, fontWeight: '800', letterSpacing: 2 }}>SPENT THIS MONTH</Text>
      <AnimatedAmount paise={d.month.expensePaise} style={{ color: INK, fontSize: 40, fontWeight: '800', letterSpacing: -1, marginTop: 8, marginRight: 90 }} />
      {b ? (
        <View style={{ marginTop: 12, marginRight: 90, gap: 6 }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(245,241,232,0.14)', overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, b.usedPct)}%`, height: '100%', backgroundColor: b.remainingPaise < 0 ? '#F2766B' : GOLD }} />
          </View>
          <Text style={{ color: SOFT, fontSize: 12 }}>{b.remainingPaise < 0 ? `${formatINR(-b.remainingPaise)} over budget` : `${formatINR(b.remainingPaise)} left of ${formatINR(b.monthlyPaise)}`}</Text>
        </View>
      ) : (
        <Tap onPress={onBudgets} label="Set a monthly budget" style={{ alignSelf: 'flex-start', marginTop: 12, borderWidth: 1, borderColor: 'rgba(217,184,114,0.6)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
          <Text style={{ color: GOLD, fontWeight: '700', fontSize: 12.5 }}>Set a monthly budget</Text>
        </Tap>
      )}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 22, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(245,241,232,0.1)' }}>
        {stat('Today', formatINR(d.today.expensePaise))}
        {stat('Received', formatINR(d.month.incomePaise), '#3CCB8F')}
        {safe ? stat(safe.leftPaise < 0 ? 'Over today' : 'Safe today', formatINR(Math.abs(safe.leftPaise)), safe.leftPaise < 0 ? '#F2766B' : GOLD) : stat('Payments today', String(d.today.count))}
      </View>
    </LinearGradient>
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
  const enter = (i: number) => (reduce ? undefined : FadeInDown.delay(80 + i * motion.staggerMs).duration(motion.enterMs));
  const today = d.today.dayKey;
  const top = useMemo(() => categoryBreakdown(txns, monthStart(today), today).slice(0, 3), [txns, today]);
  const due = useMemo(() => recurringPayments(txns, now).slice(0, 3), [txns, now]);
  const actions = [
    ['sparkles-outline', 'Ask', () => onPlanner('ask')], ['wallet-outline', 'Budgets', onBudgets],
    ['receipt-outline', 'Bills', () => onPlanner('recurring')], ['flag-outline', 'Goals', () => onPlanner('goals')],
  ] as const;
  const max = top[0]?.paise || 1;

  return (
    <>
      <Animated.View entering={enter(0)}><MoneyCard d={d} onBudgets={onBudgets} /></Animated.View>

      <Animated.View entering={enter(1)} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {actions.map(([icon, label, go]) => (
          <Tap key={label} onPress={go} label={label} style={{ alignItems: 'center', width: 76, gap: 8 }}>
            <View style={{ width: 58, height: 58, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={icon} size={24} color={colors.brand} />
            </View>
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

      {top.length ? (
        <Animated.View entering={enter(3)}>
          <Heading title="Where it went" action="Insights" onPress={onReports} />
          <Card style={{ gap: space.md }}>
            {top.map((s) => (
              <View key={s.categoryId} style={{ gap: 7 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>{CATEGORIES.find((c) => c.id === s.categoryId)?.label ?? 'Other'}</Text>
                  <Text style={{ color: colors.textMuted, fontWeight: '700' }}>{formatINR(s.paise)}</Text>
                </View>
                <ShareBar pct={(s.paise / max) * 100} color={colors.brand} />
              </View>
            ))}
          </Card>
        </Animated.View>
      ) : null}

      {d.recent.length ? (
        <Animated.View entering={enter(4)}>
          <Heading title="Recent" action="See all" onPress={onSeeAll} />
          <Card style={{ paddingVertical: 4 }}>
            {d.recent.slice(0, 5).map((t) => <TransactionRow key={t.id} t={t} showDate onPress={setOpen} />)}
          </Card>
        </Animated.View>
      ) : null}
      <TxnDetail t={open} onClose={() => setOpen(null)} />
    </>
  );
}
