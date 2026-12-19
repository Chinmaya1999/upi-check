// Browser-preview storage. The phone app uses SQLite (db.ts); Metro picks this file instead on web, where the SQLite worker is blocked.
import type { Transaction } from '@upi/core';

const TXNS = 'paisa.txns';
const META = 'paisa.meta.';
const read = (): Transaction[] => { try { return JSON.parse(localStorage.getItem(TXNS) ?? '[]') as Transaction[]; } catch { return []; } };
const write = (all: Transaction[]) => localStorage.setItem(TXNS, JSON.stringify(all));

export async function loadAll(): Promise<Transaction[]> { return read(); }
export async function upsertMany(txns: Transaction[]): Promise<void> {
  const byId = new Map(read().map((t) => [t.id, t]));
  for (const t of txns) byId.set(t.id, t);
  write([...byId.values()]);
}
export async function clearTxns(): Promise<void> { write([]); }
export async function clearAll(): Promise<void> {
  write([]);
  Object.keys(localStorage).filter((k) => k.startsWith(META)).forEach((k) => localStorage.removeItem(k));
}
export async function getMeta(k: string): Promise<string | null> { return localStorage.getItem(META + k); }
export async function setMeta(k: string, v: string): Promise<void> { localStorage.setItem(META + k, v); }
export async function deleteMany(ids: string[]): Promise<void> {
  const gone = new Set(ids);
  write(read().filter((t) => !gone.has(t.id)));
}
