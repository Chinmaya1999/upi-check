import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { CATEGORIES, dayKeyOf, parseDayInput, type Transaction } from '@upi/core';
import { useTheme, space, radius } from '../theme';
import { Button, Tap } from '../components/ui';
import { Chips, Field, rupees } from '../components/form';
import { useStore } from '../data/store';

const showDay = (k: string) => `${k.slice(8)}-${k.slice(5, 7)}-${k.slice(0, 4)}`;
const CATS = [['', 'Auto'], ...CATEGORIES.map((c) => [c.id, c.label] as const)] as const;

/** Adds a cash or bank entry by hand; with `edit`, changes an existing transaction. */
export function AddTransactionModal({ visible, onClose, edit }: { visible: boolean; onClose: () => void; edit?: Transaction | null }) {
  const { colors } = useTheme();
  const { addManual, updateTxn } = useStore();
  const [dir, setDir] = useState<'debit' | 'credit'>('debit');
  const [amount, setAmount] = useState('');
  const [who, setWho] = useState('');
  const [category, setCategory] = useState('');
  const [date, setDate] = useState('');
  const [account, setAccount] = useState<'manual-cash' | 'manual-bank'>('manual-cash');
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const shake = useSharedValue(0);
  const saving = useRef(false);
  const shakeS = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  useEffect(() => {
    if (!visible) return;
    setStatus(null);
    saving.current = false;
    setDir(edit?.direction ?? 'debit');
    setAmount(edit ? String(edit.amountPaise / 100) : '');
    setWho(edit?.merchant ?? '');
    setCategory(edit?.categoryId ?? '');
    setDate(showDay(edit?.dayKey ?? dayKeyOf(new Date())));
  }, [visible, edit?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (msg: string) => {
    setStatus({ ok: false, msg });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    shake.value = withSequence(withTiming(-8, { duration: 50 }), withTiming(8, { duration: 70 }), withTiming(-6, { duration: 70 }), withTiming(0, { duration: 50 }));
  };

  const save = async () => {
    const paise = rupees(amount);
    const day = parseDayInput(date);
    if (saving.current) return;
    if (!paise) return fail('Enter an amount');
    if (paise > 1e11) return fail('That amount is too large');
    if (!day || day > dayKeyOf(new Date())) return fail('Enter a date up to today, as DD-MM-YYYY');
    // Keep the time of day; only the date moves.
    const time = new Date(edit ? edit.occurredAt : Date.now()).getTime();
    const shifted = new Date(time + (Date.parse(day) - Date.parse(dayKeyOf(time)))).toISOString();
    saving.current = true;
    try {
    if (edit) {
      await updateTxn(edit.id, { direction: dir, amountPaise: paise, merchant: who.trim() || edit.merchant, categoryId: category || edit.categoryId, occurredAt: shifted });
    } else {
      const r = await addManual({
        accountId: account, direction: dir, amount, date: shifted,
        narration: dir === 'debit' ? `Paid to ${who.trim() || 'Unknown'}` : `Received from ${who.trim() || 'Unknown'}`,
      }, category || undefined);
      if (!r.ok) { saving.current = false; return fail(r.message); }
      setStatus({ ok: true, msg: r.message });
    }
    } catch (e) { saving.current = false; return fail((e as Error).message); }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setTimeout(onClose, edit ? 0 : 700);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}>
        <Animated.View style={[{ backgroundColor: colors.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '90%' }, shakeS]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, gap: space.md }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{edit ? 'Edit transaction' : 'Add cash transaction'}</Text>
              <Tap onPress={onClose} label="Close"><Ionicons name="close" size={26} color={colors.textMuted} /></Tap>
            </View>
            <View style={{ flexDirection: 'row', backgroundColor: colors.cardAlt, borderRadius: radius.md, padding: 4 }}>
              {(['debit', 'credit'] as const).map((d) => (
                <Tap key={d} onPress={() => setDir(d)} label={d === 'debit' ? 'Money spent' : 'Money received'} style={{ flex: 1, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: dir === d ? colors.card : 'transparent' }}>
                  <Text style={{ fontWeight: '700', color: dir === d ? (d === 'debit' ? colors.expense : colors.income) : colors.textMuted }}>{d === 'debit' ? 'Spent' : 'Received'}</Text>
                </Tap>
              ))}
            </View>
            <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="₹ 0" placeholderTextColor={colors.textMuted} accessibilityLabel="Amount in rupees"
              style={{ color: colors.text, fontSize: 40, fontWeight: '800', paddingVertical: 4 }} />
            <Field label={dir === 'debit' ? 'Paid to (e.g. Chai Point)' : 'Received from'} value={who} onChangeText={setWho} />
            <Chips options={edit ? CATS.slice(1) : CATS} value={category} onChange={setCategory} />
            <Field label="Date (DD-MM-YYYY)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" />
            {edit ? null : <Chips options={[['manual-cash', 'Cash'], ['manual-bank', 'Bank / card']] as const} value={account} onChange={setAccount} />}
            {status && <Text style={{ color: status.ok ? colors.income : colors.expense, fontWeight: '600' }}>{status.msg}</Text>}
            <Button title="Save" onPress={save} />
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
