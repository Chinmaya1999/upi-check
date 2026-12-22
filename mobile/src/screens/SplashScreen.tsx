import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { AppLogo } from '../components/AppLogo';

const WORD = 'PaisaDuniya'.split('');

function Orb({ size, color, style, dx, dy, ms, reduce }: { size: number; color: string; style: object; dx: number; dy: number; ms: number; reduce: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => { if (!reduce) t.value = withRepeat(withSequence(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: ms, easing: Easing.inOut(Easing.sin) })), -1); }, [reduce, ms, t]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: dx * t.value }, { translateY: dy * t.value }, { scale: 1 + 0.2 * t.value }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style, a]} />;
}

/** A gold speck that drifts up and fades, looping; positions are fixed so it is cheap. */
function Spark({ x, y, size, delay, rise, reduce }: { x: number; y: number; size: number; delay: number; rise: number; reduce: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => { if (!reduce) t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 2600, easing: Easing.out(Easing.quad) }), -1)); }, [reduce, delay, t]);
  const a = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 0.2, 1], [0, 0.9, 0]), transform: [{ translateY: -rise * t.value }, { scale: interpolate(t.value, [0, 0.3, 1], [0.4, 1, 0.6]) }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: `${x}%`, top: `${y}%`, width: size, height: size, borderRadius: size / 2, backgroundColor: '#EBD7A6', shadowColor: '#D9B872', shadowOpacity: 1, shadowRadius: 6 }, a]} />;
}
const SPARKS = [[12, 70, 4, 300, 160], [28, 82, 3, 900, 200], [44, 76, 5, 1500, 180], [60, 84, 3, 600, 220], [76, 72, 4, 1200, 170], [88, 80, 3, 1800, 190], [20, 55, 3, 2100, 140], [70, 58, 4, 400, 150], [52, 90, 3, 1000, 240]] as const;

function Letter({ ch, i, reduce }: { ch: string; i: number; reduce: boolean }) {
  const v = useSharedValue(reduce ? 1 : 0);
  useEffect(() => { if (!reduce) v.value = withDelay(1250 + i * 80, withSpring(1, { damping: 11, stiffness: 140 })); }, [reduce, i, v]);
  const s = useAnimatedStyle(() => ({ opacity: Math.min(1, v.value * 1.6), transform: [{ translateY: interpolate(v.value, [0, 1], [34, 0]) }, { scale: interpolate(v.value, [0, 1], [0.6, 1]) }] }));
  return <Animated.Text style={[{ color: i >= 5 ? '#D9B872' : '#F5F1E8', fontSize: 38, fontWeight: '800', letterSpacing: -1.2 }, s]}>{ch}</Animated.Text>;
}

/** Black and gold → logo strokes itself on → spark pops with a shockwave → wordmark springs in → fade. ~2.9s (0.5s with reduced motion). */
export function SplashScreen({ onDone }: { onDone: () => void }) {
  const reduce = useReducedMotion();
  const draw = useSharedValue(reduce ? 1 : 0);
  const pop = useSharedValue(reduce ? 1 : 0);
  const wave = useSharedValue(0);
  const wave2 = useSharedValue(0);
  const tag = useSharedValue(reduce ? 1 : 0);
  const bar = useSharedValue(0);
  const out = useSharedValue(1);

  useEffect(() => {
    if (reduce) { out.value = withDelay(500, withTiming(0, { duration: 150 }, (f) => { if (f) runOnJS(onDone)(); })); return; }
    draw.value = withTiming(1, { duration: 1150, easing: Easing.inOut(Easing.cubic) });
    pop.value = withDelay(1050, withSpring(1, { damping: 7, stiffness: 150 }));
    wave.value = withDelay(1100, withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) }));
    wave2.value = withDelay(1450, withTiming(1, { duration: 1200, easing: Easing.out(Easing.quad) }));
    tag.value = withDelay(1750, withTiming(1, { duration: 600 }));
    bar.value = withDelay(300, withTiming(1, { duration: 2300, easing: Easing.inOut(Easing.cubic) }));
    out.value = withDelay(2650, withTiming(0, { duration: 320 }, (f) => { if (f) runOnJS(onDone)(); }));
  }, [reduce, draw, pop, wave, tag, bar, out, onDone]);

  const logoS = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(draw.value, [0, 1], [0.86, 1]) }, { rotate: `${interpolate(draw.value, [0, 1], [-12, 0])}deg` }] }));
  const waveS = useAnimatedStyle(() => ({ opacity: interpolate(wave.value, [0, 0.15, 1], [0, 0.5, 0]), transform: [{ scale: interpolate(wave.value, [0, 1], [0.7, 2.6]) }] }));
  const wave2S = useAnimatedStyle(() => ({ opacity: interpolate(wave2.value, [0, 0.15, 1], [0, 0.35, 0]), transform: [{ scale: interpolate(wave2.value, [0, 1], [0.7, 3.2]) }] }));
  const tagS = useAnimatedStyle(() => ({ opacity: tag.value, transform: [{ translateY: interpolate(tag.value, [0, 1], [10, 0]) }] }));
  const barS = useAnimatedStyle(() => ({ width: `${bar.value * 100}%` }));
  const rootS = useAnimatedStyle(() => ({ opacity: out.value }));

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: '#0A0A0C' }, rootS]} accessibilityLabel="PaisaDuniya. Your money. Your world.">
      <LinearGradient colors={['#0A0A0C', '#121009', '#1D180D']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <Orb size={380} color="rgba(217,184,114,0.035)" style={{ left: -140, bottom: -100 }} dx={50} dy={-40} ms={4200} reduce={reduce} />
        <Orb size={340} color="rgba(217,184,114,0.06)" style={{ right: -120, top: -80 }} dx={-40} dy={50} ms={5200} reduce={reduce} />
        <Orb size={200} color="rgba(235,215,166,0.03)" style={{ right: 30, bottom: 150 }} dx={-24} dy={-30} ms={3600} reduce={reduce} />

        {SPARKS.map(([x, y, sz, d, r], i) => <Spark key={i} x={x} y={y} size={sz} delay={d} rise={r} reduce={reduce} />)}

        <View style={{ width: 190, height: 190, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={[{ position: 'absolute', width: 190, height: 190, borderRadius: 95, borderWidth: 2, borderColor: '#D9B872' }, waveS]} />
          <Animated.View style={[{ position: 'absolute', width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: '#EBD7A6' }, wave2S]} />
          <Animated.View style={logoS}><AppLogo size={190} draw={draw} pop={pop} /></Animated.View>
        </View>

        <View style={{ flexDirection: 'row', marginTop: 26 }}>{WORD.map((c, i) => <Letter key={i} ch={c} i={i} reduce={reduce} />)}</View>
        <Animated.Text style={[{ color: 'rgba(255,255,255,0.62)', fontSize: 15, marginTop: 8, letterSpacing: 1.2 }, tagS]}>YOUR MONEY. YOUR WORLD.</Animated.Text>

        <View style={{ position: 'absolute', bottom: 76, width: 132, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
          <Animated.View style={[{ height: 4, borderRadius: 2, backgroundColor: '#D9B872' }, barS]} />
        </View>
      </LinearGradient>
    </Animated.View>
  );
}
