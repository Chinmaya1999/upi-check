import { describe, expect, it } from 'vitest';
import { analyzeHistory, ingestBatch, parseBankSms } from '../src';

const at = (iso: string) => Date.parse(iso);
const raw = (id: number, body: string, iso: string) => parseBankSms({ id, address: 'AX-HDFCBK', body, date: at(iso) })!;

describe('analyzeHistory', () => {
  const rows = [
    raw(1, 'Rs.100.00 debited from a/c XX1234 on 01-10-26 to VPA a@ybl (UPI Ref 412345678901)', '2026-10-01T10:00:00+05:30'),
    raw(2, 'Rs.2000.00 credited to a/c XX1234 on 15-10-26 from VPA b@ybl (UPI Ref 412345678902)', '2026-10-15T10:00:00+05:30'),
    raw(3, 'Rs.300.00 debited from a/c XX1234 on 02-11-26 to VPA c@ybl (UPI Ref 412345678903)', '2026-11-02T10:00:00+05:30'),
    raw(4, 'Rs.50.00 debited from a/c XX1234 on 02-11-26 to VPA d@ybl (UPI Ref 412345678904)', '2026-11-02T18:00:00+05:30'),
  ];
  const { store } = ingestBatch(rows, { existing: [], consents: [{ id: 'c', accountId: '*', sources: ['sms'], status: 'active' }], now: new Date('2026-11-04T12:00:00+05:30') });
  const h = analyzeHistory(store);

  it('totals debit and credit separately over all time', () => {
    expect(h.txnCount).toBe(4);
    expect(h.debitPaise).toBe(45000);
    expect(h.creditPaise).toBe(200000);
  });
  it('groups by month (newest first) and by day', () => {
    expect(h.months.map((m) => [m.month, m.debitPaise, m.creditPaise])).toEqual([['2026-11', 35000, 0], ['2026-10', 10000, 200000]]);
    expect(h.days[0]).toMatchObject({ dayKey: '2026-11-02', debitPaise: 35000, count: 2 });
  });
  it('reports the span, biggest items and daily average', () => {
    expect(h.firstDay).toBe('2026-10-01');
    expect(h.lastDay).toBe('2026-11-02');
    expect(h.spanDays).toBe(33);
    expect(h.biggestDebit?.amountPaise).toBe(30000);
    expect(h.biggestCredit?.amountPaise).toBe(200000);
    expect(h.avgDebitPerActiveDayPaise).toBe(Math.round(45000 / 2));
  });
  it('handles an empty history', () => {
    expect(analyzeHistory([])).toMatchObject({ txnCount: 0, firstDay: null, spanDays: 0, months: [] });
  });
});
