import type { Paise, Transaction } from './types';

export interface MonthRow { month: string; debitPaise: Paise; creditPaise: Paise; count: number }
export interface DayRow { dayKey: string; debitPaise: Paise; creditPaise: Paise; count: number }
export interface HistoryAnalysis {
  txnCount: number;
  debitPaise: Paise;
  creditPaise: Paise;
  /** First and last day with a transaction (yyyy-mm-dd, IST); null when there is nothing. */
  firstDay: string | null;
  lastDay: string | null;
  /** Calendar days between firstDay and lastDay, inclusive. */
  spanDays: number;
  /** Newest month first. */
  months: MonthRow[];
  /** Newest day first. */
  days: DayRow[];
  biggestDebit: Transaction | null;
  biggestCredit: Transaction | null;
  /** Average debit per day that had any spending. */
  avgDebitPerActiveDayPaise: Paise;
}

const counted = (t: Transaction) => t.status === 'confirmed' && t.kind !== 'reversal' && t.kind !== 'self_transfer';
const dayNo = (k: string) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 86_400_000;

/** Everything the "your history" screen shows, in one pass over all transactions. Uses the same "what counts" rule as summarizeDay. */
export function analyzeHistory(txns: Transaction[]): HistoryAnalysis {
  const months = new Map<string, MonthRow>();
  const days = new Map<string, DayRow>();
  let debit = 0, credit = 0, count = 0;
  let bigD: Transaction | null = null, bigC: Transaction | null = null;
  for (const t of txns) {
    if (!counted(t)) continue;
    count++;
    const m = months.get(t.dayKey.slice(0, 7)) ?? { month: t.dayKey.slice(0, 7), debitPaise: 0, creditPaise: 0, count: 0 };
    const d = days.get(t.dayKey) ?? { dayKey: t.dayKey, debitPaise: 0, creditPaise: 0, count: 0 };
    if (t.direction === 'debit') { debit += t.amountPaise; m.debitPaise += t.amountPaise; d.debitPaise += t.amountPaise; if (!bigD || t.amountPaise > bigD.amountPaise) bigD = t; }
    else { credit += t.amountPaise; m.creditPaise += t.amountPaise; d.creditPaise += t.amountPaise; if (!bigC || t.amountPaise > bigC.amountPaise) bigC = t; }
    m.count++; d.count++;
    months.set(m.month, m); days.set(d.dayKey, d);
  }
  const dayList = [...days.values()].sort((a, b) => b.dayKey.localeCompare(a.dayKey));
  const firstDay = dayList.length ? dayList[dayList.length - 1]!.dayKey : null;
  const lastDay = dayList.length ? dayList[0]!.dayKey : null;
  const spendDays = dayList.filter((d) => d.debitPaise > 0).length;
  return {
    txnCount: count, debitPaise: debit, creditPaise: credit, firstDay, lastDay,
    spanDays: firstDay && lastDay ? dayNo(lastDay) - dayNo(firstDay) + 1 : 0,
    months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)),
    days: dayList,
    biggestDebit: bigD, biggestCredit: bigC,
    avgDebitPerActiveDayPaise: spendDays ? Math.round(debit / spendDays) : 0,
  };
}
