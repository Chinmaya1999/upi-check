import React, { useState } from 'react';
import { Alert, Keyboard, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORIES, dayKeyOf, extraBudgetStatus, formatINR, parseDayInput } from '@upi/core';
import { space, useTheme } from '../theme';
import { useStore } from '../data/store';
import { Button, Card, Eyebrow, Tap } from './ui';
import { Chips, Field, Muted, rupees } from './form';
import { ShareBar } from './Viz';

const SPEND = CATEGORIES.filter((c) => !['salary', 'income', 'uncategorized'].includes(c.id));

/** Monthly limits per category, and limits over chosen dates (a trip, a festival). */
export function ExtraBudgets() {
  const { colors } = useTheme();
  const { txns, lists, saveList, now } = useStore();
  const [kind, setKind] = useState<'month' | 'dates'>('month');
  const [category, setCategory] = useState('food');
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const today = dayKeyOf(now);

  const add = () => {
    const paise = rupees(limit);
    const a = parseDayInput(from), b = parseDayInput(to);
    if (!paise) { Alert.alert('Enter a limit in rupees'); return; }
    if (kind === 'dates' && (!a || !b || a > b)) { Alert.alert('Enter the start and end dates as DD-MM-YYYY'); return; }
    const categoryId = category || null;
    saveList('budgets', [...lists.budgets, {
      id: String(Date.now()), limitPaise: paise, categoryId,
      name: name.trim() || SPEND.find((c) => c.id === categoryId)?.label || 'All spending',
      from: kind === 'dates' ? a : null, to: kind === 'dates' ? b : null,
    }]);
    setName(''); setLimit(''); Keyboard.dismiss();
  };

  return (
    <Card style={{ gap: space.md }}>
      <Eyebrow>Category and custom budgets</Eyebrow>
      {lists.budgets.map((b) => {
        const s = extraBudgetStatus(txns, b, today);
        const color = s.pct >= 100 ? colors.expense : s.pct >= 80 ? colors.warning : colors.income;
        return (
          <View key={b.id} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontWeight: '700' }}>{b.name}</Text>
              <Text style={{ color: s.pct > 100 ? colors.expense : colors.textMuted, fontSize: 12.5, fontWeight: '600' }}>{formatINR(s.spent)} / {formatINR(b.limitPaise)}</Text>
              <Tap onPress={() => saveList('budgets', lists.budgets.filter((x) => x.id !== b.id))} label={`Remove ${b.name} budget`}><Ionicons name="close-circle" size={18} color={colors.textMuted} /></Tap>
            </View>
            <ShareBar pct={Math.min(s.pct, 100)} color={color} />
            {b.from ? <Muted>{b.from} to {b.to}{s.active ? '' : ' (not running now)'}</Muted> : null}
          </View>
        );
      })}
      <Chips options={[['month', 'Every month'], ['dates', 'Chosen dates']] as const} value={kind} onChange={setKind} />
      <Chips options={[['', 'All spending'], ...SPEND.map((c) => [c.id, c.label] as const)]} value={category} onChange={setCategory} />
      {kind === 'dates' ? (
        <>
          <Field label="Name (e.g. Goa trip)" value={name} onChangeText={setName} maxLength={30} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field label="From" value={from} onChangeText={setFrom} keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
            <Field label="To" value={to} onChangeText={setTo} keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
          </View>
        </>
      ) : null}
      <Field label="Limit in ₹" value={limit} onChangeText={setLimit} keyboardType="numeric" />
      <Button title="Add budget" onPress={add} />
    </Card>
  );
}
