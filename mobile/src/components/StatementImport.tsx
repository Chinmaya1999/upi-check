import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { PAYMENT_APP_NAMES, formatINR, type PaymentApp, type RawTransaction } from '@upi/core';
import { useTheme } from '../theme';
import { useStore } from '../data/store';
import { parseStatement } from '../data/statement';
import { Button, Card, Eyebrow } from './ui';

const APPS: PaymentApp[] = ['slice', 'navi', 'jupiter', 'fi', 'fampay', 'freecharge', 'bharatpe', 'mobikwik', 'jio', 'airtel', 'bank_app', 'unknown'];

/**
 * For apps that send no SMS or notification (slice and similar): import the statement the app or bank lets you export.
 * Rows already in the app are matched, not added again, so importing the same file twice is safe.
 */
export function StatementImport() {
  const { colors } = useTheme();
  const { importRows } = useStore();
  const [app, setApp] = useState<PaymentApp>('slice');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [bad, setBad] = useState(false);

  const pick = async () => {
    setBusy(true); setMsg(null); setBad(false);
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', 'text/plain', 'application/vnd.ms-excel', '*/*'], copyToCacheDirectory: true });
      if (r.canceled || !r.assets?.[0]) return;
      const a = r.assets[0];
      if (/\.(pdf|xlsx?|docx?)$/i.test(a.name)) throw new Error('Please export the statement as CSV (in Excel: File → Save as → CSV). PDF and Excel files can’t be read yet.');
      const text = await (await fetch(a.uri)).text();
      const parsed = parseStatement(text, `app:${app}`);
      if (!parsed.rows.length) throw new Error('No transactions found in that file.');
      const res = await importRows(parsed.rows as RawTransaction[]);
      const debit = parsed.rows.filter((x) => x.direction === 'debit').reduce((s, x) => s + Number(x.amount), 0);
      setMsg(`${res.added} new transaction${res.added === 1 ? '' : 's'} added from ${PAYMENT_APP_NAMES[app]}${res.matched ? `, ${res.matched} already in the app` : ''}${parsed.skipped + res.rejected ? `, ${parsed.skipped + res.rejected} skipped` : ''}. Debits in file: ${formatINR(Math.round(debit * 100))}.`);
    } catch (e) { setBad(true); setMsg((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Card style={{ gap: 12 }}>
      <Eyebrow>Import a statement</Eyebrow>
      <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19 }}>
        Some apps, like slice, send no SMS or notification when you pay. Export their statement (or your bank’s) as a CSV file and add it here. Payments already in PaisaDuniya are not counted twice.
      </Text>
      <Text style={{ color: colors.text, fontWeight: '600' }}>Which app is this statement from?</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {APPS.map((a) => (
          <Pressable key={a} onPress={() => setApp(a)} accessibilityRole="button" accessibilityState={{ selected: app === a }}
            style={{ paddingHorizontal: 12, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: app === a ? colors.brand : colors.card, borderWidth: 1, borderColor: app === a ? colors.brand : colors.border }}>
            <Text style={{ color: app === a ? colors.onBrand : colors.text, fontWeight: '600', fontSize: 13 }}>{PAYMENT_APP_NAMES[a]}</Text>
          </Pressable>
        ))}
      </View>
      <Button title={busy ? 'Reading…' : 'Choose CSV file'} disabled={busy} onPress={pick} />
      {!!msg && <Text style={{ color: bad ? colors.expense : colors.income, fontSize: 13 }} accessibilityLiveRegion="polite">{msg}</Text>}
    </Card>
  );
}
