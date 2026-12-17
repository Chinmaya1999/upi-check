import { addDays, monthStart, summarizeDay, summarizeRange } from './summary';
import { dayKeyOf } from './normalize';
import type { Paise, Transaction } from './types';

/**
 * Money planner: recurring payments, month-end forecast, health score and savings goals.
 * Pure and deterministic, computed only from the user's own transactions.
 */

const dayNo = (k: string) => Date.parse(`${k}T00:00:00Z`) / 86_400_000;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2); };
/** Placeholder titles used when the bank alert names nobody: they group unrelated payments. */
const NAMELESS = /^(bank debit|money received|upi payment|unknown)$/i;
const monthEnd = (dayKey: string) => new Date(Date.UTC(+dayKey.slice(0, 4), +dayKey.slice(5, 7), 0)).toISOString().slice(0, 10);

export interface Recurring {
  merchant: string;
  categoryId: string;
  /** Typical (median) amount. */
  amountPaise: Paise;
  count: number;
  lastDay: string;
  nextDay: string;
  /** Latest amount minus the one before it; positive means the price went up. */
  changePaise: Paise;
  /** ids of the payments that make up the pattern */
  txnIds: string[];
}

/** Same date next month. Uses the latest day of month seen (so 31 Jan, 28 Feb keeps meaning "month end"), unless the billing day has clearly moved. */
function nextMonthly(days: string[]): string {
  const last = days[days.length - 1]!;
  const lastDom = Number(last.slice(8));
  const usual = Math.max(...days.slice(-3).map((d) => Number(d.slice(8))));
  const dom = usual - lastDom <= 3 ? usual : lastDom;
  const y = +last.slice(0, 4), m = +last.slice(5, 7); // m is already "next month" as a 0-based index
  const max = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dom, max))).toISOString().slice(0, 10);
}

/**
 * Monthly payments: the same payee, a similar amount (within 15%), at least three times about a month apart,
 * and still going (the next one is not more than 10 days late). Soonest due first.
 */
export function recurringPayments(txns: Transaction[], now: Date, direction: 'debit' | 'credit' = 'debit'): Recurring[] {
  const today = dayKeyOf(now);
  const byMerchant = new Map<string, Transaction[]>();
  for (const t of txns) {
    const key = t.merchant.trim().toLowerCase();
    if (t.direction !== direction || t.status !== 'confirmed' || t.kind !== 'normal' || t.hidden || t.dayKey > today || NAMELESS.test(key)) continue;
    (byMerchant.get(key) ?? byMerchant.set(key, []).get(key)!).push(t);
  }
  const out: Recurring[] = [];
  for (const list of byMerchant.values()) {
    // One payee can bill for different things (e.g. two plans): split by amount first.
    const clusters: Transaction[][] = [];
    for (const t of [...list].sort((a, b) => a.amountPaise - b.amountPaise)) {
      const c = clusters[clusters.length - 1];
      if (c && t.amountPaise <= c[0]!.amountPaise * 1.15) c.push(t); else clusters.push([t]);
    }
    for (const c of clusters) {
      if (c.length < 3) continue;
      c.sort((a, b) => a.dayKey.localeCompare(b.dayKey));
      const gaps = c.slice(1).map((t, i) => dayNo(t.dayKey) - dayNo(c[i]!.dayKey));
      // The latest run of month-sized gaps; frequent purchases (every few days) never qualify.
      let start = gaps.length;
      while (start > 0 && gaps[start - 1]! >= 25 && gaps[start - 1]! <= 35) start--;
      const run = c.slice(start);
      if (run.length < 3) continue;
      // A shop visited all the time can have one price that happens to repeat monthly; that is not a bill.
      if (list.filter((t) => t.dayKey >= run[0]!.dayKey).length > run.length * 2) continue;
      const last = run[run.length - 1]!;
      const nextDay = nextMonthly(run.map((t) => t.dayKey));
      if (addDays(nextDay, 10) < today) continue;
      out.push({ merchant: last.merchant, categoryId: last.categoryId, amountPaise: median(run.map((t) => t.amountPaise)), count: run.length, lastDay: last.dayKey, nextDay, changePaise: last.amountPaise - run[run.length - 2]!.amountPaise, txnIds: run.map((t) => t.id) });
    }
  }
  return out.sort((a, b) => a.nextDay.localeCompare(b.nextDay));
}

export interface Forecast {
  spentPaise: Paise;
  /** Recurring payments still expected before the month ends. */
  upcomingPaise: Paise;
  projectedPaise: Paise;
}

/**
 * Where this month is heading: spent so far, plus recurring payments still due, plus everyday spending at this
 * month's daily rate (recurring payments are left out of the rate so rent on the 1st is not repeated daily).
 * null in the first 4 days, when there is too little to go on.
 */
export function forecastMonth(txns: Transaction[], now: Date): Forecast | null {
  const today = dayKeyOf(now);
  const dom = Number(today.slice(8));
  if (dom < 5) return null;
  const from = monthStart(today), end = monthEnd(today);
  const spent = summarizeRange(txns, from, today).expensePaise;
  if (!spent) return null;
  const rec = recurringPayments(txns, now);
  const recIds = new Set(rec.flatMap((r) => r.txnIds));
  const everyday = summarizeRange(txns.filter((t) => !recIds.has(t.id)), from, today).expensePaise;
  const upcoming = rec.filter((r) => r.nextDay <= end && r.lastDay < from).reduce((a, r) => a + r.amountPaise, 0);
  const rest = Math.round((everyday / dom) * (Number(end.slice(8)) - dom));
  return { spentPaise: spent, upcomingPaise: upcoming, projectedPaise: spent + upcoming + rest };
}

export interface HealthPart { id: 'savings' | 'budget' | 'stability'; label: string; /** 0-100, or null when there is not enough data. */ score: number | null; detail: string }
export interface Health { /** 0-100, or null when fewer than two parts can be measured. */ score: number | null; parts: HealthPart[] }

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const prevMonth = (dayKey: string) => { const to = addDays(monthStart(dayKey), -1); return { from: monthStart(to), to }; };

/** A spending-habits indicator from the last three full months and the current budget. Not a credit score. */
export function healthScore(txns: Transaction[], now: Date, monthlyBudgetPaise: Paise | null): Health {
  const today = dayKeyOf(now);
  const first = txns.reduce((a, t) => (!t.hidden && t.dayKey < a ? t.dayKey : a), today);
  const months: { incomePaise: number; expensePaise: number }[] = [];
  let m = prevMonth(today);
  // Only months the history covers from their first day; a half-recorded month would look unusually cheap.
  for (let i = 0; i < 3 && first <= m.from; i++, m = prevMonth(m.from)) {
    const s = summarizeRange(txns, m.from, m.to);
    if (s.count) months.push(s);
  }

  const income = months.reduce((a, x) => a + x.incomePaise, 0);
  const expense = months.reduce((a, x) => a + x.expensePaise, 0);
  const rate = income > 0 ? (income - expense) / income : null;
  const savings: HealthPart = {
    id: 'savings', label: 'Saving', score: rate === null ? null : clamp((rate / 0.2) * 100),
    detail: rate === null ? 'Needs a full month with income recorded.' : rate < 0 ? 'You spent more than you received.' : `You kept ${Math.round(rate * 100)}% of what you received. 20% or more scores full marks.`,
  };

  const spent = summarizeRange(txns, monthStart(today), today).expensePaise;
  const elapsed = Number(today.slice(8)) / Number(monthEnd(today).slice(8));
  // Full marks while on or under an even pace; zero at 150% of that pace.
  const pace = monthlyBudgetPaise ? spent / (monthlyBudgetPaise * elapsed) : null;
  const budget: HealthPart = {
    id: 'budget', label: 'Budget pace', score: pace === null ? null : clamp((1.5 - pace) * 200),
    detail: pace === null ? 'Set a monthly budget to measure this.' : pace <= 1 ? 'You are on or under an even pace for this month.' : `You are spending ${Math.round((pace - 1) * 100)}% faster than your budget allows.`,
  };

  const xs = months.map((x) => x.expensePaise);
  const mean = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  const swing = xs.length >= 2 && mean > 0 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length) / mean : null;
  const stability: HealthPart = {
    id: 'stability', label: 'Steady spending', score: swing === null ? null : clamp((1 - swing / 0.5) * 100),
    detail: swing === null ? 'Needs two full months of history.' : `Your monthly spending varies by about ${Math.round(swing * 100)}%.`,
  };

  const parts = [savings, budget, stability];
  const known = parts.filter((p) => p.score !== null);
  return { score: known.length >= 2 ? clamp(known.reduce((a, p) => a + p.score!, 0) / known.length) : null, parts };
}

export interface Goal { id: string; name: string; targetPaise: Paise; savedPaise: Paise; /** yyyy-mm-dd, or null for no deadline */ byDay: string | null }

export function goalProgress(g: Goal, now: Date): { pct: number; leftPaise: Paise; perMonthPaise: Paise | null; overdue: boolean } {
  const today = dayKeyOf(now);
  const leftPaise = Math.max(0, g.targetPaise - g.savedPaise);
  const overdue = !!g.byDay && g.byDay < today && leftPaise > 0;
  // Calendar months remaining, counting the current one.
  const months = g.byDay ? Math.max(1, (+g.byDay.slice(0, 4) - +today.slice(0, 4)) * 12 + (+g.byDay.slice(5, 7) - +today.slice(5, 7))) : null;
  return { pct: g.targetPaise > 0 ? Math.min(100, Math.floor((g.savedPaise / g.targetPaise) * 100)) : 0, leftPaise, perMonthPaise: months && !overdue && leftPaise ? Math.ceil(leftPaise / months) : null, overdue };
}

/** The date `n` months from `now`, clamped to the end of that month. */
export function monthsAhead(now: Date, n: number): string {
  const t = dayKeyOf(now);
  const y = +t.slice(0, 4), m = +t.slice(5, 7) - 1 + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(+t.slice(8), last))).toISOString().slice(0, 10);
}

/** Every day of a month (yyyy-mm) with its totals, for the calendar. */
export function monthDays(txns: Transaction[], month: string) {
  const last = +monthEnd(`${month}-01`).slice(8);
  const inMonth = txns.filter((t) => t.dayKey.startsWith(month));
  return Array.from({ length: last }, (_, i) => summarizeDay(inMonth, `${month}-${String(i + 1).padStart(2, '0')}`));
}
