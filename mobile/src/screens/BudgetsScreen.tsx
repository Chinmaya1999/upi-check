import React, { useEffect, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { formatINR } from '@upi/core';
import { space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { PERIOD_LABEL, statuses, type BudgetStatus, type Period } from '../data/budgets';
import { Button, Card, Eyebrow, Tap } from '../components/ui';
import { AnimatedAmount } from '../components/AnimatedAmount';
import { ExtraBudgets } from '../components/ExtraBudgets';
import { Chips, Muted } from '../components/form';

const GOLD = '#D9B872', INK = '#F5F1E8', SOFT = 'rgba(245,241,232,0.62)', HAIR = 'rgba(245,241,232,0.12)';
const META: Record<Period, { icon: string; sub: string; hint: string; presets: number[] }> = {
  day: { icon: 'sunny-outline', sub: 'Resets every midnight', hint: '500', presets: [200, 500, 1000, 2000] },
  week: { icon: 'calendar-outline', sub: 'Monday to Sunday', hint: '3000', presets: [1500, 3000, 5000, 10000] },
  month: { icon: 'moon-outline', sub: 'Resets on the 1st', hint: '10000', presets: [5000, 10000, 20000, 50000] },
};
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Gold progress ring that fills on open. Turns amber near the limit and red over it. */
function GoldRing({ pct, size = 108 }: { pct: number; size?: number }) {
  const reduce = useReducedMotion();
  const stroke = 12, r = (size - stroke) / 2, C = 2 * Math.PI * r;
  const p = useSharedValue(reduce ? Math.min(pct, 100) : 0);
  useEffect(() => { p.value = reduce ? Math.min(pct, 100) : withTiming(Math.min(pct, 100), { duration: 1100, easing: Easing.out(Easing.cubic) }); }, [pct, reduce, p]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - p.value / 100) }));
  const [c1, c2] = pct >= 100 ? ['#F2766B', '#D9473B'] : pct >= 85 ? ['#F5A94E', '#E0822B'] : ['#F1D58A', '#B8924A'];
  return (
    <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
      <Defs><SvgGradient id="ring" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={c1} /><Stop offset="1" stopColor={c2} /></SvgGradient></Defs>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(245,241,232,0.1)" strokeWidth={stroke} fill="none" />
      <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke="url(#ring)" strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${C} ${C}`} animatedProps={props} />
    </Svg>
  );
}

/** Amount entry with quick presets, used for every limit. `dark` is for the gold card. */
function LimitEditor({ s, dark, onDone }: { s: BudgetStatus; dark?: boolean; onDone: () => void }) {
  const { colors } = useTheme();
  const { setLimit } = useStore();
  const m = META[s.period];
  const [text, setText] = useState(s.limit ? String(s.limit / 100) : '');
  const fg = dark ? INK : colors.text, mute = dark ? SOFT : colors.textMuted, fill = dark ? 'rgba(245,241,232,0.08)' : colors.cardAlt;
  const save = async () => {
    const n = Math.round(Number(text.replace(/[^0-9.]/g, '')) * 100);
    if (!n || n < 100) { Alert.alert('Enter an amount', 'Type the limit in rupees, e.g. ' + m.hint); return; }
    Keyboard.dismiss();
    await setLimit(s.period, n);
    onDone();
  };
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: fill, borderRadius: 16, paddingHorizontal: 16, borderWidth: 1, borderColor: dark ? HAIR : 'transparent' }}>
        <Text style={{ color: dark ? GOLD : mute, fontSize: 22, fontWeight: '800' }}>₹</Text>
        <TextInput value={text} onChangeText={setText} keyboardType="numeric" placeholder={`e.g. ${m.hint}`} placeholderTextColor={mute} autoFocus={false}
          accessibilityLabel={`${PERIOD_LABEL[s.period]} budget in rupees`} style={{ flex: 1, color: fg, fontSize: 24, fontWeight: '800', paddingVertical: 14, paddingHorizontal: 10 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {m.presets.map((v) => {
          const on = Number(text) === v;
          return (
            <Tap key={v} onPress={() => setText(String(v))} label={`Use ${v} rupees`} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? (dark ? GOLD : colors.brand) : fill }}>
              <Text style={{ color: on ? (dark ? '#1B1608' : colors.onBrand) : fg, fontWeight: '700', fontSize: 13 }}>₹{v.toLocaleString('en-IN')}</Text>
            </Tap>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Button title={s.limit ? 'Save' : 'Set budget'} onPress={save} /></View>
        {s.limit ? <View style={{ flex: 1 }}><Button title="Remove" variant="ghost" onPress={async () => { await setLimit(s.period, null); onDone(); }} /></View> : null}
      </View>
    </View>
  );
}

/** The monthly budget: the one number most people care about, so it gets the hero card. */
function MonthHero({ s, editing, setEditing }: { s: BudgetStatus; editing: boolean; setEditing: (v: boolean) => void }) {
  const { now } = useStore();
  const over = s.pct !== null && s.pct > 100, hot = !over && (s.pct ?? 0) >= 85;
  const tone = over ? '#F2766B' : hot ? '#F5A94E' : GOLD;
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(1, dim - now.getDate() + 1);
  const perDay = s.left && s.left > 0 ? Math.floor(s.left / daysLeft) : 0;
  return (
    <LinearGradient colors={['#2B2820', '#141419', '#0E0E12']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ borderRadius: 28, padding: 20, borderWidth: 1, borderColor: over ? 'rgba(242,118,107,0.55)' : 'rgba(217,184,114,0.35)', overflow: 'hidden', gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="moon-outline" size={15} color={GOLD} />
          <Text style={{ color: GOLD, fontSize: 11, fontWeight: '800', letterSpacing: 2 }}>MONTHLY BUDGET</Text>
        </View>
        {s.limit ? (
          <Tap onPress={() => setEditing(!editing)} label={editing ? 'Close editor' : 'Edit budget'} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: 'rgba(217,184,114,0.5)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Ionicons name={editing ? 'close' : 'create-outline'} size={14} color={GOLD} />
            <Text style={{ color: GOLD, fontWeight: '700', fontSize: 12.5 }}>{editing ? 'Close' : 'Edit'}</Text>
          </Tap>
        ) : null}
      </View>

      {s.limit && !editing ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: SOFT, fontSize: 12.5 }}>{over ? 'Over budget by' : 'Left to spend'}</Text>
              <AnimatedAmount paise={over ? s.spent - s.limit : s.left!} style={{ color: over ? '#F2766B' : INK, fontSize: 34, fontWeight: '800', letterSpacing: -1 }} />
              <Text style={{ color: SOFT, fontSize: 12 }}>{META.month.sub}</Text>
            </View>
            <View style={{ width: 108, height: 108, alignItems: 'center', justifyContent: 'center' }}>
              <GoldRing pct={s.pct ?? 0} size={108} />
              <Text style={{ color: tone, fontSize: 22, fontWeight: '800' }}>{Math.min(999, s.pct ?? 0)}%</Text>
              <Text style={{ color: SOFT, fontSize: 10.5 }}>used</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', paddingTop: 14, borderTopWidth: 1, borderTopColor: HAIR }}>
            {([['Budget', formatINR(s.limit), INK], ['Spent', formatINR(s.spent), tone], [over ? 'Per day' : 'Safe per day', over ? '—' : formatINR(perDay), '#3CCB8F']] as const).map(([k, v, c], i) => (
              <View key={k} style={{ flex: 1, alignItems: i === 0 ? 'flex-start' : i === 2 ? 'flex-end' : 'center' }}>
                <Text style={{ color: SOFT, fontSize: 11 }}>{k}</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: c, fontSize: 15, fontWeight: '800', marginTop: 3 }}>{v}</Text>
              </View>
            ))}
          </View>
        </>
      ) : (
        <>
          {!s.limit ? (
            <View style={{ gap: 4 }}>
              <Text style={{ color: INK, fontSize: 24, fontWeight: '800', letterSpacing: -0.5 }}>Plan your month</Text>
              <Text style={{ color: SOFT, fontSize: 13.5, lineHeight: 19 }}>Set one number. We show what is left, a safe daily amount, and warn you before you cross it.</Text>
            </View>
          ) : null}
          <LimitEditor s={s} dark onDone={() => setEditing(false)} />
        </>
      )}
    </LinearGradient>
  );
}

/** Daily and weekly limits: a slim row with a progress bar, tap to set or change. */
function LimitRow({ s, editing, setEditing, index }: { s: BudgetStatus; editing: boolean; setEditing: (v: boolean) => void; index: number }) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const m = META[s.period];
  const over = s.pct !== null && s.pct > 100, hot = !over && (s.pct ?? 0) >= 85;
  const tone = over ? colors.expense : hot ? colors.warning : colors.brand;
  return (
    <Animated.View entering={reduce ? undefined : FadeInDown.delay(120 + index * 90).duration(450)}>
      <Card style={{ gap: space.md, borderWidth: over ? 1.5 : 0, borderColor: colors.expense }}>
        <Tap onPress={() => setEditing(!editing)} label={`${PERIOD_LABEL[s.period]} budget, ${s.limit ? 'edit' : 'set'}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.cardAlt, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={m.icon as never} size={21} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>{PERIOD_LABEL[s.period]} budget</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12.5, marginTop: 1 }}>{s.limit ? `${formatINR(s.spent)} of ${formatINR(s.limit)} · ${m.sub.toLowerCase()}` : m.sub}</Text>
          </View>
          {s.limit ? (
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ color: over ? colors.expense : colors.text, fontSize: 16, fontWeight: '800' }}>{over ? `−${formatINR(s.spent - s.limit)}` : formatINR(s.left!)}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>{over ? 'over' : 'left'}</Text>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.brand, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
              <Ionicons name="add" size={14} color={colors.brand} />
              <Text style={{ color: colors.brand, fontWeight: '700', fontSize: 12.5 }}>Set limit</Text>
            </View>
          )}
        </Tap>
        {s.limit ? (
          <View style={{ height: 7, borderRadius: 4, backgroundColor: colors.cardAlt, overflow: 'hidden' }}>
            <View style={{ width: `${Math.max(3, Math.min(100, s.pct ?? 0))}%`, height: '100%', borderRadius: 4, backgroundColor: tone }} />
          </View>
        ) : null}
        {editing ? <LimitEditor s={s} onDone={() => setEditing(false)} /> : null}
      </Card>
    </Animated.View>
  );
}

export function BudgetsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { txns, limits, now, prefs, setPrefs, notifs, clearNotifs, testAlert } = useStore();
  const st = statuses(txns, limits, now);
  const month = st.find((x) => x.period === 'month');
  const [editing, setEditing] = useState<Period | null>(null);

  const test = async () => {
    const ok = await testAlert();
    if (!ok) Alert.alert('Notifications are off', 'Allow notifications for PaisaDuniya in Android settings to get budget alerts.');
  };
  const toggle = (icon: string, title: string, sub: string, key: 'alerts' | 'sound' | 'warnAt80' | 'warnAt50' | 'salary' | 'dueReminders' | 'dailySummary' | 'weeklySummary' | 'quiet') => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
      <Ionicons name={icon as never} size={22} color={colors.textMuted} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>{title}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12.5, marginTop: 1 }}>{sub}</Text>
      </View>
      <Switch value={prefs[key]} trackColor={{ true: colors.brand }} thumbColor="#FFFFFF" accessibilityLabel={title} onValueChange={(v) => setPrefs({ [key]: v })} />
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
    <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingTop: space.md, paddingBottom: 130, paddingHorizontal: space.lg, gap: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.8 }}>Budgets</Text>
          <Text style={{ color: colors.textMuted, marginTop: 2 }}>Stay ahead of your spending. We buzz you before you cross a limit.</Text>
        </View>
      </View>

      {month ? <MonthHero s={month} editing={editing === 'month'} setEditing={(v) => setEditing(v ? 'month' : null)} /> : null}
      {st.filter((x) => x.period !== 'month').map((x, i) => <LimitRow key={x.period} s={x} index={i} editing={editing === x.period} setEditing={(v) => setEditing(v ? x.period : null)} />)}

      <ExtraBudgets />

      <Card>
        <Eyebrow>Notifications</Eyebrow>
        {toggle('notifications', 'Budget alerts', 'Notify me when a budget is exceeded', 'alerts')}
        {toggle('volume-high', 'Alert sound', 'Play a sound with every alert', 'sound')}
        {toggle('speedometer', 'Early warning at 80%', 'Heads-up before you cross the limit', 'warnAt80')}
        {toggle('pie-chart', 'Halfway notice', 'When a budget reaches 50%', 'warnAt50')}
        {toggle('briefcase', 'Salary received', 'When a salary credit arrives', 'salary')}
        {toggle('calendar', 'Bill reminders', 'The day before and the day of a bill or monthly payment', 'dueReminders')}
        {toggle('today', 'Daily summary', 'Today\'s spend at 9 pm', 'dailySummary')}
        {toggle('bar-chart', 'Weekly summary', 'Sunday at 7 pm', 'weeklySummary')}
        {toggle('moon', 'Quiet hours', '10 pm to 7 am: budget alerts and reminders stay silent', 'quiet')}
        <View style={{ gap: 8, paddingVertical: 8 }}>
          <Muted>Alert on any single payment of</Muted>
          <Chips options={[[0, 'Off'], [100000, '₹1,000'], [500000, '₹5,000'], [1000000, '₹10,000'], [2500000, '₹25,000']] as const} value={prefs.largePaise} onChange={(largePaise) => setPrefs({ largePaise })} />
        </View>
        <View style={{ marginTop: 6 }}><Button title="Send a test alert" variant="ghost" onPress={test} /></View>
      </Card>

      <Card style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Eyebrow>Alert history</Eyebrow>
          {notifs.length > 0 && <Tap onPress={clearNotifs} label="Clear history"><Text style={{ color: colors.brand, fontWeight: '700' }}>Clear</Text></Tap>}
        </View>
        {notifs.length === 0 ? (
          <Text style={{ color: colors.textMuted, paddingVertical: 12 }}>No alerts yet. They show up here when a budget is crossed.</Text>
        ) : notifs.map((n) => (
          <View key={n.id} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: (n.level === 'over' ? colors.expense : colors.warning) + '26', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={n.level === 'over' ? 'alert-circle' : 'speedometer'} size={19} color={n.level === 'over' ? colors.expense : colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>{n.title}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12.5, marginTop: 2, lineHeight: 18 }}>{n.body}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>{new Date(n.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Text>
            </View>
          </View>
        ))}
      </Card>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}
