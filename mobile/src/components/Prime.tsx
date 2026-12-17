import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORIES, categoryBreakdown, formatINR, monthStart, safeToSpendToday, type Dashboard } from '@upi/core';
import { radius, space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { AnimatedAmount } from './AnimatedAmount';
import { Card, Eyebrow, Tap } from './ui';
import { ShareBar } from './Viz';

/** Blocks of the "command" Home layout (PaisaDuniya Prime). */

const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.65 } as const;
const WHITE = '#FFFFFF';
const SOFT = 'rgba(255,255,255,0.76)';

/** The one number to act on. Without a budget there is nothing "safe" to quote, so it shows the month's spend and asks for one. */
export function SafeToSpend({ d, onBudgets }: { d: Dashboard; onBudgets: () => void }) {
  const { design } = useTheme();
  const b = d.budget;
  const safe = b ? safeToSpendToday(b, d.today.expensePaise) : null;
  const overMonth = !!b && b.remainingPaise < 0;
  const overDay = !!safe && safe.leftPaise < 0;
  const label = !safe ? 'SPENT THIS MONTH' : overMonth ? 'OVER BUDGET THIS MONTH' : overDay ? "OVER TODAY'S SHARE" : 'SAFE TO SPEND TODAY';
  const amount = !safe ? d.month.expensePaise : overMonth ? -b!.remainingPaise : Math.abs(safe.leftPaise);
  const used = safe && safe.allowancePaise > 0 ? Math.min(100, (d.today.expensePaise / safe.allowancePaise) * 100) : 100;
  return (
    <LinearGradient colors={design.hero.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: radius.lg + 4, padding: 22 }}>
      <Text style={{ color: SOFT, fontSize: 12, fontWeight: '800', letterSpacing: 1.2 }}>{label}</Text>
      <AnimatedAmount paise={amount} style={{ color: overMonth || overDay ? '#FFC9C9' : WHITE, fontSize: 44, fontWeight: '800', letterSpacing: -1, marginTop: 4 }} />
      {safe && b ? (
        <>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.2)', marginTop: 14, overflow: 'hidden' }}>
            <View style={{ width: `${used}%`, height: '100%', backgroundColor: overDay ? '#FFA8A8' : WHITE }} />
          </View>
          <Text style={{ color: SOFT, fontSize: 12.5, marginTop: 8 }}>
            {formatINR(d.today.expensePaise)} of {formatINR(safe.allowancePaise)} used today
          </Text>
          <Text style={{ color: SOFT, fontSize: 12.5, marginTop: 2 }}>
            {overMonth ? `Budget ${formatINR(b.monthlyPaise)}` : `${formatINR(b.remainingPaise)} left`} · {b.daysLeft} {b.daysLeft === 1 ? 'day' : 'days'} to go
          </Text>
        </>
      ) : (
        <Tap onPress={onBudgets} label="Set a monthly budget" style={{ alignSelf: 'flex-start', marginTop: 14, backgroundColor: WHITE, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }}>
          <Text style={{ color: '#0B1F3A', fontWeight: '800', fontSize: 13 }}>Set a budget to see what's safe today</Text>
        </Tap>
      )}
    </LinearGradient>
  );
}

export function QuickActions({ onAdd, onHistory, onBudgets, onReports, onPlanner }: { onAdd: () => void; onHistory: () => void; onBudgets: () => void; onReports: () => void; onPlanner: () => void }) {
  const { colors } = useTheme();
  const items = [
    ['add', 'Add', onAdd], ['swap-vertical', 'History', onHistory], ['wallet-outline', 'Budgets', onBudgets], ['stats-chart-outline', 'Reports', onReports], ['calendar-outline', 'Planner', onPlanner],
  ] as const;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {items.map(([icon, name, go]) => (
        <Tap key={name} onPress={go} label={name} style={{ alignItems: 'center', gap: 6, width: 62 }}>
          <View style={{ width: 54, height: 54, borderRadius: radius.md + 4, backgroundColor: colors.brand + '22', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon} size={24} color={colors.brand} />
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>{name}</Text>
        </Tap>
      ))}
    </View>
  );
}

export function TodayStrip({ d }: { d: Dashboard }) {
  const { colors } = useTheme();
  const net = d.today.netPaise;
  const cells = [
    ['Spent today', formatINR(d.today.expensePaise), colors.expense],
    ['Received', formatINR(d.today.incomePaise), colors.income],
    ['Net', `${net < 0 ? '−' : '+'}${formatINR(Math.abs(net))}`, net < 0 ? colors.expense : colors.income],
  ] as const;
  return (
    <Card style={{ flexDirection: 'row', gap: space.sm, paddingHorizontal: space.md }}>
      {cells.map(([k, v, c]) => (
        <View key={k} style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>{k}</Text>
          <Text {...fit} style={{ color: c, fontSize: 17, fontWeight: '800', marginTop: 3 }}>{v}</Text>
        </View>
      ))}
    </Card>
  );
}

/** This month's four biggest categories. Hidden until there is spending to show. */
export function TopCategories({ todayKey, onReports }: { todayKey: string; onReports: () => void }) {
  const { colors } = useTheme();
  const { txns } = useStore();
  const all = useMemo(() => categoryBreakdown(txns, monthStart(todayKey), todayKey), [txns, todayKey]);
  if (!all.length) return null;
  const total = all.reduce((a, x) => a + x.paise, 0);
  return (
    <Card style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Eyebrow>Where it went this month</Eyebrow>
        <Tap onPress={onReports} label="Open reports"><Text style={{ color: colors.brand, fontWeight: '700' }}>Reports</Text></Tap>
      </View>
      {all.slice(0, 4).map((x, i) => {
        const cat = CATEGORIES.find((c) => c.id === x.categoryId) ?? CATEGORIES[CATEGORIES.length - 1]!;
        const pct = Math.round((x.paise / total) * 100);
        return (
          <View key={x.categoryId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: cat.color, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={cat.icon as never} size={17} color={WHITE} />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{cat.label}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 12.5, fontWeight: '600' }}>{formatINR(x.paise)} · {pct}%</Text>
              </View>
              <ShareBar pct={pct} color={cat.color} delay={i * 100} />
            </View>
          </View>
        );
      })}
    </Card>
  );
}
