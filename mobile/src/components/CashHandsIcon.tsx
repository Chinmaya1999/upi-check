import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

/** A hand giving a rupee note to an open hand: the "add cash transaction" mark. Drawn as vectors, so it stays sharp at any size. */
export function CashHandsIcon({ size = 40 }: { size?: number }) {
  const SKIN = '#F4A582', SKIN_LINE = '#E08E69', SLEEVE = '#2F3B34';
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {/* receiving hand */}
      <Rect x={80} y={70} width={16} height={22} rx={4} fill={SLEEVE} transform="rotate(-28 88 81)" />
      <Path d="M26 76 C36 69 50 70 60 74 C64 75 66 78 63 80 L52 80 C56 83 62 82 70 79 L80 75 L84 86 L66 92 C54 96 40 94 30 88 Z" fill={SKIN} />
      <Path d="M52 80 L63 80" stroke={SKIN_LINE} strokeWidth={1.6} strokeLinecap="round" />
      {/* the note */}
      <G transform="rotate(24 52 46)">
        <Rect x={22} y={31} width={60} height={32} rx={4} fill="#3FA34D" />
        <Rect x={26} y={35} width={52} height={24} rx={2.5} fill="none" stroke="#9AD7A0" strokeWidth={1.4} />
        <Circle cx={52} cy={47} r={10} fill="#1F7A32" />
        <Path d="M47 42H57 M47 45.6H57 M48 42H51C56 42 56 49.4 51 49.4H48 L55 55.5" fill="none" stroke="#fff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={32} cy={47} r={3} fill="#9AD7A0" />
        <Circle cx={72} cy={47} r={3} fill="#9AD7A0" />
      </G>
      {/* giving hand */}
      <Rect x={4} y={6} width={20} height={22} rx={4.5} fill={SLEEVE} transform="rotate(-24 14 17)" />
      <Path d="M22 14 C32 8 44 12 54 20 C57 23 55 27 51 26 L46 25 L44 31 C36 28 32 30 26 36 Z" fill={SKIN} />
      <Path d="M44 31 L46 25" stroke={SKIN_LINE} strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}
