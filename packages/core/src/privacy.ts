import type { Transaction } from './types';

/** Prefix of an uploaded narration that replaced the message text. */
export const PRIVATE_NARRATION = 'ALERT/';

/** Two 32-bit FNV-1a passes: enough to tell messages apart, and the text cannot be read back. */
function digest(s: string): string {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * A fingerprint with its narration part hashed. Reference fingerprints hold no message text and stay as they are.
 * Safe to apply twice, so a stored fingerprint and a restored (already hashed) one compare equal.
 */
export function privateFingerprint(fp: string): string {
  if (!fp.startsWith('nr|')) return fp;
  const parts = fp.split('|');
  const text = parts.slice(5).join('|');
  if (text.startsWith('#')) return fp;
  return [...parts.slice(0, 5), '#' + digest(text)].join('|');
}

/** The copy of a transaction that may leave the phone: no SMS or notification wording anywhere in it. */
export function redactForUpload(t: Transaction): Transaction {
  const fromAlert = (s: string) => s === 'sms' || s === 'notification';
  // "UPI/ref/name" narrations are rebuilt by the parser and carry no message text.
  const hide = t.sources.some(fromAlert) && !t.narration.startsWith('UPI/') && !t.narration.startsWith(PRIVATE_NARRATION);
  return {
    ...t,
    narration: hide ? PRIVATE_NARRATION + t.merchant : t.narration,
    fingerprint: privateFingerprint(t.fingerprint),
    altFingerprints: t.altFingerprints.map(privateFingerprint),
    originals: t.originals.map((o) => (fromAlert(o.source) ? { ...o, payload: null } : o)),
  };
}
