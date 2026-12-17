import React, { useEffect, useMemo } from 'react';
import { Text, View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { ClipPath, Defs, Path, Rect } from 'react-native-svg';
import { addDays, formatINR, monthStart, summarizeDay, type Dashboard } from '@upi/core';
import { space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { Card, Eyebrow, Tap } from './ui';
import { Muted } from './form';

/** Home "gullak" layout: the month's money is a clay pot that drains as you spend, with one coin per day below it. */

const APath = Animated.createAnimatedComponent(Path);
const POT = 'M74 34 H146 L140 52 C184 68 206 104 206 144 C206 196 166 226 110 226 C54 226 14 196 14 144 C14 104 36 68 80 52 Z';
const TOP = 56, BOTTOM = 226;

export function Gullak({ d, onBudgets }: { d: Dashboard; onBudgets: () => void }) {
  const { colors, motion } = useTheme();
  const reduce = useReducedMotion() || !motion.orbs;
  const b = d.budget;
  const left = b ? Math.max(0, Math.min(1, b.remainingPaise / b.monthlyPaise)) : 0;
  const level = useSharedValue(0);
  const phase = useSharedValue(0);
  useEffect(() => { level.value = reduce ? left : withTiming(left, { duration: 1400, easing: Easing.out(Easing.cubic) }); }, [left, reduce, level]);
  useEffect(() => { if (!reduce) phase.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.linear }), -1); }, [reduce, phase]);
  const wave = (shift: number) => {
    'worklet';
    const y = BOTTOM - (BOTTOM - TOP) * level.value;
    const a = level.value > 0 && level.value < 1 ? 6 : 0;
    let p = 'M0 230';
    for (let x = 0; x <= 220; x += 11) p += ` L${x} ${y + a * Math.sin((x / 110 + phase.value * 2 + shift) * Math.PI)}`;
    return `${p} L220 230 Z`;
  };
  const back = useAnimatedProps(() => ({ d: wave(1) }));
  const front = useAnimatedProps(() => ({ d: wave(0) }));
  const fill = left > 0.5 ? colors.income : left > 0.2 ? colors.warning : colors.expense;

  return (
    <View style={{ alignItems: 'center', gap: space.sm }}>
      <View accessible accessibilityLabel={b ? `${formatINR(Math.max(0, b.remainingPaise))} left of your monthly budget` : 'No monthly budget set'} style={{ width: 250, height: 260 }}>
        <Svg width={250} height={260} viewBox="0 0 220 232">
          <Defs><ClipPath id="pot"><Path d={POT} /></ClipPath></Defs>
          <Path d={POT} fill={colors.cardAlt} />
          <APath animatedProps={back} fill={fill} opacity={0.45} clipPath="url(#pot)" />
          <APath animatedProps={front} fill={fill} opacity={0.9} clipPath="url(#pot)" />
          <Path d={POT} fill="none" stroke={colors.brand} strokeWidth={5} strokeLinejoin="round" />
          <Rect x={88} y={14} width={44} height={8} rx={4} fill={colors.brand} />
        </Svg>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 112, alignItems: 'center' }}>
          {b ? (
            <View style={{ alignItems: 'center', backgroundColor: colors.card, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, maxWidth: 190 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: colors.text, fontSize: 28, fontWeight: '800' }}>{formatINR(Math.abs(b.remainingPaise))}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{b.remainingPaise >= 0 ? `left for ${b.daysLeft} days` : 'over budget'}</Text>
            </View>
          ) : (
            <Tap onPress={onBudgets} label="Set a monthly budget" style={{ backgroundColor: colors.brand, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11 }}>
              <Text style={{ color: colors.onBrand, fontWeight: '800' }}>Fill your gullak</Text>
            </Tap>
          )}
        </View>
      </View>
      <Muted>{b ? `${formatINR(d.today.expensePaise)} spent today · ${formatINR(b.safeDailyPaise)} a day keeps you on track` : 'Set a monthly budget and watch what is left.'}</Muted>
      {b ? <Coins d={d} /> : null}
    </View>
  );
}

/** One coin per day of the month: green within that day's share of the budget, red above it, hollow still to come. */
function Coins({ d }: { d: Dashboard }) {
  const { colors } = useTheme();
  const { txns } = useStore();
  const today = d.today.dayKey;
  const count = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).getUTCDate();
  const spent = useMemo(() => Array.from({ length: count }, (_, i) => { const k = addDays(monthStart(today), i); return { k, p: summarizeDay(txns, k).expensePaise }; }), [txns, today, count]);
  const share = d.budget!.monthlyPaise / count;
  const good = spent.filter((x) => x.k <= today && x.p <= share).length;
  return (
    <Card style={{ alignSelf: 'stretch', gap: space.md }}>
      <Eyebrow>{`${good} good ${good === 1 ? 'day' : 'days'} this month`}</Eyebrow>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, justifyContent: 'center' }}>
        {spent.map((x) => {
          const future = x.k > today;
          return (
            <View key={x.k} style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: future ? 'transparent' : x.p <= share ? colors.income : colors.expense, borderWidth: future || x.k === today ? 2 : 0, borderColor: x.k === today ? colors.text : colors.border }}>
              <Text style={{ color: future ? colors.textMuted : '#fff', fontSize: 11, fontWeight: '800' }}>{Number(x.k.slice(8))}</Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}
