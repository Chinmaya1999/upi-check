import React from 'react';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, G, LinearGradient, Path, Polygon, Rect, Stop, Circle, Ellipse } from 'react-native-svg';

const APath = Animated.createAnimatedComponent(Path);
const APoly = Animated.createAnimatedComponent(Polygon);

// Geometry on a 100-unit grid, identical to scripts/gen-icon.py so the splash mark and the launcher icon are one logo.
const SKEW = 0.12;
const ORBIT = { cx: 50, cy: 50, rx: 44, ry: 14, rot: -24, t0: 200, t1: -38 };
const orbitPt = (t: number): [number, number] => {
  const a = (t * Math.PI) / 180, x = ORBIT.rx * Math.cos(a), y = ORBIT.ry * Math.sin(a), r = (ORBIT.rot * Math.PI) / 180;
  return [ORBIT.cx + x * Math.cos(r) - y * Math.sin(r), ORBIT.cy + x * Math.sin(r) + y * Math.cos(r)];
};
const PTS = Array.from({ length: 61 }, (_, i) => orbitPt(ORBIT.t0 + ((ORBIT.t1 - ORBIT.t0) * i) / 60));
const ORBIT_PATH = 'M ' + PTS.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L ');
const ORBIT_LEN = PTS.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - PTS[i - 1]![0], p[1] - PTS[i - 1]![1]) : 0), 0) + 2;
const ang = (-50 * Math.PI) / 180, L = 17, [ax, ay] = [87, 17];
const side = (s: number): string => `${(ax - Math.cos(ang) * L * 0.45 + Math.cos(ang + Math.PI / 2) * s * L * 0.55).toFixed(2)},${(ay - Math.sin(ang) * L * 0.45 + Math.sin(ang + Math.PI / 2) * s * L * 0.55).toFixed(2)}`;
const ARROW = `${(ax + Math.cos(ang) * L * 0.55).toFixed(2)},${(ay + Math.sin(ang) * L * 0.55).toFixed(2)} ${side(1)} ${side(-1)}`;

/**
 * The PaisaDuniya mark: a deep-teal P (Paisa) holding a globe (Duniya), a mint orbit for money in motion, and an orange arrow,
 * on a white tile. `draw` (0→1) strokes the orbit on, `pop` (0→1) fades the arrow in. Pass static 1s for a finished logo.
 */
export function AppLogo({ size, draw, pop, tile = true }: { size: number; draw: SharedValue<number>; pop: SharedValue<number>; tile?: boolean }) {
  const orbit = useAnimatedProps(() => ({ strokeDashoffset: ORBIT_LEN * (1 - Math.min(1, draw.value * 1.1)) }));
  const arrow = useAnimatedProps(() => ({ opacity: pop.value }));
  return (
    <Svg width={size} height={size} viewBox={tile ? '-14 -14 128 128' : '0 0 100 100'}>
      <Defs>
        <LinearGradient id="orb" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#08B875" /><Stop offset="1" stopColor="#27DDA0" /></LinearGradient>
        <LinearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#FFFFFF" /><Stop offset="1" stopColor="#E2F8EE" /></LinearGradient>
      </Defs>
      {tile ? <Rect x={-14} y={-14} width={128} height={128} rx={30} fill="url(#tile)" /> : null}
      <G transform={`translate(${-SKEW * 50} 0) skewX(${-(Math.atan(SKEW) * 180) / Math.PI})`} fill="#064E4A">
        <Rect x={24} y={10} width={23} height={85} rx={5} />
        <Rect x={24} y={10} width={60} height={58} rx={29} />
      </G>
      <G fill="none" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round">
        <Circle cx={55} cy={39} r={17} />
        <Ellipse cx={55} cy={39} rx={7.14} ry={17} />
        <Path d="M 38 39 H 72 M 55 22 V 56 M 40.7 30.5 H 69.3 M 40.7 47.5 H 69.3" />
      </G>
      <APath d={ORBIT_PATH} fill="none" stroke="url(#orb)" strokeWidth={4.6} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={`${ORBIT_LEN} ${ORBIT_LEN}`} animatedProps={orbit} />
      <APoly points={ARROW} fill="#FFA114" animatedProps={arrow} />
    </Svg>
  );
}
