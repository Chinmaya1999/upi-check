import React, { useEffect, useRef } from 'react';
import { ScrollView, Text, TextInput, View, type TextInputProps } from 'react-native';
import { radius, useTheme } from '../theme';
import { Tap } from './ui';

export const rupees = (text: string) => Math.round(Number(text.replace(/[^0-9.]/g, '')) * 100) || 0;

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const { colors } = useTheme();
  return <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={colors.textMuted} {...props}
    style={[{ color: colors.text, backgroundColor: colors.cardAlt, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15 }, style]} />;
}

/** One-of-many pills that scroll sideways. */
export function Chips<T extends string | number | null>({ options, value, onChange }: { options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  const { colors } = useTheme();
  // Keep the chosen pill on screen, including when another screen picked it.
  const row = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const at = useRef(new Map<T, number>());
  const show = () => { const x = at.current.get(value); if (x !== undefined) row.current?.scrollTo({ x: Math.max(0, x - 80), animated: false }); };
  useEffect(show, [value]);
  return (
    <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      {options.map(([id, label]) => {
        const on = id === value;
        return (
          <View key={String(id)} onLayout={(e) => { at.current.set(id, e.nativeEvent.layout.x); if (on) show(); }}>
          <Tap onPress={() => onChange(id)} label={label} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? colors.brand : colors.cardAlt }}>
            <Text style={{ color: on ? colors.onBrand : colors.text, fontWeight: '700', fontSize: 13 }}>{label}</Text>
          </Tap>
          </View>
        );
      })}
    </ScrollView>
  );
}

export function Muted({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 19 }}>{children}</Text>;
}

/** Label on the left, figure on the right. */
export function Line({ k, v, color }: { k: string; v: string; color?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 }}>
      <Text numberOfLines={1} style={{ flex: 1, color: colors.textMuted, fontSize: 14 }}>{k}</Text>
      <Text style={{ color: color ?? colors.text, fontSize: 14, fontWeight: '800' }}>{v}</Text>
    </View>
  );
}
