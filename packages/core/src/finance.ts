import { balanceFromSms } from './sms';
import { addDays, categoryBreakdown, summarizeDay, summarizeRange } from './summary';
import type { Paise, PaymentApp, Transaction } from './types';

/** Filters, period reports, balances, extra budgets, bills, debts and net worth. All pure. */

const counted = (t: Transaction) => !t.hidden && t.status === 'confirmed' && t.kind !== 'reversal' && t.kind !== 'self_transfer';
const dayNo = (k: string) => Date.parse(`${k}T00:00:00Z`) / 86_400_000;

export interface TxnFilter {
  from?: string | null; to?: string | null;
  direction?: 'debit' | 'credit' | null;
  categoryId?: string | null;
  app?: PaymentApp | null;
  minPaise?: Paise | null; maxPaise?: Paise | null;
}
export function filterTxns(txns: Transaction[], f: TxnFilter): Transaction[] {
  return txns.filter((t) =>
    (!f.from || t.dayKey >= f.from) && (!f.to || t.dayKey <= f.to) &&
    (!f.direction || t.direction === f.direction) &&
    (!f.categoryId || t.categoryId === f.categoryId) &&
    (!f.app || t.paymentApp === f.app) &&
    (!f.minPaise || t.amountPaise >= f.minPaise) && (!f.maxPaise || t.amountPaise <= f.maxPaise));
}

/** "05-12-2026", "5/12/26" or "2026-12-05" -> "2026-12-05"; null when it is not a real date. */
export function parseDayInput(text: string): string | null {
  const s = text.trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  const [y, m, d] = iso ? [+iso[1]!, +iso[2]!, +iso[3]!] : dmy ? [dmy[3]!.length === 2 ? 2000 + +dmy[3]! : +dmy[3]!, +dmy[2]!, +dmy[1]!] : [0, 0, 0];
  const at = new Date(Date.UTC(y, m - 1, d));
  return y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
}

export interface PeriodReport {
  from: string; to: string; days: number;
  incomePaise: Paise; expensePaise: Paise; savingsPaise: Paise;
  count: number; avgDailyExpensePaise: Paise;
  highestDay: { dayKey: string; paise: Paise } | null;
  categories: { categoryId: string; paise: Paise }[];
  incomeSources: { name: string; paise: Paise }[];
  accounts: { key: string; debitPaise: Paise; creditPaise: Paise; count: number }[];
  /** The same number of days immediately before. */
  previous: { incomePaise: Paise; expensePaise: Paise };
}
export function periodReport(txns: Transaction[], from: string, to: string, accountKey: (t: Transaction) => string = (t) => t.accountId): PeriodReport {
  const sum = summarizeRange(txns, from, to);
  const rows = txns.filter((t) => counted(t) && t.dayKey >= from && t.dayKey <= to);
  const days = dayNo(to) - dayNo(from) + 1;
  const sources = new Map<string, number>();
  const accounts = new Map<string, PeriodReport['accounts'][number]>();
  for (const t of rows) {
    if (t.direction === 'credit' && t.kind === 'normal') sources.set(t.merchant, (sources.get(t.merchant) ?? 0) + t.amountPaise);
    const key = accountKey(t);
    const a = accounts.get(key) ?? { key, debitPaise: 0, creditPaise: 0, count: 0 };
    if (t.direction === 'debit') a.debitPaise += t.amountPaise; else a.creditPaise += t.amountPaise;
    a.count++; accounts.set(key, a);
  }
  const highest = [...new Set(rows.map((t) => t.dayKey))].map((k) => ({ dayKey: k, paise: summarizeDay(rows, k).expensePaise })).sort((a, b) => b.paise - a.paise)[0];
  const prev = summarizeRange(txns, addDays(from, -days), addDays(from, -1));
  return {
    from, to, days,
    incomePaise: sum.incomePaise, expensePaise: sum.expensePaise, savingsPaise: sum.incomePaise - sum.expensePaise,
    count: sum.count, avgDailyExpensePaise: Math.round(sum.expensePaise / Math.max(1, days)),
    highestDay: highest && highest.paise > 0 ? highest : null,
    categories: categoryBreakdown(txns, from, to),
    incomeSources: [...sources].map(([name, paise]) => ({ name, paise })).sort((a, b) => b.paise - a.paise),
    accounts: [...accounts.values()].sort((a, b) => b.debitPaise + b.creditPaise - (a.debitPaise + a.creditPaise)),
    previous: { incomePaise: prev.incomePaise, expensePaise: prev.expensePaise },
  };
}

/** The newest balance each account's bank SMS has stated. Not a live balance. */
export function latestBalances(txns: Transaction[]): { accountId: string; paise: Paise; at: string }[] {
  const out = new Map<string, { accountId: string; paise: Paise; at: string }>();
  for (const t of txns) {
    const cur = out.get(t.accountId);
    if (cur && Date.parse(cur.at) >= Date.parse(t.occurredAt)) continue;
    const body = t.originals.map((o) => (o.payload as { body?: string } | null)?.body).find(Boolean);
    const paise = body ? balanceFromSms(body) : undefined;
    if (paise !== undefined) out.set(t.accountId, { accountId: t.accountId, paise, at: t.occurredAt });
  }
  return [...out.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** A budget beyond the day/week/month ones: a category's monthly limit, or a limit over chosen dates. */
export interface ExtraBudget { id: string; name: string; limitPaise: Paise; /** null = all spending */ categoryId: string | null; /** both null = every calendar month */ from: string | null; to: string | null }
export function extraBudgetStatus(txns: Transaction[], b: ExtraBudget, today: string) {
  const from = b.from ?? `${today.slice(0, 7)}-01`, to = b.to ?? today;
  const spent = b.categoryId
    ? categoryBreakdown(txns, from, to).find((c) => c.categoryId === b.categoryId)?.paise ?? 0
    : summarizeRange(txns, from, to).expensePaise;
  // Rounding must not call 99.6% "used up", nor hide that 100.4% is over.
  const raw = b.limitPaise > 0 ? (spent / b.limitPaise) * 100 : 0;
  const pct = raw > 100 ? Math.max(101, Math.round(raw)) : raw < 100 ? Math.min(99, Math.round(raw)) : 100;
  return { spent, pct, from, to, active: today >= from && today <= to };
}
/** The highest alert threshold crossed, or null under 50%. */
export const budgetLevel = (pct: number): 50 | 80 | 100 | 101 | null => (pct > 100 ? 101 : pct >= 100 ? 100 : pct >= 80 ? 80 : pct >= 50 ? 50 : null);

export interface Bill { id: string; name: string; amountPaise: Paise; /** day of the month, 1-31 */ dueDom: number; /** yyyy-mm of the last month marked paid */ paidMonth: string | null }
/** This month's due date, or next month's once this month is paid. Short months clamp to their last day. */
export function billDue(b: Bill, today: string): { dueDay: string; overdue: boolean; daysLeft: number } {
  const paid = b.paidMonth === today.slice(0, 7);
  const y = +today.slice(0, 4), m = +today.slice(5, 7) - 1 + (paid ? 1 : 0);
  const dueDay = new Date(Date.UTC(y, m, Math.min(b.dueDom, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
  return { dueDay, overdue: dueDay < today, daysLeft: dayNo(dueDay) - dayNo(today) };
}

export interface Debt { id: string; person: string; amountPaise: Paise; /** true: they owe you */ owedToMe: boolean; note: string; settled: boolean }
export function debtTotals(debts: Debt[]) {
  const open = debts.filter((d) => !d.settled);
  const sum = (mine: boolean) => open.filter((d) => d.owedToMe === mine).reduce((a, d) => a + d.amountPaise, 0);
  return { toReceivePaise: sum(true), toPayPaise: sum(false) };
}

/** Equal shares for you and `people`; the odd paise stay with you. */
export const splitShare = (totalPaise: Paise, people: number): Paise => Math.floor(totalPaise / (people + 1));

export interface Holding { id: string; name: string; amountPaise: Paise; liability: boolean }
export function netWorth(holdings: Holding[], debts: Debt[]) {
  const d = debtTotals(debts);
  const assets = holdings.filter((h) => !h.liability).reduce((a, h) => a + h.amountPaise, 0) + d.toReceivePaise;
  const liabilities = holdings.filter((h) => h.liability).reduce((a, h) => a + h.amountPaise, 0) + d.toPayPaise;
  return { assetsPaise: assets, liabilitiesPaise: liabilities, netPaise: assets - liabilities };
}
