import { describe, expect, it } from 'vitest';
import { forecastMonth, goalProgress, healthScore, monthDays, monthsAhead, recurringPayments, type Transaction } from '../src';

let n = 0;
const txn = (dayKey: string, rupees: number, merchant: string, direction: 'debit' | 'credit' = 'debit') => ({
  id: `t${n++}`, dayKey, occurredAt: `${dayKey}T10:00:00+05:30`, amountPaise: rupees * 100, merchant, direction,
  status: 'confirmed', kind: 'normal', categoryId: 'other',
}) as Transaction;
const now = new Date('2026-12-17T12:00:00+05:30');

describe('recurringPayments', () => {
  it('finds a monthly payment and says when it is next due', () => {
    const r = recurringPayments([txn('2026-09-20', 649, 'Netflix'), txn('2026-10-20', 649, 'Netflix'), txn('2026-11-20', 649, 'Netflix')], now);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ merchant: 'Netflix', amountPaise: 649_00, count: 3, nextDay: '2026-12-20' });
  });
  it('keeps a month-end bill at month end after a short month', () => {
    const r = recurringPayments([txn('2026-09-30', 900, 'Rent'), txn('2026-10-31', 900, 'Rent'), txn('2026-11-30', 900, 'Rent')], now);
    expect(r[0]!.nextDay).toBe('2026-12-31');
  });
  it('ignores frequent shopping, two-off payments, cancelled plans and nameless alerts', () => {
    const txns = [
      txn('2026-12-01', 300, 'Swiggy'), txn('2026-12-05', 310, 'Swiggy'), txn('2026-12-09', 305, 'Swiggy'),
      txn('2026-10-10', 199, 'Spotify'), txn('2026-11-10', 199, 'Spotify'),
      txn('2026-05-02', 500, 'Gym'), txn('2026-06-02', 500, 'Gym'), txn('2026-07-02', 500, 'Gym'),
      txn('2026-10-03', 100, 'Bank debit'), txn('2026-11-03', 100, 'Bank debit'), txn('2026-12-03', 100, 'Bank debit'),
    ];
    expect(recurringPayments(txns, now)).toEqual([]);
  });
});

describe('recurringPayments for a frequently used payee', () => {
  it('does not call one repeating ride fare a monthly bill', () => {
    const txns = ['09', '10', '11', '12'].flatMap((m) => [['03', 99], ['05', 105], ['09', 117], ['15', 135]].map(([d, amt]) => txn(`2026-${m}-${d}`, amt as number, 'Uber')));
    expect(recurringPayments(txns, now)).toEqual([]);
  });
  it('still finds two plans from the same company', () => {
    const txns = ['09', '10', '11', '12'].flatMap((m) => [txn(`2026-${m}-03`, 199, 'Jio'), txn(`2026-${m}-04`, 999, 'Jio')]);
    expect(recurringPayments(txns, now)).toHaveLength(2);
  });
});

describe('forecastMonth', () => {
  it('adds upcoming bills and the everyday rate, without repeating rent', () => {
    const txns = [
      txn('2026-09-20', 1000, 'Rent'), txn('2026-10-20', 1000, 'Rent'), txn('2026-11-20', 1000, 'Rent'),
      txn('2026-12-02', 1700, 'Shop'),
    ];
    // 1700 spent in 17 days = 100/day, 14 days left, plus rent still due.
    expect(forecastMonth(txns, now)).toEqual({ spentPaise: 1700_00, upcomingPaise: 1000_00, projectedPaise: 4100_00 });
  });
  it('waits until there are a few days of data', () => {
    expect(forecastMonth([txn('2026-12-02', 500, 'Shop')], new Date('2026-12-03T12:00:00+05:30'))).toBeNull();
  });
});

describe('healthScore', () => {
  it('gives no score without history', () => {
    expect(healthScore([], now, null).score).toBeNull();
  });
  it('scores full marks for saving, steady spending and staying on budget', () => {
    const txns = ['09', '10', '11'].flatMap((m) => [txn(`2026-${m}-01`, 1000, 'Pay', 'credit'), txn(`2026-${m}-05`, 500, 'Shop')]);
    expect(healthScore(txns, now, 10_000_00).score).toBe(100);
  });
  it('leaves out a month the history only partly covers', () => {
    const h = healthScore([txn('2026-11-25', 500, 'Shop')], now, null);
    expect(h.parts.every((p) => p.score === null)).toBe(true);
  });
});

describe('goals and calendar', () => {
  it('splits what is left over the months remaining', () => {
    const g = { id: 'g', name: 'Laptop', targetPaise: 60_000_00, savedPaise: 12_000_00, byDay: monthsAhead(now, 6) };
    expect(goalProgress(g, now)).toEqual({ pct: 20, leftPaise: 48_000_00, perMonthPaise: 8_000_00, overdue: false });
    expect(goalProgress({ ...g, byDay: '2026-11-01' }, now).overdue).toBe(true);
    expect(monthsAhead(new Date('2026-12-31T12:00:00+05:30'), 2)).toBe('2027-02-28');
  });
  it('returns one entry per day of the month', () => {
    const days = monthDays([txn('2026-02-03', 40, 'Tea')], '2026-02');
    expect(days).toHaveLength(28);
    expect(days[2]!.expensePaise).toBe(40_00);
  });
});
