import { newestFirst, type Transaction } from '@upi/core';
import { bankOf } from './banks';

const WINDOW_MS = 3 * 60_000;
/** A bank re-delivering the very same reference-less SMS can land hours later with a new timestamp. */
const RESEND_WINDOW_MS = 3 * 3600_000;
const smsText = (t: Transaction) => t.originals.flatMap((o) => {
  const p = o.payload as { address?: string; body?: string } | null;
  return p?.address && p.body ? [`${p.address}|${p.body.replace(/\s+/g, ' ').trim()}`] : [];
});
/** Byte-identical alert text from the same sender, with no reference to tell two payments apart. */
const sameText = (a: Transaction, b: Transaction) => {
  if (a.reference || b.reference) return false;
  const ka = smsText(a), kb = smsText(b);
  return ka.length > 0 && ka.some((k) => kb.includes(k));
};
/** Same bank, ignoring which account number the SMS mentioned (some SMS omit it). */
const brand = (t: Transaction) => bankOf(t).id.split(':')[0]!;

/**
 * One payment often produces two bank SMS (different sender code or wording, no shared reference).
 * Treat same bank + direction + amount within 3 minutes as one transaction — unless both carry
 * *different* references, which proves they are genuinely separate payments.
 * Returns the survivors that changed and the ids to delete.
 */
export function dedupeNear(all: Transaction[]): { update: Transaction[]; remove: string[] } {
  // Entries typed by hand are never collapsed: two cash payments of the same amount are two payments.
  const live = all.filter((t) => t.status !== 'failed' && !t.accountId.startsWith('app:') && !t.sources.every((s) => s === 'manual'));
  const groups = new Map<string, Transaction[]>();
  for (const t of live) {
    const k = `${brand(t)}|${t.direction}|${t.amountPaise}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
  }
  const remove: string[] = [];
  const changed = new Map<string, Transaction>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => newestFirst(b, a));
    const survivors: Transaction[] = [];
    for (const t of list) {
      const at = Date.parse(t.occurredAt);
      const twin = survivors.find((s) =>
        (Math.abs(Date.parse(s.occurredAt) - at) <= WINDOW_MS ||
          (Math.abs(Date.parse(s.occurredAt) - at) <= RESEND_WINDOW_MS && sameText(s, t))) &&
        !(s.reference && t.reference && s.reference !== t.reference));
      if (!twin) { survivors.push(t); continue; }
      const i = survivors.indexOf(twin);
      // Keep what the user corrected; otherwise the record that has the bank reference.
      const rich = !!t.edited !== !!twin.edited ? (t.edited ? t : twin) : t.reference && !twin.reference ? t : twin;
      const other = rich === t ? twin : t;
      const merged: Transaction = {
        ...rich,
        hidden: rich.hidden || other.hidden,
        edited: rich.edited || other.edited,
        reference: rich.reference ?? other.reference,
        paymentApp: rich.paymentApp !== 'unknown' ? rich.paymentApp : other.paymentApp,
        sources: [...new Set([...rich.sources, ...other.sources])],
        originals: [...rich.originals, ...other.originals],
        altFingerprints: [...new Set([...rich.altFingerprints, ...other.altFingerprints, other.fingerprint])].filter((f) => f !== rich.fingerprint),
      };
      survivors[i] = merged; changed.set(merged.id, merged);
      remove.push(other.id); changed.delete(other.id);
    }
  }
  return { update: [...changed.values()], remove };
}
