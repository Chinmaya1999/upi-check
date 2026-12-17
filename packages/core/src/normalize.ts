import type { PaymentChannel, Paise, RawTransaction, TxnDirection, TxnStatus } from './types';

const IST_OFFSET_MIN = 330;

export function parseAmountPaise(raw: RawTransaction): Paise {
  if (raw.amountPaise !== undefined) {
    if (!Number.isInteger(raw.amountPaise)) throw new Error('amountPaise must be an integer');
    return Math.abs(raw.amountPaise);
  }
  if (raw.amount === undefined) throw new Error('missing amount');
  const s = String(raw.amount).replace(/[₹,\s]|INR|Rs\.?/gi, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new Error(`invalid amount "${raw.amount}"`);
  const [whole, frac = ''] = s.replace('-', '').split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** Date.parse rolls 31 February over into March; such a date is a mistake and must be refused. */
function assertRealDate(y: number, m: number, d: number, hh: number, input: string): void {
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate() || hh > 23) throw new Error(`invalid date "${input}"`);
}

/** Newest first by instant. Stored times mix "+05:30" and "Z", so comparing the strings would misorder them. */
export const newestFirst = (a: { occurredAt: string }, b: { occurredAt: string }) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt);

/** Returns ISO-8601 with +05:30 offset unless the input carries its own offset. */
export function parseDate(input: string): string {
  const s = input.trim();
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmy) {
    const [, d, m, y, hh = '0', mm = '0', ss = '0'] = dmy;
    const year = y!.length === 2 ? 2000 + Number(y) : Number(y);
    const p = (n: string | number, w = 2) => String(n).padStart(w, '0');
    assertRealDate(year, Number(m), Number(d), Number(hh), input);
    return `${year}-${p(m!)}-${p(d!)}T${p(hh)}:${p(mm)}:${p(ss)}+05:30`;
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}))?/);
  if (iso) assertRealDate(Number(iso[1]), Number(iso[2]), Number(iso[3]), Number(iso[4] ?? 0), input);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00+05:30`;
  const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/.test(s);
  const t = Date.parse(hasOffset ? s : `${s}+05:30`);
  if (Number.isNaN(t)) throw new Error(`invalid date "${input}"`);
  return new Date(t).toISOString();
}

/** yyyy-mm-dd of the instant in IST. All "today" logic keys off this. */
export function dayKeyOf(iso: string | number | Date): string {
  const ms = typeof iso === 'number' ? iso : new Date(iso).getTime();
  return new Date(ms + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

export function normalizeStatus(s?: string): TxnStatus {
  const v = (s ?? 'success').toLowerCase();
  if (/fail|declin|reject|unsuccess/.test(v)) return 'failed';
  if (/pend|process|initiat|await/.test(v)) return 'pending';
  if (/revers/.test(v)) return 'reversed';
  return 'confirmed';
}

/** Direction from explicit field, else from narration wording. Returns null if ambiguous. */
export function detectDirection(raw: RawTransaction): TxnDirection | null {
  if (raw.direction) return raw.direction;
  const n = raw.narration.toLowerCase();
  if (/\b(debited|paid to|sent to|withdrawn|purchase|spent)\b/.test(n)) return 'debit';
  if (/\b(credited|received from|deposit|refund|cashback)\b/.test(n)) return 'credit';
  return null;
}

/** UPI RRNs are 12 digits; also accepts explicit reference field. */
export function extractReference(raw: RawTransaction): string | null {
  if (raw.reference?.trim()) return raw.reference.trim().toUpperCase();
  const m = raw.narration.match(/(?:UPI[/-]|RRN[: ]|Ref(?:erence)?(?: No\.?)?[: ]+|UTR[: ]+)(?:[A-Z]+[/-])?(\d{12})\b/i);
  if (m) return m[1]!;
  // A bare 12-digit number, unless it is a phone number to call or text ("SMS BLOCK to 919951860002").
  for (const n of raw.narration.matchAll(/\b\d{12}\b/g)) {
    const before = raw.narration.slice(0, n.index);
    if (!/^1[89]00/.test(n[0]) && !/(?:\bto|\bcall(?: us)?(?: on| at)?|\bdial|\bwhatsapp|\bhelpline|\+)\s*:?\s*$/i.test(before)) return n[0];
  }
  return null;
}

export function detectChannel(narration: string): PaymentChannel {
  const n = narration.toUpperCase();
  if (/\bUPI\b|@[A-Z]{2,}/.test(n)) return 'upi';
  if (/\b(NEFT|IMPS|RTGS)\b/.test(n)) return 'bank_transfer';
  if (/\b(POS|ATM|CARD|VISA|MASTERCARD|RUPAY)\b/.test(n)) return 'card';
  if (/\bCASH\b/.test(n)) return 'cash';
  return 'other';
}

/** Best-effort merchant label pulled from common bank narration formats. */
export function extractMerchant(narration: string, direction?: TxnDirection): string {
  const parts = narration.split('/').map((p) => p.trim());
  if (/^UPI$/i.test(parts[0] ?? '') && parts.length >= 4) {
    // UPI/<type>/<rrn>/<name>/...  or UPI/<rrn>/<name>/...
    const nameIdx = /^\d{12}$/.test(parts[1] ?? '') ? 2 : 3;
    if (parts[nameIdx]) return tidy(parts[nameIdx]!);
  }
  const m = narration.match(/(?:paid to|sent to|received from|at)\s+([A-Za-z0-9 &.'-]{2,40})/i);
  if (m) return tidy(m[1]!);
  // Free-text bank alert ("debited from a/c ... trf to RAHUL Ref ..."): take the name after to/from, unless it is the user's own account.
  const party = narration.match(/\b(?:trf to|transfer(?:red)? to|to|from)\s+(?!your\b|a\/c|ac\b|acct?\b|account|card|vpa\b|self\b|beneficiary|\d)([A-Za-z][A-Za-z0-9 &.'-]{1,30}?)(?=\s+(?:on|ref|upi|via|using|txn|at|bal|avl|call|dt)\b|[.,;(]|$)/i)?.[1];
  if (party && !/\b(?:bank|a\/c)\b/i.test(party)) return tidy(party);
  // A raw alert has no payee to show: label it by what happened instead of echoing the SMS text.
  if (/^(?:rs\.?|inr|₹)\s*[\d,]/i.test(narration.trim()) || /\b(?:debited|credited)\b/i.test(narration)) {
    return direction === 'credit' ? 'Money received' : direction === 'debit' ? 'Bank debit' : 'Bank transaction';
  }
  return tidy(narration.replace(/\d{6,}/g, '').slice(0, 40)) || 'Unknown';
}

function tidy(s: string): string {
  return s.replace(/@[a-z0-9]+$/i, '').replace(/\s+/g, ' ').trim()
    .replace(/\w\S*/g, (w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase());
}

export function normalizeNarration(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
