import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming, useReducedMotion,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { brandGradient, radius, space, useTheme } from '../theme';

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, isDark, design } = useTheme();
  // The active design decides how cards are drawn: soft shadow, thin outline, or flat.
  const st = design.cardStyle;
  const shadowy = st === 'elevated' && !isDark;
  const brutal = st === 'brutal';
  return (
    <View style={[{
      backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg,
      borderWidth: brutal ? 2 : st === 'outlined' ? 1 : st === 'elevated' && isDark ? StyleSheet.hairlineWidth : 0, borderColor: brutal ? colors.text : colors.border,
      shadowColor: brutal ? colors.text : colors.shadow, shadowOpacity: brutal ? 1 : shadowy ? 0.06 : 0, shadowRadius: brutal ? 0 : 16,
      shadowOffset: brutal ? { width: 4, height: 4 } : { width: 0, height: 6 }, elevation: shadowy ? 3 : 0,
    }, style]}>{children}</View>
  );
}

/** One transaction row inside a list, drawn the way the active design wants: grouped card, own card, or plain. */
export function TxnShell({ index, count, children }: { index: number; count: number; children: React.ReactNode }) {
  const { colors, design } = useTheme();
  const first = index === 0, last = index === count - 1;
  if (design.rows === 'flat') {
    return <View style={{ borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>{children}</View>;
  }
  if (design.rows === 'cards') {
    const brutal = design.cardStyle === 'brutal';
    return (
      <View style={{ backgroundColor: colors.card, borderRadius: radius.md + 2, paddingHorizontal: space.md, marginBottom: space.sm,
        borderWidth: brutal ? 2 : design.cardStyle === 'outlined' ? 1 : 0, borderColor: brutal ? colors.text : colors.border }}>{children}</View>
    );
  }
  return (
    <View style={{ backgroundColor: colors.card, paddingHorizontal: space.md,
      borderTopLeftRadius: first ? radius.lg - 4 : 0, borderTopRightRadius: first ? radius.lg - 4 : 0,
      borderBottomLeftRadius: last ? radius.lg - 4 : 0, borderBottomRightRadius: last ? radius.lg - 4 : 0 }}>{children}</View>
  );
}

/** Pressable with spring scale feedback and haptic tick. */
export function Tap({ children, onPress, style, label, disabled }: {
  children: React.ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>; label?: string; disabled?: boolean;
}) {
  const { motion } = useTheme();
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  // How the button sits in its parent has to go on the outer Pressable; on the inner view alone it does nothing.
  const { flex, flexGrow, alignSelf } = StyleSheet.flatten(style) ?? {};
  return (
    <Pressable
      style={{ flex, flexGrow, alignSelf }}
      accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPressIn={() => { s.value = withSpring(motion.tapScale, { damping: motion.damping + 2, stiffness: motion.stiffness + 80 }); }}
      onPressOut={() => { s.value = withSpring(1, { damping: motion.damping, stiffness: motion.stiffness }); }}
      onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); onPress?.(); }}
    >
      <Animated.View style={[a, style, disabled && { opacity: 0.5 }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Button({ title, onPress, variant = 'primary', disabled }: {
  title: string; onPress: () => void; variant?: 'primary' | 'ghost'; disabled?: boolean;
}) {
  const { colors, design } = useTheme();
  const primary = variant === 'primary';
  const pill = !!design.pillButtons;
  const label = <Text style={{ color: primary ? colors.onBrand : colors.text, fontSize: 16, fontWeight: '700', letterSpacing: 0.2 }}>{title}</Text>;
  return (
    <Tap onPress={onPress} label={title} disabled={disabled} style={{
      height: 54, borderRadius: pill ? 999 : radius.md, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      backgroundColor: primary && !pill ? colors.brand : 'transparent', borderWidth: primary ? 0 : 1, borderColor: colors.border,
      ...(primary && pill ? { shadowColor: colors.brand, shadowOpacity: 0.45, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 } : null),
    }}>
      {primary && pill ? <LinearGradient colors={brandGradient(colors.brand)} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} /> : null}
      {label}
    </Tap>
  );
}

/** Pulsing placeholder. Pulse is skipped when the OS asks for reduced motion. */
export function Skeleton({ w, h, r = 8, style }: { w?: number | `${number}%`; h: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => { if (!reduce) o.value = withRepeat(withSequence(withTiming(0.45, { duration: 800 }), withTiming(1, { duration: 800 })), -1); }, [reduce, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: w ?? '100%', height: h, borderRadius: r, backgroundColor: colors.skeleton }, a, style]} />;
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' }}>{children}</Text>;
}

export function Pill({ label, color, bg }: { label: string; color: string; bg: string }) {
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill }}>
      <Text style={{ color, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}
