import { CATEGORIES, newestFirst, type Transaction } from '@upi/core';
import * as db from './db';

/** HSN (goods) or SAC (services) code and GST rate for one payment category. */
export interface GstEntry { hsn: string; rate: number }
export type GstMap = Record<string, GstEntry>;

/** Categories that are not a purchase of goods or services, so they never carry GST. */
const NOT_TAXABLE = new Set(['salary', 'income', 'transfer', 'sip', 'emi', 'uncategorized']);
export const isTaxable = (categoryId: string) => !NOT_TAXABLE.has(categoryId);

/**
 * Starting points only. The real code and rate depend on what was bought and are printed on the supplier's invoice,
 * so every value can be edited in the report builder.
 */
export const DEFAULT_GST: GstMap = {
  food: { hsn: '996331', rate: 5 }, groceries: { hsn: '', rate: 0 }, transport: { hsn: '996412', rate: 5 }, shopping: { hsn: '', rate: 18 },
  bills: { hsn: '998411', rate: 18 }, entertainment: { hsn: '999699', rate: 18 }, health: { hsn: '999311', rate: 0 }, travel: { hsn: '996425', rate: 5 },
  rent: { hsn: '997212', rate: 18 },
};

const KEY = 'gstMap';
export async function loadGst(): Promise<GstMap> {
  try { const raw = await db.getMeta(KEY); return { ...DEFAULT_GST, ...(raw ? JSON.parse(raw) : {}) }; } catch { return { ...DEFAULT_GST }; }
}
export const saveGst = (m: GstMap) => db.setMeta(KEY, JSON.stringify(m));

/** 15-character GSTIN: state code, PAN, entity number, 'Z', check character. Checks the shape only, not that the number is live. */
export const GSTIN_RE = /^(0[1-9]|[1-2]\d|3[0-8]|97|99)[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const validGstin = (s: string) => GSTIN_RE.test(s.trim().toUpperCase());

/** Amounts in bank alerts already include GST, so the tax is backed out: tax = gross × rate / (100 + rate). */
export function gstSplit(grossPaise: number, rate: number) {
  const tax = Math.round((grossPaise * rate) / (100 + rate));
  return { taxablePaise: grossPaise - tax, taxPaise: tax };
}

const rs = (p: number) => (p / 100).toFixed(2);
const label = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

export interface GstReport {
  /** Purchases that still lack a supplier GSTIN or invoice number, so are not ready to claim. */
  incomplete: number;
  header: string[]; rows: (string | number)[][];
  /** One line per HSN/SAC + rate, the shape a GST working sheet needs. */
  summary: (string | number)[][]; totals: { taxable: number; tax: number };
}

/** Purchases (debits) with the GST pulled out, line by line and totalled by HSN/SAC and rate. CGST and SGST are half each for in-state supply. */
export function buildGst(txns: Transaction[], map: GstMap): GstReport {
  const lines = txns.filter((t) => t.direction === 'debit' && isTaxable(t.categoryId)).sort((a, b) => newestFirst(b, a));
  const by = new Map<string, { hsn: string; rate: number; taxable: number; tax: number; count: number }>();
  const rows = lines.map((t) => {
    const base = map[t.categoryId] ?? { hsn: '', rate: 0 };
    const e = { hsn: t.gst?.hsn || base.hsn, rate: t.gst?.rate ?? base.rate };
    const missing = !t.gst?.gstin || !t.gst?.invoiceNo ? 'Add supplier GSTIN and invoice no.' : '';
    const { taxablePaise, taxPaise } = gstSplit(t.amountPaise, e.rate);
    const k = `${e.hsn}|${e.rate}`;
    const s = by.get(k) ?? { hsn: e.hsn, rate: e.rate, taxable: 0, tax: 0, count: 0 };
    s.taxable += taxablePaise; s.tax += taxPaise; s.count++; by.set(k, s);
    return [t.dayKey, t.merchant, label(t.categoryId), e.hsn, e.rate, rs(taxablePaise), rs(Math.floor(taxPaise / 2)), rs(taxPaise - Math.floor(taxPaise / 2)), rs(taxPaise), rs(t.amountPaise), t.gst?.gstin ?? '', t.gst?.invoiceNo ?? '', t.gst?.invoiceDate ?? '', missing, t.reference ?? ''];
  });
  const all = [...by.values()].sort((a, b) => b.taxable - a.taxable);
  return {
    incomplete: lines.filter((t) => !t.gst?.gstin || !t.gst?.invoiceNo).length,
    header: ['Date', 'Supplier / merchant', 'Category', 'HSN/SAC', 'GST rate %', 'Taxable value (₹)', 'CGST (₹)', 'SGST/UTGST (₹)', 'GST total (₹)', 'Invoice value (₹)', 'Supplier GSTIN', 'Invoice no.', 'Invoice date', 'Needs', 'Reference'],
    rows,
    summary: all.map((s) => [s.hsn || '(not set)', s.rate, s.count, rs(s.taxable), rs(Math.floor(s.tax / 2)), rs(s.tax - Math.floor(s.tax / 2)), rs(s.tax)]),
    totals: { taxable: all.reduce((a, s) => a + s.taxable, 0), tax: all.reduce((a, s) => a + s.tax, 0) },
  };
}

/** Spreadsheet text for the GST working sheet. */
export function gstRows(g: GstReport, period: string): (string | number)[][] {
  return [
    ['GST working sheet', period],
    [`${g.rows.length} purchases, ${g.incomplete} still missing supplier GSTIN or invoice number.`],
    ['Worked out from payments in PaisaDuniya. GST is backed out of the amount paid at the rate you set for each category. Check every line against the supplier’s tax invoice before filing or claiming input tax credit.'],
    [],
    ['HSN/SAC', 'GST rate %', 'Transactions', 'Taxable value (₹)', 'CGST (₹)', 'SGST/UTGST (₹)', 'GST total (₹)'],
    ...g.summary,
    ['Total', '', '', (g.totals.taxable / 100).toFixed(2), '', '', (g.totals.tax / 100).toFixed(2)],
    [],
    g.header,
    ...g.rows,
  ];
}
