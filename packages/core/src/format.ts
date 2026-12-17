import type { Paise } from './types';

/** ₹1,25,000 (Indian digit grouping), no Intl dependency so it works on Hermes. */
export function formatINR(paise: Paise, opts: { decimals?: boolean } = {}): string {
  const abs = Math.round(Math.abs(paise));
  const neg = paise < 0 && abs > 0;
  const whole = Math.floor(abs / 100).toString();
  const frac = abs % 100;
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  const grouped = rest ? `${rest},${last3}` : last3;
  const showFrac = opts.decimals ?? frac !== 0;
  return `${neg ? '-' : ''}₹${grouped}${showFrac ? '.' + String(frac).padStart(2, '0') : ''}`;
}
