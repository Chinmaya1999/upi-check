import React from 'react';
import { KeyboardAvoidingView, Modal, ScrollView, Switch, Text, View } from 'react-native';
import { CATEGORIES, PAYMENT_APP_NAMES, parseDayInput, type PaymentApp, type TxnFilter } from '@upi/core';
import { space, useTheme } from '../theme';
import { Button } from './ui';
import { Chips, Field, rupees } from './form';

export interface MoreFilters { from: string; to: string; categoryId: string; app: PaymentApp | ''; min: string; max: string; showHidden: boolean }
export const NO_MORE: MoreFilters = { from: '', to: '', categoryId: '', app: '', min: '', max: '', showHidden: false };

export const toFilter = (m: MoreFilters): TxnFilter => ({
  from: parseDayInput(m.from), to: parseDayInput(m.to), categoryId: m.categoryId || null, app: m.app || null, minPaise: rupees(m.min) || null, maxPaise: rupees(m.max) || null,
});
export const describeMore = (m: MoreFilters) => [
  m.categoryId ? `Category: ${CATEGORIES.find((c) => c.id === m.categoryId)?.label}` : null, m.app ? `App: ${PAYMENT_APP_NAMES[m.app as keyof typeof PAYMENT_APP_NAMES]}` : null,
  m.min ? `Min ₹${m.min}` : null, m.max ? `Max ₹${m.max}` : null, m.showHidden ? 'Hidden entries' : null,
].filter(Boolean) as string[];
export const countMore = (m: MoreFilters) => describeMore(m).length + (m.from || m.to ? 1 : 0);

export function FilterSheet({ visible, value, onChange, onClose }: { visible: boolean; value: MoreFilters; onChange: (v: MoreFilters) => void; onClose: () => void }) {
  const { colors } = useTheme();
  const set = (patch: Partial<MoreFilters>) => onChange({ ...value, ...patch });
  const label = (t: string) => <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: 12 }}>{t.toUpperCase()}</Text>;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}>
        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '88%' }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, gap: space.md }}>
            {label('Dates (DD-MM-YYYY)')}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Field label="From" value={value.from} onChangeText={(from) => set({ from })} keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
              <Field label="To" value={value.to} onChangeText={(to) => set({ to })} keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
            </View>
            {label('Category')}
            <Chips options={[['', 'All'], ...CATEGORIES.map((c) => [c.id, c.label] as const)]} value={value.categoryId} onChange={(categoryId) => set({ categoryId })} />
            {label('Payment app')}
            <Chips options={[['', 'All'], ...Object.entries(PAYMENT_APP_NAMES).filter(([k]) => k !== 'unknown')] as [PaymentApp | '', string][]} value={value.app} onChange={(app) => set({ app })} />
            {label('Amount (₹)')}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Field label="Minimum" value={value.min} onChangeText={(min) => set({ min })} keyboardType="numeric" style={{ flex: 1 }} />
              <Field label="Maximum" value={value.max} onChangeText={(max) => set({ max })} keyboardType="numeric" style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.text, fontWeight: '600' }}>Show hidden entries only</Text>
              <Switch value={value.showHidden} trackColor={{ true: colors.brand }} thumbColor="#FFFFFF" onValueChange={(showHidden) => set({ showHidden })} accessibilityLabel="Show hidden entries only" />
            </View>
            <Button title="Show results" onPress={onClose} />
            <Button title="Clear filters" variant="ghost" onPress={() => onChange(NO_MORE)} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
