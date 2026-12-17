import { addDays, billDue, dayKeyOf, formatINR, recurringPayments, summarizeRange, type Bill, type Transaction } from '@upi/core';
import { weekStart, type Prefs } from './budgets';

/** A notification to post later, even if the app is closed. `daily` ones get their text on the phone at that moment. */
export interface Reminder { id: number; at: number; title: string; body: string; daily?: boolean }

const at = (dayKey: string, hour: number) => Date.parse(`${dayKey}T${String(hour).padStart(2, '0')}:00:00+05:30`);

export function planReminders(txns: Transaction[], bills: Bill[], prefs: Prefs, now: Date): Reminder[] {
  if (!prefs.alerts) return [];
  const today = dayKeyOf(now);
  const out: Omit<Reminder, 'id'>[] = [];
  if (prefs.dueReminders) {
    const due = [
      ...bills.map((b) => ({ name: b.name, paise: b.amountPaise, day: billDue(b, today).dueDay })),
      ...recurringPayments(txns, now).map((r) => ({ name: r.merchant, paise: r.amountPaise, day: r.nextDay })),
    ];
    for (const d of due) {
      out.push({ at: at(addDays(d.day, -1), 9), title: `Due tomorrow: ${d.name}`, body: `About ${formatINR(d.paise)}.` });
      out.push({ at: at(d.day, 9), title: `Due today: ${d.name}`, body: `About ${formatINR(d.paise)}.` });
    }
  }
  if (prefs.dailySummary) for (let i = 0; i < 7; i++) out.push({ at: at(addDays(today, i), 21), title: 'Today on PaisaDuniya', body: 'Open the app to see what you spent today.', daily: true });
  if (prefs.weeklySummary) {
    const from = weekStart(today);
    const w = summarizeRange(txns, from, today);
    out.push({ at: at(addDays(from, 6), 19), title: 'Your week', body: `Spent ${formatINR(w.expensePaise)}, received ${formatINR(w.incomePaise)} (as of your last visit).` });
  }
  return out.filter((r) => r.at > now.getTime()).sort((a, b) => a.at - b.at).slice(0, 40).map((r, i) => ({ ...r, id: 30000 + i }));
}
