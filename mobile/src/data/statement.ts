import type { RawTransaction } from '@upi/core';

/** Splits one CSV/TSV line, honouring "quoted, fields". */
function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const p2 = (n: number | string) => String(n).padStart(2, '0');

/** Understands 25/12/2026, 25-12-26, 2026-12-25, "25 Dec 2026", "Dec 25, 2026", each with an optional time. Returns an ISO-ish string the engine accepts. */
export function normalizeDate(s: string): string | null {
  const t = s.trim().replace(/\s+/g, ' ');
  const time = t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?/i);
  let hh = 0, mm = 0, ss = 0;
  if (time) {
    hh = Number(time[1]); mm = Number(time[2]); ss = Number(time[3] ?? 0);
    if (time[4]) { const pm = /p/i.test(time[4]); if (pm && hh < 12) hh += 12; if (!pm && hh === 12) hh = 0; }
  }
  const hasTime = !!time;
  const out = (y: number, m: number, d: number) => (m < 1 || m > 12 || d < 1 || d > 31 ? null : `${y}-${p2(m)}-${p2(d)}${hasTime ? `T${p2(hh)}:${p2(mm)}:${p2(ss)}` : 'T12:00:00'}`);
  let m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return out(+m[1]!, +m[2]!, +m[3]!);
  m = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/);
  if (m) return out(m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!, +m[2]!, +m[1]!);
  m = t.match(/^(\d{1,2})[-/ ,]*([A-Za-z]{3})[a-z]*[-/ ,]*(\d{2,4})/);
  if (m) { const mo = MONTHS.indexOf(m[2]!.toLowerCase()) + 1; return mo ? out(m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!, mo, +m[1]!) : null; }
  m = t.match(/^([A-Za-z]{3})[a-z]*[-/ ,.]*(\d{1,2})[,]?[-/ ]*(\d{4})/);
  if (m) { const mo = MONTHS.indexOf(m[1]!.toLowerCase()) + 1; return mo ? out(+m[3]!, mo, +m[2]!) : null; }
  return null;
}

const num = (s?: string): number | null => {
  if (!s) return null;
  const c = s.replace(/[₹,\s]|rs\.?|inr/gi, '').replace(/^\((.*)\)$/, '-$1');
  if (!/^-?\d+(\.\d+)?$/.test(c)) return null;
  return Number(c);
};

const COL: Record<string, RegExp> = {
  date: /^(txn |transaction |value |posting |booking )?(date|time|datetime)|^date$/i,
  narration: /narration|description|particulars|details|remarks|merchant|payee|transaction (details|remarks)|beneficiary|name/i,
  debit: /^(debit|withdrawal|withdrawals|dr|paid|money out|debit amount|withdrawal amt)\b|debit|withdraw/i,
  credit: /^(credit|deposit|deposits|cr|received|money in|credit amount|deposit amt)\b|credit|deposit/i,
  amount: /^amount|^amt|transaction amount|amount \(/i,
  type: /^(type|dr\/cr|cr\/dr|txn type|transaction type|debit\/credit|direction)$/i,
  ref: /ref|utr|rrn|txn id|transaction id|cheque|chq/i,
  status: /^status$/i,
};

export interface ParsedStatement { rows: RawTransaction[]; skipped: number; total: number }

/**
 * Reads a bank/payment-app statement exported as CSV (or tab/semicolon separated text) into raw transactions.
 * Finds the header row by itself, so intro lines above the table are fine. Amounts may be separate Debit/Credit columns,
 * or one Amount column with a Dr/Cr type or a minus sign. Failed/cancelled rows are skipped.
 */
export function parseStatement(text: string, accountId: string): ParsedStatement {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = ['\t', ';', ','].map((s) => [s, lines.slice(0, 20).reduce((n, l) => n + l.split(s).length - 1, 0)] as const).sort((a, b) => b[1] - a[1])[0]![0];
  let h = -1; let idx: Record<string, number> = {};
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    const cells = splitLine(lines[i]!, sep);
    const found: Record<string, number> = {};
    cells.forEach((c, k) => {
      for (const key of ['date', 'type', 'debit', 'credit', 'amount', 'status', 'ref', 'narration']) {
        if (found[key] === undefined && COL[key]!.test(c.trim())) { found[key] = k; break; }
      }
    });
    if (found.date !== undefined && (found.amount !== undefined || found.debit !== undefined || found.credit !== undefined)) { h = i; idx = found; break; }
  }
  if (h < 0) throw new Error('Could not find the Date and Amount columns. Export the statement as CSV and try again.');
  const rows: RawTransaction[] = [];
  let skipped = 0, total = 0;
  for (const line of lines.slice(h + 1)) {
    const c = splitLine(line, sep);
    const date = normalizeDate(c[idx.date!] ?? '');
    if (!date) { continue; } // footers, totals, blank dividers
    total++;
    const status = (idx.status !== undefined ? c[idx.status] : '') ?? '';
    if (/fail|cancel|declin|reject|reverse|pending/i.test(status)) { skipped++; continue; }
    let amount: number | null = null; let dir: 'debit' | 'credit' | null = null;
    const d = idx.debit !== undefined ? num(c[idx.debit]) : null;
    const cr = idx.credit !== undefined ? num(c[idx.credit]) : null;
    if (d && d > 0) { amount = d; dir = 'debit'; }
    else if (cr && cr > 0) { amount = cr; dir = 'credit'; }
    else if (idx.amount !== undefined) {
      const a = num(c[idx.amount]);
      if (a) {
        const ty = idx.type !== undefined ? c[idx.type] ?? '' : '';
        const raw = c[idx.amount] ?? '';
        if (/^(dr|debit|d|paid|withdraw)/i.test(ty) || /\bdr\b/i.test(raw)) dir = 'debit';
        else if (/^(cr|credit|c|received|deposit)/i.test(ty) || /\bcr\b/i.test(raw)) dir = 'credit';
        else dir = a < 0 ? 'debit' : 'credit';
        amount = Math.abs(a);
      }
    }
    if (!amount || !dir) { skipped++; continue; }
    const narration = ((idx.narration !== undefined ? c[idx.narration] : '') || 'Statement entry').slice(0, 200);
    const reference = idx.ref !== undefined ? (c[idx.ref] ?? '').replace(/\s/g, '') : '';
    rows.push({ source: 'csv', accountId, date, amount, direction: dir, narration, reference: reference.length >= 6 ? reference : undefined, original: { line } });
  }
  return { rows, skipped, total };
}
