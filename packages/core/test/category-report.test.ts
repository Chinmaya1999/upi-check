import { describe, expect, it } from 'vitest';
import { categoryReport, type Transaction } from '../src';

const mk = (id: string, day: string, dir: 'debit' | 'credit', paise: number, cat: string, merchant: string): Transaction => ({
  id, dayKey: day, occurredAt: `${day}T05:00:00Z`, direction: dir, amountPaise: paise, categoryId: cat, merchant, status: 'confirmed', kind: 'purchase',
  narration: 'sms', sources: ['sms'], originals: [],
} as unknown as Transaction);

describe('categoryReport', () => {
  const t = [
    mk('1', '2026-10-05', 'debit', 1245000, 'emi', 'Bajaj Finserv'), mk('2', '2026-11-05', 'debit', 1245000, 'emi', 'Bajaj Finserv'),
    mk('3', '2026-11-07', 'debit', 500000, 'sip', 'Groww'), mk('4', '2026-11-01', 'credit', 8500000, 'salary', 'Money received'),
    mk('5', '2026-12-05', 'debit', 1245000, 'emi', 'Bajaj Finserv'),
  ];
  it('groups by category with dated rows and respects the range', () => {
    const r = categoryReport(t, '2026-11-01', '2026-11-30');
    expect(r.map((x) => x.categoryId).sort()).toEqual(['emi', 'salary', 'sip']);
    const emi = r.find((x) => x.categoryId === 'emi')!;
    expect(emi.debitPaise).toBe(1245000);
    expect(emi.groups[0]!.txns[0]!.dayKey).toBe('2026-11-05');
  });
  it('null range = all time', () => {
    expect(categoryReport(t, null, null).find((x) => x.categoryId === 'emi')!.count).toBe(3);
  });
});
