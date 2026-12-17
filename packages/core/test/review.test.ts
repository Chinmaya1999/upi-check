import { describe, expect, it } from 'vitest';
import {
  analyzeHistory, askMoney, attributeApps, balanceFromSms, buildDashboard, categorize, categoryBreakdown, categoryReport, extraBudgetStatus,
  formatINR, ingestBatch, parseAppNotification, parseBankSms, parseDate, safeToSpendToday, summarizeDay, type RawTransaction, type Transaction,
} from '../src';

const T = Date.parse('2026-11-04T09:15:00+05:30');
const sms = (body: string, id = 1, date = T) => parseBankSms({ id, address: 'AX-HDFCBK', body, date });
const ingest = (raws: RawTransaction[], existing: Transaction[] = []) =>
  ingestBatch(raws, { existing, consents: [{ id: 'c', accountId: '*', sources: ['notification'], status: 'active' }] }).store;
const manual = (narration: string, amount: number, date: string, extra: Partial<RawTransaction> = {}): RawTransaction =>
  ({ source: 'manual', accountId: 'a1', amount, date, direction: 'debit', narration, ...extra });

describe('completed bank debits that used to be dropped', () => {
  it.each([
    'Rs.500.00 debited from a/c XX1234 on 04-11-26. If not done by you call 18001234567',
    'Rs.5000 debited from a/c XX1234 towards loan EMI',
    'Rs.199 debited from a/c XX1234 towards UPI AutoPay NETFLIX. UPI Ref 412345678901',
    'Rs.900 debited from a/c XX1234 for bill of BESCOM',
    'Rs 500 debited from a/c XX1234. If txn failed, money is credited back in 3 days',
    'Rs.500 debited from a/c XX1234. Not you? Visit https://hdfcbk.io/x to block',
    'Rs.500 spent on HDFC Bank Card x1234 at AMAZON. Available limit of Rs.9000',
    'Rs.500 spent on HDFC Bank Card x1234 at AMAZON. Please use NetBanking for details',
  ])('%s', (body) => expect(sms(body)).toMatchObject({ direction: 'debit' }));

  it('still ignores future debits, mandates and loan spam', () => {
    for (const b of [
      'Rs.500 will be debited from a/c XX1234 for AutoPay', 'E-mandate of Rs.500 registered on card XX1234',
      'EMI of Rs.500 to be debited from a/c XX1234 for your loan', 'Get loan of Rs.50000 credited to your a/c in 2 mins',
      'Use code SAVE50 on your card, Rs.500 debited', 'Refund of Rs.500 has been initiated to your card XX1234',
      'Txn of Rs.500 on a/c XX1234 failed. If debited, it will be reversed',
      'Your reversal request of Rs.500 on a/c XX1234 has been received',
    ]) expect(sms(b), b).toBeNull();
  });
});

describe('refunds and failed payments', () => {
  it('reads a completed reversal as a credit that cancels the debit', () => {
    const debit = sms('Rs.500 debited from a/c XX1234 to VPA shop@ybl (UPI Ref No 412345678901)', 1)!;
    const back = sms('Your UPI txn of Rs.500 failed. Rs.500 has been reversed to your a/c XX1234', 2, T + 60_000)!;
    expect(back).toMatchObject({ direction: 'credit', amount: '500' });
    expect(summarizeDay(ingest([debit, back]), '2026-11-04')).toMatchObject({ expensePaise: 0, incomePaise: 0 });
  });
  it('keeps the word "refund" when the narration is rebuilt from the UPI reference', () => {
    const debit = sms('Rs.500 debited from a/c XX1234 to Amazon (UPI Ref No 412345678901)', 1)!;
    const back = sms('Rs.500 credited to a/c XX1234 as refund from Amazon. UPI Ref 412345678902', 2, T + 3600_000)!;
    expect(summarizeDay(ingest([debit, back]), '2026-11-04')).toMatchObject({ expensePaise: 0, incomePaise: 0, refundPaise: 50000 });
  });
  it('links a partial refund to the purchase so its category goes down too', () => {
    const store = ingest([
      manual('Paid to Myntra', 1000, '2026-11-01'),
      manual('Refund from Myntra', 200, '2026-11-03', { direction: 'credit' }),
    ]);
    expect(categoryBreakdown(store, '2026-11-01', '2026-11-30')).toEqual([{ categoryId: 'shopping', paise: 80000 }]);
  });
});

describe('amounts, balances, references and dates', () => {
  it('does not read "rs" inside a word as rupees', () => {
    expect(sms('Dear users 2 Your a/c XX1234 debited by 500.00 towards UPI')).toMatchObject({ amount: '500.00' });
    expect(sms('INR 1,000.50 Cr credited to a/c XX1234')).toMatchObject({ amount: '1000.50' });
  });
  it('reads "Bal:" and "Available Balance is Rs."', () => {
    expect(balanceFromSms('debited. Bal:2331.75 Call')).toBe(233175);
    expect(balanceFromSms('Available Balance is Rs. 900.')).toBe(90000);
  });
  it('never takes a helpline number as the UPI reference', () => {
    const c = (i: number, at: string) => sms(`Rs.100 spent on Bank Card XX1234 at ${at}. SMS BLOCK 1234 to 919951860002`, i, T + i * 3600_000)!;
    const store = ingest([c(1, 'ABC'), c(2, 'XYZ')]);
    expect(store).toHaveLength(2);
    expect(store[0]!.reference).toBeNull();
  });
  it('does not import the same SMS again when the parser now reads it differently', () => {
    const r = sms('Rs.100 spent on Bank Card XX1234 at ABC')!;
    const old = ingest([r]).map((t) => ({ ...t, reference: '919951860002', fingerprint: 'old' }));
    expect(ingest([r], old)).toHaveLength(1);
  });
  it('rejects impossible calendar dates instead of rolling them over or crashing', () => {
    for (const d of ['31/02/2026', '10/13/2026', '2026-02-30', '29/02/2027', '2026-11-04T25:00:00']) expect(() => parseDate(d), d).toThrow();
    expect(parseDate('29/02/2028')).toContain('2028-02-29');
  });
  it('orders mixed +05:30 and Z timestamps by instant', () => {
    const [a] = ingest([manual('Paid to Early', 1, '04/11/2026 20:00')]);
    const [b] = ingest([manual('Paid to Late', 2, '2026-11-04T15:00:00.000Z')]); // 20:30 IST
    expect(buildDashboard([a!, b!], new Date(T + 86400_000)).recent[0]!.merchant).toBe('Late');
  });
});

describe('duplicates, app attribution and hidden entries', () => {
  it('does not merge two payments just because both narrations say UPI', () => {
    const one = ingest([manual('UPI Rahul', 50, '2026-11-04')]);
    expect(ingest([manual('UPI Priya', 50, '2026-11-04', { source: 'csv' })], one)).toHaveLength(2);
  });
  it('keeps an entry hidden when its bank SMS arrives later', () => {
    const app = parseAppNotification({ id: '1', pkg: 'com.phonepe.app', title: 'PhonePe', text: 'Paid ₹500 to Ravi', postedAt: T })!;
    const [a] = ingest([app]);
    const [b] = ingest([sms('Rs.500 debited from a/c XX1234')!]);
    expect(attributeApps([{ ...a!, hidden: true }, b!]).update[0]!.hidden).toBe(true);
  });
  it('leaves hidden entries out of history, category report and dashboard counts', () => {
    const txns = ingest([manual('Paid to Secret Shop', 5, '2026-11-04', { status: 'PENDING' }), manual('Paid to Gift Shop', 7, '2026-11-04')])
      .map((t) => ({ ...t, hidden: true, needsReview: true }));
    expect(analyzeHistory(txns).txnCount).toBe(0);
    expect(categoryReport(txns, null, null)).toEqual([]);
    expect(buildDashboard(txns, new Date(T))).toMatchObject({ pendingCount: 0, reviewCount: 0, recent: [] });
  });
});

describe('categories', () => {
  it.each(['Ravi Kumar', 'Coca Cola', 'Trent', 'Gulab Jewels', 'Chaitanya', 'Republic', 'Panchal', 'Toyota'])('%s is not guessed from letters inside a word', (m) => {
    expect(categorize(m, '', 'debit').categoryId).toBe('uncategorized');
  });
  it('does not treat the bank name "Airtel Payments Bank" as a phone bill', () => {
    expect(categorize('Bank debit', 'Rs. 33.00 debited from Airtel Payments Bank a/c', 'debit').categoryId).toBe('uncategorized');
  });
  it('keeps the real matches', () => {
    for (const [m, c] of [['Vi Recharge', 'bills'], ['HPGas', 'bills'], ['Ola', 'transport'], ['Chai Point', 'food'], ['Lal PathLabs', 'health'], ['OYO Rooms', 'travel'], ['LIC', 'bills']] as const) {
      expect(categorize(m, '', 'debit').categoryId, m).toBe(c);
    }
  });
});

describe('budgets, formatting and questions', () => {
  it('does not divide by zero days', () => {
    expect(safeToSpendToday({ remainingPaise: 1000, daysLeft: 0 }, 0)).toEqual({ allowancePaise: 1000, leftPaise: 1000 });
  });
  it('does not round 99.6% up to "used up" or 100.4% down to "not over"', () => {
    const b = { id: 'b', name: 'n', limitPaise: 1000_00, categoryId: null, from: null, to: null };
    expect(extraBudgetStatus(ingest([manual('x', 996, '2026-11-04')]), b, '2026-11-04').pct).toBe(99);
    expect(extraBudgetStatus(ingest([manual('x', 1004, '2026-11-04')]), b, '2026-11-04').pct).toBe(101);
  });
  it('never prints a fraction of a paisa', () => {
    expect(formatINR(100.5)).toBe('₹1.01');
    expect(formatINR(-0.2)).toBe('₹0');
  });
  const now = new Date('2026-12-17T10:00:00+05:30');
  const data = ingest([
    manual('Paid to Swiggy', 100, '2025-03-10'), manual('Paid to Swiggy', 200, '2026-03-10'), manual('Paid to Swiggy', 30, '2026-12-15'),
    manual('Paid to Amazon', 500, '2026-12-01'), manual('Refund from Amazon', 500, '2026-12-02', { direction: 'credit' }),
  ]);
  it.each([
    ['how much did i spend in march 2025', '₹100 in March 2025'],
    ['how much did i spend last year', '₹100 last year'],
    ['how much did i spend in the last 7 days', '₹30 in the last 7 days'],
    ['how much did i spend on amazon this month', '₹0 on amazon'],
  ])('%s', (q, want) => expect(askMoney(q, data, null, now).text).toContain(want));
});
