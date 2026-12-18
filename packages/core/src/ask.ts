import { CATEGORIES } from './categorize';
import { formatINR } from './format';
import { dayKeyOf, newestFirst } from './normalize';
import { recurringPayments } from './planner';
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
/** Spoken and Hinglish phrasing is rewritten into the English shapes below ("aaj kitna kharcha hua" → "today how much spent"). */
const PHRASES: [RegExp, string][] = [
  [/\bis (?:mahine|month)\b/g, 'this month'], [/\bpichle (?:mahine|month)\b/g, 'last month'], [/\bis (?:hafte|week)\b/g, 'this week'], [/\bpichle (?:hafte|week)\b/g, 'last week'],
  [/\b(?:is|iss) saal\b/g, 'this year'], [/\bpichle saal\b/g, 'last year'], [/\baaj\b/g, 'today'], [/\bkal (?:ka|ke|ko)?\b/g, 'yesterday'],
  [/\bparso\b/g, 'day before yesterday'], [/\b(?:kitna|kitne|kitni)\b/g, 'how much'], [/\b(?:kharcha|kharch|kharche|kharch kiya|kharcha hua|kharcha kiya)\b/g, 'spent'],
  [/\b(?:mila|mile|aaya|aaye|kamai|aamdani)\b/g, 'received'], [/\b(?:bachat|bacha|bachaya)\b/g, 'savings'], [/\bsabse (?:zyada|jyada|jyaada)\b/g, 'most'],
  [/\bsabse (?:kam)\b/g, 'smallest'], [/\b(?:dikhao|batao|bataiye|bolo)\b/g, ''], [/\bmera\b|\bmeri\b|\bmere\b|\bhua\b|\bhai\b|\bho gaya\b/g, ''],
  [/\bwhat(?:'s| is) my\b/g, ''], [/\bplease\b|\bcan you\b|\bcould you\b|\btell me\b|\bshow me\b|\bi want to know\b/g, ''],
];
const plain = (q: string) => PHRASES.reduce((s, [re, to]) => s.replace(re, to), q).replace(/\s+/g, ' ').trim();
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
    const d = q.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:${m}|${short})\\b(?: (20\\d\\d))?`)) ?? q.match(new RegExp(`\\b(?:${m}|${short}) (\\d{1,2})(?:st|nd|rd|th)?\\b(?! 20\\d\\d)`));
    if (d && +d[1]! >= 1 && +d[1]! <= 31) {
      const year = d[2] ? +d[2] : +today.slice(0, 4) - (i > +today.slice(5, 7) - 1 ? 1 : 0);
      const key = `${year}-${String(i + 1).padStart(2, '0')}-${String(+d[1]!).padStart(2, '0')}`;
      add(new RegExp(`\\b(?:${d[0]!.split(' ')[0]})\\b`), () => ({ from: key, to: key, name: `on ${+d[1]!} ${MONTHS[i]![0]!.toUpperCase()}${MONTHS[i]!.slice(1)}` }));
    }
  });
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
  'How am I doing this month?', 'Where did I spend the most this month?', 'How much did I spend on food this month?',
  'How much did I save this month?', 'What was my biggest payment last month?', 'Who did I pay the most?',
  'How much did I receive this week?', 'Compare last month and this month', 'How much can I safely spend tomorrow?',
  'What will I spend by the end of this month?', 'How much budget is left?', 'Show payments above 500',
  'What is my average daily spend?', 'Which regular payments are coming up?', 'Which expenses can I reduce?', 'Aaj kitna kharcha hua?',
];

const DAYS_IN = (day: string) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).getUTCDate();
const dayCount = (r: { from: string; to: string }) => Math.max(1, Math.round((Date.parse(`${r.to}T12:00:00Z`) - Date.parse(`${r.from}T12:00:00Z`)) / 86_400_000) + 1);
const when = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function askMoney(question: string, all: Transaction[], budgetPaise: Paise | null, now: Date): Answer {
  const raw = question.toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim();
  const q = plain(question.toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim());
  const today = dayKeyOf(now);
  const txns = all.filter(counted);
  const found = ranges(q, today);
  const range = found[0] ?? { from: monthStart(today), to: today, name: 'this month' };
  const inRange = (r: Range) => txns.filter((t) => t.dayKey >= r.from && t.dayKey <= r.to).sort(newestFirst);
  const spent = (r: Range) => summarizeRange(txns, r.from, r.to).expensePaise;
  const top = (r: Range) => categoryBreakdown(txns, r.from, r.to);


  // --- Conversation -------------------------------------------------------------------------------
  if (/^(hi|hello|hey|hii+|namaste|namaskar|good (morning|afternoon|evening))\b/.test(q) && q.split(' ').length <= 4)
    return { text: 'Hello! Ask me about your spending, what you received, a shop or category, your budget, or how this month compares. You can type, or tap the mic and speak.', txns: [] };
  if (/\b(thanks?|thank you|shukriya|dhanyavaad)\b/.test(q)) return { text: "You're welcome! Ask me anything else about your money.", txns: [] };
  if (/^(help|what can you do|what can i ask|how do you work)\b/.test(raw))
    return { text: 'I can tell you how much you spent or received on any day, week, month or date, split by category or shop; your biggest payments, who you pay most, savings, daily average, your budget, what is safe to spend, a month-end estimate, regular payments, and compare two months. Try: "How am I doing this month?"', txns: [] };

  // --- Payments above / below an amount ("show payments above 500") -------------------------------
  const lim = q.match(/\b(above|over|greater than|more than|bigger than|at least|below|under|less than|smaller than|at most)\s*(?:rs\.?|₹|inr)?\s*(\d[\d,]*)\b/);
  if (lim && /payment|transaction|expense|spend|spent|purchase/.test(q)) {
    const amount = Number(lim[2]!.replace(/,/g, '')) * 100, over = /above|over|greater|more|bigger|at least/.test(lim[1]!);
    const rows = inRange(range).filter((t) => t.direction === 'debit' && t.kind === 'normal' && (over ? t.amountPaise >= amount : t.amountPaise <= amount));
    return { text: rows.length ? `${rows.length} payment${rows.length === 1 ? '' : 's'} ${over ? 'above' : 'below'} ${formatINR(amount)} ${range.name}, ${formatINR(rows.reduce((a, t) => a + t.amountPaise, 0))} in all.` : `No payments ${over ? 'above' : 'below'} ${formatINR(amount)} ${range.name}.`, txns: rows };
  }

  // --- Overall picture -----------------------------------------------------------------------------
  if (/how am i doing|summary|overview|status|report|snapshot/.test(q)) {
    const s = summarizeRange(txns, range.from, range.to), cats = top(range);
    if (!s.count) return { text: `No transactions found ${range.name}.`, txns: [] };
    return {
      text: `${range.name[0]!.toUpperCase()}${range.name.slice(1)}: you spent ${formatINR(s.expensePaise)} and received ${formatINR(s.incomePaise)}, so ${s.netPaise >= 0 ? `you are ${formatINR(s.netPaise)} ahead` : `you are ${formatINR(-s.netPaise)} short`}.` +
        (cats[0] ? ` Most went to ${label(cats[0].categoryId)} (${formatINR(cats[0].paise)}).` : '') + (budgetPaise ? ` Budget used: ${Math.round((s.expensePaise / budgetPaise) * 100)}%.` : ''),
      txns: inRange(range),
    };
  }

  // --- Savings -------------------------------------------------------------------------------------
  if (/\b(saved|savings|saving|left over|surplus|net|i save)\b/.test(q) && !/save money/.test(q)) {
    const s = summarizeRange(txns, range.from, range.to);
    const rate = s.incomePaise > 0 ? Math.round((s.netPaise / s.incomePaise) * 100) : null;
    return { text: s.netPaise >= 0 ? `You saved ${formatINR(s.netPaise)} ${range.name}: ${formatINR(s.incomePaise)} in, ${formatINR(s.expensePaise)} out${rate !== null ? `, which is ${rate}% of what came in` : ''}.` : `You spent ${formatINR(-s.netPaise)} more than you received ${range.name}: ${formatINR(s.incomePaise)} in, ${formatINR(s.expensePaise)} out.`, txns: [] };
  }

  // --- Budget --------------------------------------------------------------------------------------
  if (/budget|overspend|over spending/.test(q) && !/safe|reduce|set /.test(q)) {
    if (!budgetPaise) return { text: 'You have not set a budget yet. Tap "Set a budget" on Home and I can track what is left.', txns: [] };
    const used = spent({ from: monthStart(today), to: today, name: 'this month' }), left = budgetPaise - used;
    return { text: left >= 0 ? `${formatINR(left)} left of your ${formatINR(budgetPaise)} budget. You have used ${Math.round((used / budgetPaise) * 100)}% with ${DAYS_IN(today) - +today.slice(8)} days to go.` : `You are ${formatINR(-left)} over your ${formatINR(budgetPaise)} budget (${Math.round((used / budgetPaise) * 100)}% used).`, txns: [] };
  }

  // --- Month-end estimate --------------------------------------------------------------------------
  if (/month end|end of (the |this )?month|forecast|projected|projection|will i spend|going to spend|by the end/.test(q)) {
    const elapsed = +today.slice(8), total = DAYS_IN(today), used = spent({ from: monthStart(today), to: today, name: 'this month' });
    if (!used) return { text: 'Nothing spent this month yet, so there is nothing to project.', txns: [] };
    const guess = Math.round((used / elapsed) * total);
    return { text: `At this pace you will spend about ${formatINR(guess)} by the end of the month (${formatINR(used)} in ${elapsed} days)${budgetPaise ? `, which is ${guess > budgetPaise ? `${formatINR(guess - budgetPaise)} over` : `${formatINR(budgetPaise - guess)} under`} your budget` : ''}.`, txns: [] };
  }

  // --- Daily average -------------------------------------------------------------------------------
  if (/average|avg|per day|a day|daily/.test(q) && !/safe/.test(q)) {
    const days = range.to === today && range.from === monthStart(today) ? +today.slice(8) : dayCount(range);
    return { text: `You spend about ${formatINR(Math.round(spent(range) / days))} a day ${range.name} (${formatINR(spent(range))} over ${days} day${days === 1 ? '' : 's'}).`, txns: [] };
  }

  // --- Counting ------------------------------------------------------------------------------------
  if (/how many/.test(q)) {
    const credit = /received|credit|income/.test(q), rows = inRange(range).filter((t) => t.kind === 'normal' && t.direction === (credit ? 'credit' : 'debit'));
    return { text: `${rows.length} ${credit ? 'payment' : 'transaction'}${rows.length === 1 ? '' : 's'} ${credit ? 'received' : 'made'} ${range.name}.`, txns: rows };
  }

  // --- Latest, biggest and smallest single payment -------------------------------------------------
  if (/\b(last|latest|recent|newest)\b.*\b(transactions?|payments?|purchases?|spend|spent)\b/.test(q) && !/last (week|month|year)/.test(q.replace(/(last|latest|recent|newest) (transactions?|payments?|purchases?)/, ''))) {
    const rows = txns.filter((t) => t.kind === 'normal').sort(newestFirst).slice(0, 5);
    return rows.length ? { text: `Your latest: ${rows.map((t) => `${t.direction === 'debit' ? '−' : '+'}${formatINR(t.amountPaise)} ${t.direction === 'debit' ? 'to' : 'from'} ${t.merchant} (${when(t.dayKey)})`).join('; ')}.`, txns: rows } : { text: 'No transactions yet.', txns: [] };
  }
  if (/\b(largest|biggest|highest|maximum|max|costliest|most expensive)\b.*\b(payment|transaction|expense|purchase|spend)\b|\b(smallest|lowest|minimum|min|cheapest)\b.*\b(payment|transaction|expense|purchase)\b/.test(q)) {
    const small = /smallest|lowest|minimum|min|cheapest/.test(q), rows = inRange(range).filter((t) => t.direction === 'debit' && t.kind === 'normal').sort((a, b) => (small ? a.amountPaise - b.amountPaise : b.amountPaise - a.amountPaise));
    return rows[0] ? { text: `The ${small ? 'smallest' : 'largest'} payment ${range.name} was ${formatINR(rows[0].amountPaise)} to ${rows[0].merchant} on ${when(rows[0].dayKey)}.`, txns: rows.slice(0, 5) } : { text: `No payments found ${range.name}.`, txns: [] };
  }

  // --- Who got the most ----------------------------------------------------------------------------
  if (/(who|whom|which (shop|merchant|store|person|place|app)|top merchants?|most often|frequent)/.test(q) && /(most|top|often|frequent|paid)/.test(q) && !/safe|received/.test(q)) {
    const sums = new Map<string, { paise: number; n: number }>();
    for (const t of inRange(range)) if (t.direction === 'debit' && t.kind === 'normal') { const k = t.merchant.trim(); const e = sums.get(k) ?? { paise: 0, n: 0 }; e.paise += t.amountPaise; e.n++; sums.set(k, e); }
    const list = [...sums.entries()].sort((a, b) => b[1].paise - a[1].paise).slice(0, 3);
    return list.length ? { text: `You paid ${list.map(([m, v]) => `${m} ${formatINR(v.paise)} (${v.n}×)`).join(', ')} ${range.name}.`, txns: inRange(range).filter((t) => t.direction === 'debit' && t.merchant.trim() === list[0]![0]) } : { text: `No payments found ${range.name}.`, txns: [] };
  }

  // --- Weekend vs weekdays -------------------------------------------------------------------------
  if (/weekend|weekday/.test(q)) {
    const rows = inRange(range).filter((t) => t.direction === 'debit' && t.kind === 'normal'), wk = rows.filter((t) => [0, 6].includes(new Date(`${t.dayKey}T12:00:00Z`).getUTCDay()));
    const sum = (l: Transaction[]) => l.reduce((a, t) => a + t.amountPaise, 0);
    return { text: `${range.name[0]!.toUpperCase()}${range.name.slice(1)}: ${formatINR(sum(wk))} on weekends and ${formatINR(sum(rows) - sum(wk))} on weekdays.`, txns: /weekend/.test(q) ? wk : rows.filter((t) => !wk.includes(t)) };
  }

  // --- Regular payments ----------------------------------------------------------------------------
  if (/subscription|recurring|regular|repeat|upcoming|due|emi|bills? (coming|due)/.test(q) && !/how much.*(on|spent)/.test(q)) {
    const list = recurringPayments(all.filter(counted), now).slice(0, 4);
    return list.length ? { text: `Regular payments coming up: ${list.map((r) => `${r.merchant} about ${formatINR(r.amountPaise)} on ${when(r.nextDay)}`).join('; ')}.`, txns: [] } : { text: 'I do not see any regular payments yet. I need a payment to repeat a few months in a row.', txns: [] };
  }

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
  const isDate = !!after && (/^\d/.test(after) || MONTHS.some((m) => after.includes(m) || after.includes(m.slice(0, 3))));
  if (after && !cat && !isDate) {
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
