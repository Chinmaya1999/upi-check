import { Avatar } from '../components/Avatar';
import React, { useCallback, useState } from 'react';
import { Dimensions, FlatList, RefreshControl, ScrollView, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { newestFirst, addDays, contrastOn, formatINR, summarizeDay, type Dashboard } from '@upi/core';
import { useTheme, space } from '../theme';
import { useStore } from '../data/store';
import { Button, Card, Eyebrow, Skeleton, Tap, TxnShell } from '../components/ui';
import { SyncCard } from '../components/SyncCard';
import { ExpenseBanner } from '../components/ExpenseBanner';
import { AnimatedAmount } from '../components/AnimatedAmount';
import { BudgetRing, DailyBars } from '../components/Charts';
import { BudgetStrip } from '../components/BudgetStrip';
import { Insights } from '../components/Insights';
import { QuickActions, SafeToSpend, TodayStrip, TopCategories } from '../components/Prime';
import { Gullak } from '../components/Gullak';
import { TransactionRow } from '../components/TransactionRow';
import type { Profile } from '../data/session';
import type { Page } from './PlannerScreen';
import { LuxeHome } from '../components/Luxe';
import { PlusCard } from '../components/Plus';
import { FestivalBanner, FestivalOverlay } from '../components/Festival';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good Morning' : h < 17 ? 'Good Afternoon' : 'Good Evening';
};
/** "chinmaya kumar" -> "Chinmaya Kumar" (first letter of every word upper-case). */
const capitalize = (s: string) => s.trim().replace(/(^|\s)(\S)/g, (_, sp, c) => sp + c.toUpperCase());

type HomeActions = { onAdd: () => void; onSeeAll: () => void; onBudgets: () => void; onReports: () => void; onPlanner: (page?: Page) => void };

export function HomeScreen({ profile, onAdd, onSeeAll, onProfile, onBudgets, onReports, onPlanner }: { profile: Profile; onProfile: () => void } & HomeActions) {
  const { colors, motion, festival, design } = useTheme();
  const [day, setDay] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion() || motion.enterMs === 0;
  const { ready, txns, dashboard: d, refresh, error, server } = useStore();
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);

  const onRefresh = useCallback(async () => { setRefreshing(true); await refresh(); setRefreshing(false); }, [refresh]);
  const enter = (i: number) => (reduce ? undefined : FadeInDown.delay(120 + i * motion.staggerMs).duration(motion.enterMs));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    {/* Pinned header: stays put; only the body below scrolls. Wide strips inside it scroll sideways. */}
    <View style={{ paddingTop: insets.top + space.md, paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.md, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <Text style={{ color: colors.textMuted, fontSize: 14 }}>{greeting()}</Text>
          <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5 }}>{capitalize(profile.name).split(' ')[0]}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Tap onPress={onAdd} label="Add transaction" style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="add" size={24} color={colors.text} />
          </Tap>
          <Tap onPress={onProfile} label="Open profile"><Avatar name={profile.name} size={42} /></Tap>
        </View>
      </View>

      {ready && !error && txns.length > 0 && design.home === 'deck' ? <DeckStrip d={d} /> : null}
      {ready && !error && txns.length > 0 && design.home === 'timeline' ? <WeekStrip d={d} day={day} onDay={setDay} /> : null}
    </View>

    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: space.sm, paddingBottom: 120, paddingHorizontal: space.lg, gap: space.lg }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} progressBackgroundColor={colors.card} />}
    >
      {festival ? <FestivalBanner festival={festival} /> : null}

      {server.state === 'error' && server.offline ? (
        <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 16, padding: space.md }}>
          <Ionicons name="cloud-offline-outline" size={20} color={colors.textMuted} />
          <Text style={{ flex: 1, color: colors.textMuted, fontSize: 12.5, lineHeight: 17 }}>
            You're offline. New payments still appear live from your SMS and are saved on this phone. Backup resumes automatically when you're back online.
          </Text>
        </View>
      ) : null}

      {/* The luxe layout places its own, under the quick actions. */}
      {ready && !error && (design.home !== 'luxe' || txns.length === 0) ? <PlusCard /> : null}

      {!ready ? (
        <View style={{ gap: space.lg }}>
          <Skeleton h={170} r={28} /><Skeleton h={90} r={24} /><Skeleton h={190} r={24} />
        </View>
      ) : error ? (
        <Card><Text style={{ color: colors.expense, fontWeight: '700' }}>Couldn't read your local data</Text>
          <Text style={{ color: colors.textMuted, marginTop: 6 }}>{error}</Text></Card>
      ) : txns.length === 0 ? (
        <View style={{ gap: space.md }}>
          <SyncCard />
          <Button title="Add a transaction" variant="ghost" onPress={onAdd} />
        </View>
      ) : (
        <HomeBody d={d} onAdd={onAdd} onSeeAll={onSeeAll} onBudgets={onBudgets} onReports={onReports} onPlanner={onPlanner} enter={enter} day={day} />
      )}
    </ScrollView>
    {festival ? <FestivalOverlay festival={festival} /> : null}
    </View>
  );
}

type EnterFn = (i: number) => ReturnType<typeof FadeInDown.delay> | undefined;
/** Staggered entrance wrapper. Declared at module level so React keeps it mounted across re-renders. */
function A({ i, enter, children }: { i: number; enter: EnterFn; children: React.ReactNode }) {
  return <Animated.View entering={enter(i)}>{children}</Animated.View>;
}

/** The Home screen below the greeting. Its *structure* depends on the active design (classic, bento, minimal, compact, focus, deck, timeline, command). */
function HomeBody({ d, onAdd, onSeeAll, onBudgets, onReports, onPlanner, enter, day }: { d: Dashboard; enter: EnterFn; day: string | null } & HomeActions) {
  const { colors, design } = useTheme();
  const { txns } = useStore();
  const net = d.today.netPaise;
  const netText = `${net < 0 ? '−' : '+'}${formatINR(Math.abs(net))}`;
  const netColor = net < 0 ? colors.expense : colors.income;
  const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.65 } as const;

  const incomeCard = (
    <Card style={{ flex: 1, padding: space.md + 2 }}>
      <Eyebrow>Income today</Eyebrow>
      <AnimatedAmount paise={d.today.incomePaise} style={{ color: colors.income, fontSize: 22, fontWeight: '800', marginTop: 6 }} />
    </Card>
  );
  const netCard = (
    <Card style={{ flex: 1, padding: space.md + 2 }}>
      <Eyebrow>Net cash flow</Eyebrow>
      <Text {...fit} style={{ color: netColor, fontSize: 22, fontWeight: '800', marginTop: 6 }}>{netText}</Text>
    </Card>
  );
  const budgetNote = d.budget ? (
    <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: space.md, lineHeight: 19 }}>
      {d.budget.remainingPaise >= 0
        ? `${formatINR(d.budget.remainingPaise)} of ${formatINR(d.budget.monthlyPaise)} left · about ${formatINR(d.budget.safeDailyPaise)}/day for ${d.budget.daysLeft} days`
        : `You're ${formatINR(-d.budget.remainingPaise)} over your ${formatINR(d.budget.monthlyPaise)} budget`}
    </Text>
  ) : (
    <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: space.md }}>Set a monthly budget to track what's left.</Text>
  );
  const monthCard = (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        {d.budget ? (
          <BudgetRing pct={d.budget.usedPct}>
            <Text style={{ color: colors.text, fontSize: 21, fontWeight: '800' }}>{d.budget.usedPct}%</Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>used</Text>
          </BudgetRing>
        ) : null}
        <View style={{ flex: 1, gap: 10 }}>
          <Eyebrow>This month</Eyebrow>
          <View>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Spent</Text>
            <AnimatedAmount paise={d.month.expensePaise} style={{ color: colors.expense, fontSize: 24, fontWeight: '800' }} />
          </View>
          <View>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Received</Text>
            <AnimatedAmount paise={d.month.incomePaise} style={{ color: colors.income, fontSize: 24, fontWeight: '800' }} />
          </View>
        </View>
      </View>
      {budgetNote}
    </Card>
  );
  const chartCard = (
    <Card>
      <Eyebrow>Daily expenses · last 7 days</Eyebrow>
      <View style={{ marginTop: space.md }}><DailyBars days={d.last7Days} /></View>
    </Card>
  );
  const liveCard = (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="phone-portrait-outline" size={20} color={colors.textMuted} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>Live from your phone</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12.5, marginTop: 2, lineHeight: 18 }}>Read from your bank SMS and payment-app notifications.</Text>
      </View>
      {d.reviewCount > 0 && <Text style={{ color: colors.warning, fontWeight: '700', fontSize: 12 }}>{d.reviewCount} to review</Text>}
    </Card>
  );
  const recent = (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>Recent</Text>
        <Tap onPress={onSeeAll} label="See all transactions"><Text style={{ color: colors.brand, fontWeight: '700' }}>See all</Text></Tap>
      </View>
      <View>
        {d.recent.map((t, i) => (
          <TxnShell key={t.id} index={i} count={d.recent.length}><TransactionRow t={t} index={i} showDate /></TxnShell>
        ))}
      </View>
    </View>
  );

  // ── Bento: a mosaic of tiles with different sizes; the month tile is filled with the accent colour.
  if (design.home === 'luxe') return <LuxeHome d={d} onBudgets={onBudgets} onSeeAll={onSeeAll} onReports={onReports} onPlanner={onPlanner} />;

  if (design.home === 'bento') {
    const on = contrastOn(colors.brand);
    return (
      <>
        <ExpenseBanner d={d} />
        <A enter={enter} i={0}><BudgetStrip /></A>
        <A enter={enter} i={0}><Insights /></A>
        <A enter={enter} i={1}>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Card style={{ flex: 1.25, backgroundColor: colors.brand, justifyContent: 'space-between', minHeight: 150 }}>
              <Text style={{ color: on, opacity: 0.75, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>THIS MONTH</Text>
              <View>
                <Text style={{ color: on, opacity: 0.75, fontSize: 12 }}>Spent</Text>
                <Text {...fit} style={{ color: on, fontSize: 26, fontWeight: '800' }}>{formatINR(d.month.expensePaise)}</Text>
                <Text style={{ color: on, opacity: 0.75, fontSize: 12, marginTop: 6 }}>Received</Text>
                <Text {...fit} style={{ color: on, fontSize: 18, fontWeight: '800' }}>{formatINR(d.month.incomePaise)}</Text>
              </View>
            </Card>
            <View style={{ flex: 1, gap: space.md }}>{incomeCard}{netCard}</View>
          </View>
        </A>
        <A enter={enter} i={2}>{chartCard}</A>
        <A enter={enter} i={3}>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            {d.budget ? (
              <Card style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <BudgetRing pct={d.budget.usedPct} size={92}><Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>{d.budget.usedPct}%</Text></BudgetRing>
                <Eyebrow>Budget</Eyebrow>
              </Card>
            ) : null}
            <Card style={{ flex: 1, justifyContent: 'center', gap: 4 }}>
              <Ionicons name="phone-portrait-outline" size={22} color={colors.textMuted} />
              <Text style={{ color: colors.text, fontWeight: '700' }}>Live from phone</Text>
              <Text style={{ color: d.reviewCount ? colors.warning : colors.textMuted, fontSize: 12.5 }}>{d.reviewCount ? `${d.reviewCount} to review` : 'All reviewed'}</Text>
            </Card>
          </View>
        </A>
        <A enter={enter} i={4}>{recent}</A>
      </>
    );
  }

  // ── Minimal: no boxes at all. Big type, one quiet line of numbers, a bare chart, plain rows.
  if (design.home === 'minimal') {
    const cell = (label: string, value: string, color: string) => (
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.textMuted, fontSize: 11.5, letterSpacing: 0.6 }}>{label.toUpperCase()}</Text>
        <Text {...fit} style={{ color, fontSize: 18, fontWeight: '700', marginTop: 3 }}>{value}</Text>
      </View>
    );
    return (
      <>
        <ExpenseBanner d={d} />
        <A enter={enter} i={0}>
          <View style={{ flexDirection: 'row', gap: space.lg, paddingVertical: space.md, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border }}>
            {cell('Income today', formatINR(d.today.incomePaise), colors.income)}
            {cell('Net', netText, netColor)}
            {cell('This month', formatINR(d.month.expensePaise), colors.text)}
          </View>
        </A>
        <A enter={enter} i={1}><BudgetStrip /></A>
        <A enter={enter} i={1}><Insights /></A>
        <A enter={enter} i={2}>
          <View>
            <Eyebrow>Last 7 days</Eyebrow>
            <View style={{ marginTop: space.md }}><DailyBars days={d.last7Days} /></View>
          </View>
        </A>
        <A enter={enter} i={3}>{recent}</A>
      </>
    );
  }

  // ── Compact: one dense summary card instead of several, then the list.
  if (design.home === 'compact') {
    const col = (label: string, value: string, color: string, last?: boolean) => (
      <View style={{ flex: 1, paddingLeft: space.sm, borderLeftWidth: last === undefined ? 0 : 1, borderLeftColor: colors.border }}>
        <Text style={{ color: colors.textMuted, fontSize: 10.5, letterSpacing: 0.6 }}>{label}</Text>
        <Text {...fit} style={{ color, fontSize: 15, fontWeight: '800', marginTop: 2 }}>{value}</Text>
      </View>
    );
    return (
      <>
        <A enter={enter} i={0}>
          <Card>
            <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 1 }}>SPENT TODAY</Text>
            <AnimatedAmount paise={d.today.expensePaise} style={{ color: colors.text, fontSize: 36, fontWeight: '800', letterSpacing: -0.5, marginVertical: 2 }} />
            <View style={{ flexDirection: 'row', marginTop: space.md }}>
              {col('INCOME', formatINR(d.today.incomePaise), colors.income)}
              {col('NET', netText, netColor, false)}
              {col('MONTH SPENT', formatINR(d.month.expensePaise), colors.expense, false)}
              {col('MONTH IN', formatINR(d.month.incomePaise), colors.income, false)}
            </View>
          </Card>
        </A>
        <A enter={enter} i={1}><BudgetStrip /></A>
        <A enter={enter} i={1}><Insights /></A>
        <A enter={enter} i={2}>{chartCard}</A>
        <A enter={enter} i={3}>{recent}</A>
      </>
    );
  }

  // ── Focus: a single large ring in the middle of the screen.
  if (design.home === 'focus') {
    const pct = d.budget ? d.budget.usedPct : d.yesterday.expensePaise > 0 ? Math.min(100, Math.round((d.today.expensePaise / d.yesterday.expensePaise) * 100)) : 0;
    return (
      <>
        <A enter={enter} i={0}>
          <View style={{ alignItems: 'center', paddingVertical: space.lg, gap: space.md }}>
            <BudgetRing pct={pct} size={230}>
              <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600' }}>{d.today.expensePaise === 0 ? 'No spending today' : 'You spent'}</Text>
              <AnimatedAmount paise={d.today.expensePaise} style={{ color: colors.text, fontSize: 36, fontWeight: '800', letterSpacing: -1 }} />
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>{d.budget ? `${d.budget.usedPct}% of monthly budget` : 'today'}</Text>
            </BudgetRing>
            {d.changeVsYesterdayPct !== null && d.changeVsYesterdayPct !== 0 ? (
              <Text style={{ color: d.changeVsYesterdayPct > 0 ? colors.expense : colors.income, fontWeight: '700' }}>
                {Math.abs(d.changeVsYesterdayPct)}% {d.changeVsYesterdayPct > 0 ? 'more' : 'less'} than yesterday
              </Text>
            ) : null}
          </View>
        </A>
        <A enter={enter} i={1}>
          <Card style={{ flexDirection: 'row' }}>
            {[['Income today', formatINR(d.today.incomePaise), colors.income], ['Net today', netText, netColor], ['This month', formatINR(d.month.expensePaise), colors.text]].map(([k, v, c]) => (
              <View key={k} style={{ flex: 1, alignItems: 'center' }}>
                <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>{k}</Text>
                <Text {...fit} style={{ color: c, fontSize: 16, fontWeight: '800', marginTop: 3 }}>{v}</Text>
              </View>
            ))}
          </Card>
        </A>
        <A enter={enter} i={2}><Insights /></A>
        <A enter={enter} i={2}>{chartCard}</A>
        <A enter={enter} i={3}>{recent}</A>
      </>
    );
  }

  // ── Deck: the swipeable number cards live in the pinned header; the body is insights, a chart and the list.
  if (design.home === 'deck') {
    return (
      <>
        <A enter={enter} i={0}><BudgetStrip /></A>
        <A enter={enter} i={0}><Insights /></A>
        <A enter={enter} i={1}>{chartCard}</A>
        <A enter={enter} i={2}>{recent}</A>
      </>
    );
  }

  // ── Timeline: the pinned week strip picks a day; the day is a vertical timeline with a rail and dots.
  if (design.home === 'timeline') {
    const key = day ?? d.today.dayKey;
    const list = txns.filter((t) => t.dayKey === key && t.status !== 'failed').sort(newestFirst);
    const sum = list.reduce((a, t) => (t.direction === 'debit' ? { ...a, d: a.d + t.amountPaise } : { ...a, c: a.c + t.amountPaise }), { d: 0, c: 0 });
    return (
      <>
        <A enter={enter} i={0}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <View>
              <Text style={{ color: colors.textMuted, fontSize: 12, letterSpacing: 1, fontWeight: '700' }}>{day && day !== d.today.dayKey ? new Date(`${key}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase() : 'TODAY'}</Text>
              <Text {...fit} style={{ color: colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1 }}>{formatINR(sum.d)}</Text>
            </View>
            <Text style={{ color: colors.income, fontWeight: '800', fontSize: 15 }}>+{formatINR(sum.c)}</Text>
          </View>
        </A>
        <A enter={enter} i={1}><BudgetStrip /></A>
        <A enter={enter} i={1}><Insights /></A>
        <View>
          {list.length === 0 ? <Text style={{ color: colors.textMuted, paddingVertical: space.lg }}>No transactions on this day.</Text> : null}
          {list.map((t, i) => (
            <View key={t.id} style={{ flexDirection: 'row' }}>
              <View style={{ width: 22, alignItems: 'center' }}>
                <View style={{ width: 2, flex: 1, backgroundColor: i === 0 ? 'transparent' : colors.border }} />
                <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: t.direction === 'debit' ? colors.expense : colors.income, borderWidth: 2, borderColor: colors.bg }} />
                <View style={{ width: 2, flex: 1, backgroundColor: i === list.length - 1 ? 'transparent' : colors.border }} />
              </View>
              <View style={{ flex: 1 }}><TransactionRow t={t} index={i} /></View>
            </View>
          ))}
        </View>
        <Tap onPress={onSeeAll} label="See all transactions"><Text style={{ color: colors.brand, fontWeight: '700', textAlign: 'center' }}>See all transactions</Text></Tap>
      </>
    );
  }

  // ── Command: safe-to-spend first, then shortcuts, today's money and where it went.
  if (design.home === 'command') {
    return (
      <>
        <A enter={enter} i={0}><SafeToSpend d={d} onBudgets={onBudgets} /></A>
        <A enter={enter} i={1}><QuickActions onAdd={onAdd} onHistory={onSeeAll} onBudgets={onBudgets} onReports={onReports} onPlanner={onPlanner} /></A>
        <A enter={enter} i={1}><TodayStrip d={d} /></A>
        <A enter={enter} i={2}><TopCategories todayKey={d.today.dayKey} onReports={onReports} /></A>
        <A enter={enter} i={2}><BudgetStrip /></A>
        <A enter={enter} i={2}><Insights /></A>
        <A enter={enter} i={3}>{chartCard}</A>
        <A enter={enter} i={3}>{recent}</A>
      </>
    );
  }

  // ── Gullak: the month's money as a pot that drains, then a coin for every day.
  if (design.home === 'gullak') {
    return (
      <>
        <A enter={enter} i={0}><Gullak d={d} onBudgets={onBudgets} /></A>
        <A enter={enter} i={1}><QuickActions onAdd={onAdd} onHistory={onSeeAll} onBudgets={onBudgets} onReports={onReports} onPlanner={onPlanner} /></A>
        <A enter={enter} i={2}><TopCategories todayKey={d.today.dayKey} onReports={onReports} /></A>
        <A enter={enter} i={2}><Insights /></A>
        <A enter={enter} i={3}>{recent}</A>
      </>
    );
  }

  // ── Classic (and the default for any unknown value): banner, two small cards, month card, chart, list.
  return (
    <>
      <ExpenseBanner d={d} />
      <A enter={enter} i={0}><BudgetStrip /></A>
        <A enter={enter} i={0}><Insights /></A>
      <Animated.View entering={enter(0)} style={{ flexDirection: 'row', gap: space.md }}>{incomeCard}{netCard}</Animated.View>
      <A enter={enter} i={1}>{monthCard}</A>
      <A enter={enter} i={2}>{chartCard}</A>
      <A enter={enter} i={3}>{liveCard}</A>
      {recent}
    </>
  );
}

/** Deck: big number cards that swipe sideways (pinned under the greeting). */
function DeckStrip({ d }: { d: Dashboard }) {
  const { colors, design } = useTheme();
  const w = Math.min(300, Dimensions.get('window').width * 0.74);
  const net = d.today.netPaise;
  const cards: { k: string; v: string; sub: string; bg?: boolean; color: string }[] = [
    { k: 'SPENT TODAY', v: formatINR(d.today.expensePaise), sub: d.changeVsYesterdayPct === null ? 'No spending yesterday' : `${Math.abs(d.changeVsYesterdayPct)}% ${d.changeVsYesterdayPct > 0 ? 'more' : 'less'} than yesterday`, bg: true, color: '#fff' },
    { k: 'THIS MONTH', v: formatINR(d.month.expensePaise), sub: `${formatINR(d.month.incomePaise)} received`, color: colors.expense },
    { k: 'NET TODAY', v: `${net < 0 ? '−' : '+'}${formatINR(Math.abs(net))}`, sub: `Income ${formatINR(d.today.incomePaise)}`, color: net < 0 ? colors.expense : colors.income },
    ...(d.budget ? [{ k: 'BUDGET LEFT', v: formatINR(Math.max(0, d.budget.remainingPaise)), sub: `${d.budget.usedPct}% used · ${d.budget.daysLeft} days left`, color: colors.text }] : []),
  ];
  return (
    <View style={{ marginHorizontal: -space.lg }}>
      <FlatList horizontal data={cards} keyExtractor={(c) => c.k} showsHorizontalScrollIndicator={false} snapToInterval={w + 12} decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: space.lg, gap: 12 }}
        renderItem={({ item }) => (
          <View style={{ width: w, height: 118, borderRadius: design.shape.card, overflow: 'hidden', padding: 16, justifyContent: 'space-between', backgroundColor: item.bg ? undefined : colors.card, borderWidth: item.bg ? 0 : 1, borderColor: colors.border }}>
            {item.bg ? <LinearGradient colors={design.hero.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} /> : null}
            <Text style={{ color: item.bg ? 'rgba(255,255,255,0.8)' : colors.textMuted, fontSize: 11.5, fontWeight: '800', letterSpacing: 1.2 }}>{item.k}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ color: item.color, fontSize: 32, fontWeight: '800', letterSpacing: -0.8 }}>{item.v}</Text>
            <Text numberOfLines={1} style={{ color: item.bg ? 'rgba(255,255,255,0.85)' : colors.textMuted, fontSize: 12 }}>{item.sub}</Text>
          </View>
        )} />
    </View>
  );
}

/** Timeline: the last 14 days as a sideways strip; tap one to see that day. */
function WeekStrip({ d, day, onDay }: { d: Dashboard; day: string | null; onDay: (k: string | null) => void }) {
  const { colors, design } = useTheme();
  const { txns } = useStore();
  const days = React.useMemo(() => Array.from({ length: 30 }, (_, i) => { const k = addDays(d.today.dayKey, -i); return { k, s: summarizeDay(txns, k) }; }), [d.today.dayKey, txns]);
  const max = Math.max(1, ...days.map((x) => x.s.grossExpensePaise));
  const sel = day ?? d.today.dayKey;
  return (
    <View style={{ marginHorizontal: -space.lg }}>
      <FlatList horizontal data={days} keyExtractor={(x) => x.k} showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: 8 }}
        renderItem={({ item }) => {
          const on = item.k === sel;
          const dt = new Date(`${item.k}T12:00:00Z`);
          return (
            <Tap onPress={() => onDay(item.k === d.today.dayKey ? null : item.k)} label={`Show ${item.k}`}
              style={{ width: 56, paddingVertical: 10, borderRadius: design.shape.control + 4, alignItems: 'center', gap: 4, backgroundColor: on ? colors.brand : colors.card, borderWidth: on ? 0 : 1, borderColor: colors.border }}>
              <Text style={{ color: on ? colors.onBrand : colors.textMuted, fontSize: 10.5, fontWeight: '700' }}>{dt.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }).toUpperCase()}</Text>
              <Text style={{ color: on ? colors.onBrand : colors.text, fontSize: 19, fontWeight: '800' }}>{dt.getUTCDate()}</Text>
              <View style={{ width: 6, height: 24, borderRadius: 3, backgroundColor: on ? 'rgba(255,255,255,0.25)' : colors.cardAlt, justifyContent: 'flex-end', overflow: 'hidden' }}>
                <View style={{ height: `${Math.round((item.s.grossExpensePaise / max) * 100)}%`, backgroundColor: on ? colors.onBrand : colors.expense }} />
              </View>
            </Tap>
          );
        }} />
    </View>
  );
}
