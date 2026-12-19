import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

/** One hand giving a coin, the other holding a rupee note, with arrows showing money moving. Vector, so it stays sharp at any size. */
export function CashExchangeIcon({ size = 40 }: { size?: number }) {
  const SKIN = '#FFCDBB', SLEEVE = '#5FE0D6', SLEEVE_DARK = '#1FA9A8', LINE = '#111';
  const rupee = (d: string, w: number) => <Path d={d} fill="none" stroke={LINE} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <G stroke={LINE} strokeWidth={2.3} strokeLinejoin="round" strokeLinecap="round">
        <Path d="M40 66 L84 54 L88 68 L44 80 Z" fill={SLEEVE_DARK} />
        <Circle cx={26} cy={19} r={15.5} fill="#FF8A3D" />
        <Circle cx={26} cy={19} r={10.5} fill="#FFA85C" />
        <Circle cx={44} cy={31} r={17} fill="#FFB347" />
        <Circle cx={44} cy={31} r={12} fill="#FFE1B3" />
        {rupee('M39 26H49 M39 29.4H49 M40 26H43C48.5 26 48.5 33.4 43 33.4H40 L47.5 40', 2.2)}
        <Path d="M60 8 C66 6 72 9 80 13 L88 15 L88 30 L78 31 C68 33 60 31 54 29 C48 28 50 22 56 22 L66 21 C62 18 58 18 54 17 C54 12 56 9 60 8 Z" fill={SKIN} />
        <Rect x={88} y={10} width={10} height={24} rx={2.5} fill={SLEEVE} />
        <Rect x={91} y={14} width={4} height={12} rx={1} fill={SLEEVE_DARK} strokeWidth={0} />
        <Rect x={35} y={62} width={55} height={31} rx={2.5} fill="#66E3DC" />
        <Rect x={40} y={66} width={45} height={23} rx={2} fill="#F3F3F3" strokeWidth={1.8} />
        <Circle cx={62.5} cy={77.5} r={9.5} fill="#FFD58A" />
        {rupee('M58 73H67 M58 76.2H67 M59 73H62C66.8 73 66.8 79.6 62 79.6H59 L65.8 85.6', 2)}
        <Path d="M11 66 L34 62 C40 61 46 62 50 64 C53 66 51 70 47 70 L40 70 C43 73 44 77 40 79 L29 80 C24 81 18 80 11 84 Z" fill={SKIN} />
        <Rect x={1.5} y={63} width={10} height={24} rx={2.5} fill={SLEEVE} />
        <Rect x={4.5} y={67} width={4} height={12} rx={1} fill={SLEEVE_DARK} strokeWidth={0} />
        <Path d="M9 30 V52 M3.5 46 L9 52 L14.5 46" fill="none" strokeWidth={2.6} />
        <Path d="M9 22 V25" fill="none" strokeWidth={2.6} />
        <Path d="M77 56 V38 M71.5 44 L77 38 L82.5 44" fill="none" strokeWidth={2.6} />
      </G>
    </Svg>
  );
}
