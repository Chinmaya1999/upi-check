import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { space, useTheme } from '../theme';
import { Tap } from '../components/ui';
import type { Page } from './PlannerScreen';

/** Every money tool in one place, named for what it does. */
export function ToolsScreen({ onPlanner, onBudgets, onReports, onHistory }: { onPlanner: (page: Page) => void; onBudgets: () => void; onReports: () => void; onHistory: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const groups: { title: string; items: [string, string, string, () => void][] }[] = [
    { title: 'Understand', items: [
      ['sparkles-outline', 'Ask', 'Questions about your money', () => onPlanner('ask')],
      ['pulse-outline', 'Forecast & health', 'Month-end estimate and score', () => onPlanner('overview')],
      ['calendar-outline', 'Calendar', 'Spending day by day', () => onPlanner('calendar')],
      ['time-outline', 'Full history', 'Month by month', onHistory],
    ] },
    { title: 'Plan', items: [
      ['wallet-outline', 'Budgets', 'Limits and alerts', onBudgets],
      ['flag-outline', 'Goals', 'Save for something', () => onPlanner('goals')],
      ['receipt-outline', 'Bills', 'Due dates and reminders', () => onPlanner('recurring')],
      ['people-outline', 'Debts', 'Who owes whom', () => onPlanner('debts')],
    ] },
    { title: 'Own & report', items: [
      ['diamond-outline', 'Net worth', 'What you own and owe', () => onPlanner('worth')],
      ['document-text-outline', 'Reports', 'PDF, spreadsheet, EMI, SIP', onReports],
    ] },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.8, paddingTop: insets.top + space.md, paddingBottom: space.sm, paddingHorizontal: space.lg }}>Tools</Text>
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 130, gap: space.xl }}>
        {groups.map((g) => (
          <View key={g.title} style={{ gap: space.md }}>
            <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 1.5 }}>{g.title.toUpperCase()}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.md }}>
              {g.items.map(([icon, name, hint, go]) => (
                <View key={name} style={{ width: '48.5%' }}>
                  <Tap onPress={go} label={name} style={{ backgroundColor: colors.card, borderRadius: 22, borderWidth: 1, borderColor: colors.border, padding: 16, minHeight: 128, justifyContent: 'space-between' }}>
                    <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: colors.brand + '1F', alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={icon as never} size={22} color={colors.brand} />
                    </View>
                    <View style={{ marginTop: 14 }}>
                      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{name}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{hint}</Text>
                    </View>
                  </Tap>
                </View>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
