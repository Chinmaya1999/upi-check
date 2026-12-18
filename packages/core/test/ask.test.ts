import { describe, expect, it } from 'vitest';
import { askMoney, type Transaction } from '../src';

let n = 0;
const txn = (dayKey: string, rupees: number, merchant: string, direction: 'debit' | 'credit' = 'debit', categoryId = 'other') => ({
  id: `t${n++}`, dayKey, occurredAt: `${dayKey}T10:00:00+05:30`, amountPaise: rupees * 100, merchant, direction, categoryId,
  status: 'confirmed', kind: 'normal', hidden: false,
}) as Transaction;
const now = new Date('2026-12-17T12:00:00+05:30');
const data = [
  txn('2026-12-01', 50000, 'Employer', 'credit', 'salary'), txn('2026-12-02', 300, 'Swiggy', 'debit', 'food'), txn('2026-12-05', 450, 'Swiggy', 'debit', 'food'),
  txn('2026-12-10', 2000, 'Big Bazaar', 'debit', 'groceries'), txn('2026-12-17', 120, 'Metro', 'debit', 'transport'), txn('2026-11-10', 900, 'Amazon', 'debit', 'shopping'),
];
const ask = (q: string, budget: number | null = 1_000_000) => askMoney(q, data, budget, now).text;

describe('askMoney understands more than fixed phrases', () => {
  it('greets and helps', () => {
    expect(ask('hello')).toMatch(/Hello/);
    expect(ask('what can you do')).toMatch(/I can tell you/);
  });
  it('summarises, saves, averages', () => {
    expect(ask('how am I doing this month')).toMatch(/spent ₹2,870/);
    expect(ask('how much did I save this month')).toMatch(/saved ₹47,130/);
    expect(ask('what is my average daily spend')).toMatch(/a day/);
  });
  it('finds the biggest payment, top payee and amounts above a limit', () => {
    expect(ask('what was my biggest payment this month')).toMatch(/₹2,000 to Big Bazaar/);
    expect(ask('who did I pay the most')).toMatch(/Big Bazaar/);
    expect(askMoney('show payments above 400', data, null, now).txns.map((t) => t.merchant).sort()).toEqual(['Big Bazaar', 'Swiggy']);
  });
  it('covers budget, month-end and counting', () => {
    expect(ask('how much budget is left')).toMatch(/left of your ₹10,000 budget/);
    expect(ask('how much budget is left', null)).toMatch(/not set a budget/);
    expect(ask('what will I spend by the end of this month')).toMatch(/by the end of the month/);
    expect(ask('how many transactions this month')).toMatch(/^4 transactions/);
  });
  it('answers for a single date', () => {
    expect(ask('how much did I spend on 5 december')).toMatch(/₹450 on 5 December/);
  });
  it('understands Hinglish', () => {
    expect(ask('aaj kitna kharcha hua')).toMatch(/₹120 today/);
    expect(ask('is mahine kitna kharcha')).toMatch(/₹2,870 this month/);
  });
  it('still answers the old questions', () => {
    expect(ask('how much did I spend on food this month')).toMatch(/₹750/);
    expect(ask('compare last month and this month')).toMatch(/more/);
  });
});
