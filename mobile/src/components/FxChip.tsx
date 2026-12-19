import { useEffect, useMemo, useState } from 'react';
import { FlatList, Linking, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { space, useTheme } from '../theme';
import * as db from '../data/db';
import { Tap } from './ui';

/** Rupee value of foreign money, fetched once a day from a free public rate service. No account, key or personal data is sent. */
const URL = 'https://open.er-api.com/v6/latest/USD';
const CURRENCIES: [code: string, symbol: string, name: string][] = [
  ['USD', '$', 'US dollar'], ['EUR', '€', 'Euro'], ['GBP', '£', 'British pound'], ['AED', 'د.إ', 'UAE dirham'], ['SAR', '﷼', 'Saudi riyal'], ['SGD', 'S$', 'Singapore dollar'], ['JPY', '¥', 'Japanese yen'],
];
interface Fx { day: string; at: string; rates: Record<string, number> }

function useRates() {
  const [fx, setFx] = useState<Fx | null>(null);
  useEffect(() => {
    let alive = true;
    const today = new Date().toISOString().slice(0, 10);
    (async () => {
      let cached: Fx | null = null;
      try { const c = await db.getMeta('fx'); if (c) cached = JSON.parse(c) as Fx; } catch { /* none */ }
      if (cached && alive) setFx(cached);
      if (cached?.day === today) return; // already have today's rates
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 8000);
        const r = await fetch(URL, { signal: ctl.signal });
        clearTimeout(t);
        const j = await r.json();
        if (j?.result === 'success' && j.rates?.INR) {
          const next: Fx = { day: today, at: String(j.time_last_update_utc ?? ''), rates: j.rates };
          db.setMeta('fx', JSON.stringify(next)).catch(() => {});
          if (alive) setFx(next);
        }
      } catch { /* offline: keep the last rates */ }
    })();
    return () => { alive = false; };
  }, []);
  return fx;
}

/** INR for one unit of `code`. The service quotes everything against USD. */
const inr = (fx: Fx, code: string) => (fx.rates[code] ? fx.rates.INR! / fx.rates[code]! : null);
const nameOf = (code: string): string => {
  const known = CURRENCIES.find((c) => c[0] === code);
  if (known) return known[2];
  try { return (new (Intl as any).DisplayNames(['en'], { type: 'currency' }).of(code) as string) || code; } catch { return code; }
};
const money = (n: number) => (n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(2) : n.toFixed(3));

export function FxChip() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const fx = useRates();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    if (!fx) return [] as { code: string; name: string; sym: string; v: number }[];
    const top = CURRENCIES.map((c) => c[0]);
    const codes = [...top, ...Object.keys(fx.rates).filter((c) => !top.includes(c) && c !== 'INR').sort()];
    const needle = q.trim().toLowerCase();
    return codes
      .filter((c) => fx.rates[c])
      .map((code) => ({ code, name: nameOf(code), sym: CURRENCIES.find((c) => c[0] === code)?.[1] ?? code.slice(0, 2), v: inr(fx, code)! }))
      .filter((r) => !needle || r.code.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle));
  }, [fx, q]);
  if (!fx?.rates.INR) return null; // nothing to show until the first successful fetch
  const usd = inr(fx, 'USD')!;
  const when = fx.at ? new Date(fx.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : fx.day;
  return (
    <>
      <Tap onPress={() => setOpen(true)} label={`1 US dollar is ${money(usd)} rupees. Tap for more currencies`} style={{ height: 34, paddingHorizontal: 10, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>$1</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>=</Text>
        <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '800' }}>₹{money(usd)}</Text>
      </Tap>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel="Close" onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} />
        <View style={{ backgroundColor: colors.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View>
              <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>Today’s rupee value</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12.5, marginTop: 2 }}>Updated {when}</Text>
            </View>
            <Tap onPress={() => { setOpen(false); setQ(''); }} label="Close"><Ionicons name="close" size={26} color={colors.text} /></Tap>
          </View>
          <TextInput value={q} onChangeText={setQ} placeholder="Search currency (USD, euro, dubai…)" placeholderTextColor={colors.textMuted} autoCapitalize="none" autoCorrect={false} style={{ height: 42, borderRadius: 14, paddingHorizontal: 14, backgroundColor: colors.card, color: colors.text, borderWidth: 1, borderColor: colors.border }} />
          <View style={{ backgroundColor: colors.card, borderRadius: 20, paddingHorizontal: space.md, maxHeight: 380 }}>
            <FlatList
              data={list}
              keyExtractor={(r) => r.code}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={14}
              ListEmptyComponent={<Text style={{ color: colors.textMuted, padding: space.md, textAlign: 'center' }}>No currency found</Text>}
              renderItem={({ item: r, index: i }) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                  <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.cardAlt, alignItems: 'center', justifyContent: 'center' }}>
                    <Text allowFontScaling={false} style={{ color: colors.brand, fontWeight: '800', fontSize: r.sym.length > 2 ? 11 : 14 }}>{r.sym}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{r.code}</Text>
                    <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 12 }}>{r.name}</Text>
                  </View>
                  <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>₹{money(r.v)}</Text>
                </View>
              )}
            />
          </View>
          <Tap onPress={() => { Linking.openURL('https://www.exchangerate-api.com').catch(() => {}); }} label="Rates by Exchange Rate API">
            <Text style={{ color: colors.textMuted, fontSize: 11.5, textAlign: 'center' }}>Indicative mid-market rates by Exchange Rate API. Your bank’s rate will differ.</Text>
          </Tap>
        </View>
      </Modal>
    </>
  );
}
