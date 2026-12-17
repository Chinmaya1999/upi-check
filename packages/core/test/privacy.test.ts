import { describe, expect, it } from 'vitest';
import { privateFingerprint, redactForUpload } from '../src/privacy';
import { findDuplicate, fingerprintOf } from '../src/engine';
import type { Transaction } from '../src/types';

const text = 'Rs.500 debited from a/c XX1234 at SHARMA STORES. Avl bal Rs.9,120';
const base = {
  id: 't1', accountId: 'xx1234', amountPaise: 50000, direction: 'debit', dayKey: '2026-12-01', occurredAt: '2026-12-01T10:00:00.000Z',
  narration: text, merchant: 'Sharma Stores', reference: undefined, sources: ['sms'], altFingerprints: [] as string[],
  originals: [{ source: 'sms', payload: { address: 'VM-HDFCBK', body: text, date: 1 }, receivedAt: '2026-12-01T10:00:00.000Z' }],
} as unknown as Transaction;
const local: Transaction = { ...base, fingerprint: fingerprintOf(base, true) };

describe('redactForUpload', () => {
  it('leaves no message wording in what is uploaded', () => {
    const json = JSON.stringify(redactForUpload(local)).toLowerCase();
    for (const word of ['debited', 'xx1234 at', 'avl', '9,120', '9120', 'hdfcbk']) expect(json).not.toContain(word);
  });
  it('is stable when applied twice', () => {
    expect(redactForUpload(redactForUpload(local))).toEqual(redactForUpload(local));
  });
  it('keeps reference fingerprints', () => {
    expect(privateFingerprint('ref|a|123456789012|100|debit')).toBe('ref|a|123456789012|100|debit');
  });
  it('still matches a restored copy when the same message is read again', () => {
    const restored = redactForUpload(local);
    const reread = { ...local, id: 't2', originals: [] };
    expect(findDuplicate(reread, [restored])?.id).toBe('t1');
  });
  it('keeps hand-typed notes', () => {
    const manual = { ...base, sources: ['manual'], originals: [], narration: 'lunch with team', fingerprint: 'x' } as Transaction;
    expect(redactForUpload(manual).narration).toBe('lunch with team');
  });
});
