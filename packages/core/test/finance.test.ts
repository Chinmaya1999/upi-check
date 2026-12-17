import { describe, expect, it } from 'vitest';
import { askMoney, billDue, budgetLevel, buildInsights, debtTotals, extraBudgetStatus, filterTxns, latestBalances, netWorth, parseDayInput, periodReport, splitShare, summarizeDay, type Transaction } from '../src';

let n = 0;
const txn = (dayKey: string, rupees: number, merchant: string, over: Partial<Transaction> = {}) => ({
  id: `f${n++}`, accountId: 'HDFC:1234', dayKey, occurredAt: `${dayKey}T10:00:00+05:30`, amountPaise: rupees * 100, merchant, direction: 'debit',
  status: 'confirmed', kind: 'normal', categoryId: 'other', paymentApp: 'unknown', originals: [], ...over,
}) as Transaction;
const now = new Date('2026-12-17T12:00:00+05:30');
const data = [
  txn('2026-11-05', 1000, 'Swiggy', { categoryId: 'food' }),
  txn('2026-12-02', 450, 'Swiggy', { categoryId: 'food' }),
  txn('2026-12-15', 250, 'Uber', { categoryId: 'transport' }),
  txn('2026-12-16', 35000, 'Acme', { direction: 'credit', categoryId: 'salary' }),
  txn('2026-12-17', 999, 'Secret', { hidden: true }),
];

describe('filters, reports and hidden entries', () => {
  it('filters by amount, category and date', () => {
    expect(filterTxns(data, { from: '2026-12-01', categoryId: 'food' })).toHaveLength(1);
    expect(filterTxns(data, { minPaise: 300_00, maxPaise: 500_00 }).map((t) => t.merchant)).toEqual(['Swiggy']);
  });
  it('reads typed dates and rejects impossible ones', () => {
    expect(parseDayInput('5/12/26')).toBe('2026-12-05');
    expect(parseDayInput('2026-02-30')).toBeNull();
  });
  it('leaves hidden entries out of totals', () => {
    expect(summarizeDay(data, '2026-12-17').expensePaise).toBe(0);
  });
  it('reports income, expense, savings and the previous period', () => {
    const r = periodReport(data, '2026-12-01', '2026-12-17');
    expect(r).toMatchObject({ incomePaise: 35000_00, expensePaise: 700_00, savingsPaise: 34300_00, count: 3, days: 17 });
    expect(r.highestDay).toEqual({ dayKey: '2026-12-02', paise: 450_00 });
    expect(r.accounts[0]!.count).toBe(3);
    expect(periodReport(data, '2026-11-18', '2026-12-17').previous.expensePaise).toBe(1000_00);
  });
  it('takes the newest balance a bank SMS stated', () => {
    const sms = (day: string, bal: string) => txn(day, 1, 'x', { originals: [{ source: 'sms', receivedAt: '', payload: { body: `debited. Avl Bal Rs.${bal}` } }] });
    expect(latestBalances([sms('2026-12-01', '900.00'), sms('2026-12-10', '12,500.50')])[0]!.paise).toBe(1250050);
  });
});

describe('budgets, bills, debts', () => {
  it('tracks a category limit and its alert level', () => {
    const s = extraBudgetStatus(data, { id: 'b', name: 'Food', limitPaise: 500_00, categoryId: 'food', from: null, to: null }, '2026-12-17');
    expect([s.spent, s.pct, budgetLevel(s.pct)]).toEqual([450_00, 90, 80]);
    expect([budgetLevel(49), budgetLevel(100), budgetLevel(101)]).toEqual([null, 100, 101]);
  });
  it('rolls a paid bill to next month and clamps short months', () => {
    const b = { id: '1', name: 'Rent', amountPaise: 1, dueDom: 31, paidMonth: null };
    expect(billDue(b, '2026-02-10').dueDay).toBe('2026-02-28');
    expect(billDue({ ...b, paidMonth: '2026-12' }, '2026-12-17').dueDay).toBe('2027-01-31');
  });
  it('adds debts into net worth and splits with the remainder kept', () => {
    const debts = [{ id: '1', person: 'A', amountPaise: 500, owedToMe: true, note: '', settled: false }, { id: '2', person: 'B', amountPaise: 200, owedToMe: false, note: '', settled: false }];
    expect(debtTotals(debts)).toEqual({ toReceivePaise: 500, toPayPaise: 200 });
    expect(netWorth([{ id: 'h', name: 'Cash', amountPaise: 1000, liability: false }], debts).netPaise).toBe(1300);
    expect(splitShare(1000, 2)).toBe(333);
  });
});

describe('askMoney', () => {
  const ask = (q: string, budget: number | null = null) => askMoney(q, data, budget, now).text;
  it('answers payee, category, income and comparison questions from the data', () => {
    expect(ask('How much did I spend on Swiggy?')).toContain('₹450');
    expect(ask('How much did I spend on food last month?')).toContain('₹1,000');
    expect(ask('How much money did I receive this week?')).toContain('₹35,000');
    expect(ask('Compare my November and December expenses')).toMatch(/₹1,000.*₹700.*less/);
    expect(ask('Where did I spend the most money this month?')).toContain('Food');
  });
  it('works out what is safe tomorrow, and says so when it cannot', () => {
    // ₹15,700 budget - ₹700 = ₹15,000 over the 14 days after today.
    expect(ask('How much can I safely spend tomorrow?', 15_700_00)).toContain('₹1,071');
    expect(ask('How much can I safely spend tomorrow?')).toContain('Set a monthly budget');
    expect(ask('what is the weather')).toContain("can't answer");
    expect(ask('how much did I spend on zomato')).toContain('no payments');
  });
});

describe('double charge insight', () => {
  it('flags two different references for one payee and amount minutes apart', () => {
    const at = (m: string, ref: string) => txn('2026-12-16', 300, 'Cafe', { occurredAt: `2026-12-16T10:${m}:00+05:30`, reference: ref });
    expect(buildInsights([at('00', '1'), at('04', '2'), txn('2026-12-10', 5, 'z')], now)[0]!.kind).toBe('double');
  });
});
