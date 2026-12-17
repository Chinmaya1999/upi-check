import { CATEGORIES } from './categorize';
import { formatINR } from './format';
import { dayKeyOf, newestFirst } from './normalize';
import { addDays, categoryBreakdown, monthStart, safeToSpendToday, summarizeRange } from './summary';
import type { Paise, Transaction } from './types';

/**
 * Answers money questions from the user's own transactions, on the device. It matches a fixed set of question
 * shapes and does all the arithmetic itself; nothing is sent anywhere and nothing is guessed.
 */
export interface Answer { text: string; /** the payments behind the figure, newest first */ txns: Transaction[] }

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const counted = (t: Transaction) => !t.hidden && t.status === 'confirmed' && t.kind !== 'reversal' && t.kind !== 'self_transfer';
const CATEGORY_WORDS: Record<string, RegExp> = {
  food: /\b(food|dining|eating)\b/, groceries: /\bgrocer/, transport: /\b(transport|fuel|petrol|cab)\b/, shopping: /\bshopping\b/, bills: /\b(bills?|utilit|recharge)/,
  entertainment: /\bentertainment\b/, health: /\b(health|medical|medicine)\b/, travel: /\btravel\b/, rent: /\brent\b/, emi: /\b(emis?|loans?)\b/, sip: /\b(sips?|invest)/,
};
const label = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? 'Other';

interface Range { from: string; to: string; name: string }
const monthRange = (year: number, m: number, today: string): Range => {
  const from = `${year}-${String(m + 1).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(year, m + 1, 0)).toISOString().slice(0, 10);
  return { from, to: end > today ? today : end, name: `in ${MONTHS[m]![0]!.toUpperCase()}${MONTHS[m]!.slice(1)} ${year}` };
};
function ranges(q: string, today: string): Range[] {
  const found: (Range & { at: number })[] = [];
  const add = (re: RegExp, r: () => Range) => { const at = q.search(re); if (at >= 0) found.push({ ...r(), at }); };
  const weekFrom = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const lastMonthEnd = addDays(monthStart(today), -1);
  add(/\btoday\b/, () => ({ from: today, to: today, name: 'today' }));
  const back = /\bday before yesterday\b/.test(q) ? 2 : 1;
  add(/\b(?:day before )?yesterday\b/, () => ({ from: addDays(today, -back), to: addDays(today, -back), name: back === 2 ? 'the day before yesterday' : 'yesterday' }));
  add(/\bthis week\b/, () => ({ from: weekFrom, to: today, name: 'this week' }));
  add(/\blast week\b/, () => ({ from: addDays(weekFrom, -7), to: addDays(weekFrom, -1), name: 'last week' }));
  add(/\bthis month\b/, () => ({ from: monthStart(today), to: today, name: 'this month' }));
  add(/\blast month\b/, () => ({ from: monthStart(lastMonthEnd), to: lastMonthEnd, name: 'last month' }));
  add(/\bthis year\b/, () => ({ from: `${today.slice(0, 4)}-01-01`, to: today, name: 'this year' }));
  const lastYear = +today.slice(0, 4) - 1;
  add(/\blast year\b/, () => ({ from: `${lastYear}-01-01`, to: `${lastYear}-12-31`, name: 'last year' }));
  const nDays = Math.min(3660, Number(q.match(/\b(?:last|past) (\d+) days?\b/)?.[1] ?? 0));
  if (nDays > 0) add(/\b(?:last|past) \d+ days?\b/, () => ({ from: addDays(today, 1 - nDays), to: today, name: `in the last ${nDays} days` }));
  MONTHS.forEach((m, i) => {
    const short = m.slice(0, 3);
    // "may" alone is usually a verb: require "in may" / "and may".
    const re = m === 'may' ? /\b(?:in|and|vs|with|compare) may\b/ : new RegExp(`\\b(${m}|${short})\\b`);
    const named = q.match(new RegExp(`\\b(?:${m}|${short}) (20\\d\\d)\\b`))?.[1];
    const year = named ? +named : +today.slice(0, 4) - (i > +today.slice(5, 7) - 1 ? 1 : 0);
    add(re, () => monthRange(year, i, today));
  });
  return found.sort((a, b) => a.at - b.at);
}

export const SAMPLE_QUESTIONS = [
  'Where did I spend the most this month?', 'How much did I spend on food this month?', 'How much did I receive this week?',
  'Compare last month and this month', 'How much can I safely spend tomorrow?', 'Which expenses can I reduce?',
];

export function askMoney(question: string, all: Transaction[], budgetPaise: Paise | null, now: Date): Answer {
  const q = question.toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim();
  const today = dayKeyOf(now);
  const txns = all.filter(counted);
  const found = ranges(q, today);
  const range = found[0] ?? { from: monthStart(today), to: today, name: 'this month' };
  const inRange = (r: Range) => txns.filter((t) => t.dayKey >= r.from && t.dayKey <= r.to).sort(newestFirst);
  const spent = (r: Range) => summarizeRange(txns, r.from, r.to).expensePaise;
  const top = (r: Range) => categoryBreakdown(txns, r.from, r.to);

  if (/safe|can i spend/.test(q)) {
    if (!budgetPaise) return { text: 'Set a monthly budget first; without one there is no safe amount to work out.', txns: [] };
    const month = { from: monthStart(today), to: today, name: 'this month' };
    const daysLeft = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).getUTCDate() - +today.slice(8) + 1;
    const remaining = budgetPaise - spent(month);
    if (remaining === 0) return { text: "This month's budget is fully used, so there is nothing safe to spend.", txns: [] };
    if (remaining < 0) return { text: `You are ${formatINR(-remaining)} over this month's budget, so there is nothing safe to spend.`, txns: [] };
    if (/tomorrow/.test(q)) return daysLeft > 1
      ? { text: `About ${formatINR(Math.floor(remaining / (daysLeft - 1)))} tomorrow, if you spend nothing more today. That spreads ${formatINR(remaining)} over ${daysLeft - 1} days.`, txns: [] }
      : { text: 'Tomorrow starts a new month and a fresh budget.', txns: [] };
    if (/week|month/.test(q)) return { text: `${formatINR(remaining)} is left for the ${daysLeft} days remaining this month.`, txns: [] };
    const left = safeToSpendToday({ remainingPaise: remaining, daysLeft }, spent({ from: today, to: today, name: 'today' })).leftPaise;
    return { text: left >= 0 ? `${formatINR(left)} more today.` : `Today's share is already used up, by ${formatINR(-left)}.`, txns: [] };
  }

  if (/compare|increase|went up|more than/.test(q)) {
    const lastEnd = addDays(monthStart(today), -1);
    const [a, b] = found.length >= 2 ? [found[0]!, found[1]!] : [{ from: monthStart(lastEnd), to: lastEnd, name: 'last month' }, { from: monthStart(today), to: today, name: 'this month' }];
    const [x, y] = a.from <= b.from ? [a, b] : [b, a];
    const before = new Map(top(x).map((c) => [c.categoryId, c.paise]));
    const rose = top(y).map((c) => ({ id: c.categoryId, delta: c.paise - (before.get(c.categoryId) ?? 0) })).filter((c) => c.delta > 0).sort((m, n) => n.delta - m.delta).slice(0, 3);
    const d = spent(y) - spent(x);
    return {
      text: `${formatINR(spent(x))} ${x.name} and ${formatINR(spent(y))} ${y.name}: ${formatINR(Math.abs(d))} ${d >= 0 ? 'more' : 'less'}.` +
        (rose.length ? ` Biggest rises: ${rose.map((c) => `${label(c.id)} (+${formatINR(c.delta)})`).join(', ')}.` : ''),
      txns: inRange(y).filter((t) => t.direction === 'debit' && rose.some((c) => c.id === t.categoryId)),
    };
  }

  if (/reduce|cut down|save money|unnecessary/.test(q)) {
    const optional = top(range).filter((c) => ['food', 'shopping', 'entertainment', 'travel', 'transport'].includes(c.categoryId)).slice(0, 3);
    if (!optional.length) return { text: `No food, shopping, travel or entertainment spending found ${range.name}.`, txns: [] };
    return {
      text: `Your largest flexible categories ${range.name}: ${optional.map((c) => `${label(c.categoryId)} ${formatINR(c.paise)}`).join(', ')}. Cutting each by a quarter would save about ${formatINR(Math.round(optional.reduce((s, c) => s + c.paise, 0) / 4))}.`,
      txns: inRange(range).filter((t) => t.direction === 'debit' && optional.some((c) => c.categoryId === t.categoryId)),
    };
  }

  if (/receive|received|income|earn|credited|salary/.test(q)) {
    const rows = inRange(range).filter((t) => t.direction === 'credit' && t.kind === 'normal' && (!/salary/.test(q) || t.categoryId === 'salary'));
    return { text: `You received ${formatINR(rows.reduce((a, t) => a + t.amountPaise, 0))}${/salary/.test(q) ? ' as salary' : ''} ${range.name}, in ${rows.length} payment${rows.length === 1 ? '' : 's'}.`, txns: rows };
  }

  if (/most|biggest|highest|where/.test(q)) {
    const cats = top(range);
    if (!cats.length) return { text: `No spending found ${range.name}.`, txns: [] };
    const rows = inRange(range).filter((t) => t.direction === 'debit');
    const biggest = [...rows].sort((a, b) => b.amountPaise - a.amountPaise)[0]!;
    return { text: `Most went to ${label(cats[0]!.categoryId)}: ${formatINR(cats[0]!.paise)} ${range.name}. The largest single payment was ${formatINR(biggest.amountPaise)} to ${biggest.merchant}.`, txns: rows.filter((t) => t.categoryId === cats[0]!.categoryId) };
  }

  const debits = inRange(range).filter((t) => t.direction === 'debit' && t.kind === 'normal');
  const cat = Object.entries(CATEGORY_WORDS).find(([, re]) => re.test(q))?.[0];
  // A payee the user has actually paid, named in the question ("on swiggy").
  const after = q.match(/\b(?:on|at|to)\s+(.+?)(?:\s+(?:today|yesterday|this|last|past|in)\b|$)/)?.[1]?.trim();
  if (after && !cat) {
    const rows = debits.filter((t) => t.merchant.toLowerCase().includes(after));
    const refunded = inRange(range).filter((t) => t.kind === 'refund' && t.merchant.toLowerCase().includes(after));
    const net = Math.max(0, rows.reduce((a, t) => a + t.amountPaise, 0) - refunded.reduce((a, t) => a + t.amountPaise, 0));
    return rows.length || txns.some((t) => t.merchant.toLowerCase().includes(after))
      ? { text: `You spent ${formatINR(net)} on ${after} ${range.name}, in ${rows.length} payment${rows.length === 1 ? '' : 's'}.`, txns: rows }
      : { text: `I found no payments to "${after}".`, txns: [] };
  }
  if (cat) {
    const paise = top(range).find((c) => c.categoryId === cat)?.paise ?? 0;
    return { text: `You spent ${formatINR(paise)} on ${label(cat)} ${range.name}.`, txns: debits.filter((t) => t.categoryId === cat) };
  }
  if (/spend|spent|expense/.test(q)) return { text: `You spent ${formatINR(spent(range))} ${range.name}.`, txns: debits };
  return { text: "I can't answer that one. Ask about spending, money received, a payee or category, comparing months, or what is safe to spend.", txns: [] };
}
