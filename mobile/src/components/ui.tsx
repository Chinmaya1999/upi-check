import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle, useSharedValue, Easing, withRepeat, withSequence, withSpring, withTiming, useReducedMotion,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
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

/** A button for AI features: a ring spins around a sparkle inside it, so it reads as "AI" at a glance. Spin is skipped when the OS asks for reduced motion. */
export function AiButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const { colors, design } = useTheme();
  const reduce = useReducedMotion();
  const spin = useSharedValue(0);
  useEffect(() => { if (!reduce) spin.value = withRepeat(withTiming(360, { duration: 1800, easing: Easing.linear }), -1); }, [reduce, spin]);
  const ring = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  const pill = !!design.pillButtons;
  return (
    <Tap onPress={onPress} label={title} disabled={disabled} style={{
      height: 54, borderRadius: pill ? 999 : radius.md, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexDirection: 'row', gap: 10,
      backgroundColor: pill ? undefined : colors.brand,
    }}>
      {pill ? <LinearGradient colors={brandGradient(colors.brand)} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} /> : null}
      <View style={{ width: 30, height: 30, borderRadius: 15, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={[{ position: 'absolute', width: 44, height: 44 }, ring]}>
          <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.95)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="sparkles" size={14} color={colors.onBrand} />
        </View>
      </View>
      <Text style={{ color: colors.onBrand, fontSize: 16, fontWeight: '700', letterSpacing: 0.2 }}>{title}</Text>
    </Tap>
  );
}

/** The Ask tile: an AI mark in the style of chat-assistant icons. A gradient ring sweeps round a star while a second thinner ring turns the other way and the whole mark gently breathes. Holds still when the OS asks for reduced motion. */
export function AiTile({ size = 58, r = 20 }: { size?: number; r?: number }) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const a = useSharedValue(0), b = useSharedValue(0), pulse = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    a.value = withRepeat(withTiming(360, { duration: 2600, easing: Easing.linear }), -1);
    b.value = withRepeat(withTiming(-360, { duration: 4200, easing: Easing.linear }), -1);
    pulse.value = withRepeat(withSequence(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), withTiming(0, { duration: 1100, easing: Easing.inOut(Easing.quad) })), -1);
  }, [reduce, a, b, pulse]);
  const ringA = useAnimatedStyle(() => ({ transform: [{ rotate: `${a.value}deg` }] }));
  const ringB = useAnimatedStyle(() => ({ transform: [{ rotate: `${b.value}deg` }] }));
  const mark = useAnimatedStyle(() => ({ transform: [{ scale: 1 + pulse.value * 0.07 }] }));
  const star = useAnimatedStyle(() => ({ opacity: 0.8 + pulse.value * 0.2 }));
  const [lo, mid, hi] = brandGradient(colors.brand);
  const d = size - 14;
  const ring = (id: string, w: number, from: string, to: string) => (
    <Svg width={d} height={d} viewBox="0 0 100 100">
      <Defs>
        <SvgGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={from} stopOpacity={1} />
          <Stop offset="0.55" stopColor={to} stopOpacity={0.55} />
          <Stop offset="1" stopColor={to} stopOpacity={0} />
        </SvgGradient>
      </Defs>
      <Circle cx="50" cy="50" r={50 - w} stroke={`url(#${id})`} strokeWidth={w} fill="none" strokeLinecap="round" />
    </Svg>
  );
  return (
    <View style={{ width: size, height: size, borderRadius: r, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ width: d, height: d, alignItems: 'center', justifyContent: 'center' }, mark]}>
        <Animated.View style={[{ position: 'absolute' }, ringA]}>{ring('aiA', 9, hi, mid)}</Animated.View>
        <Animated.View style={[{ position: 'absolute', width: d - 10, height: d - 10 }, ringB]}>
          <Svg width={d - 10} height={d - 10} viewBox="0 0 100 100">
            <Defs>
              <SvgGradient id="aiB" x1="1" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={mid} stopOpacity={0.9} />
                <Stop offset="1" stopColor={lo} stopOpacity={0} />
              </SvgGradient>
            </Defs>
            <Circle cx="50" cy="50" r="46" stroke="url(#aiB)" strokeWidth="5" fill="none" strokeLinecap="round" />
          </Svg>
        </Animated.View>
        <Animated.View style={star}><Ionicons name="star" size={16} color={hi} /></Animated.View>
      </Animated.View>
    </View>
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
