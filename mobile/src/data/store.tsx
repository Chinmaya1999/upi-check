import { AppState } from 'react-native';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BUNDLE_NOTE, categorize, attributeApps, extractMerchant, buildDashboard, buildInsights, ingestBatch, isGenuineTxnText, type Dashboard, type RawTransaction, type Transaction } from '@upi/core';
import * as db from './db';
import { ensureNotifyPermission, ensureReceiveSms, hasSmsPermission, lockScreenCardEnabled, postNotification, pushWidget, readInbox } from './inbox';
import { dedupeNear } from './dedupe';
import { DEFAULT_PREFS, PERIOD_LABEL, dueAlerts, spentIn, statuses, tightest, type Limits, type Notif, type Period, type Prefs } from './budgets';
import * as api from './api';

/** SMS transactions whose category differs under the current rules (only the changed ones). Manual and refund rows are left alone. */
const recategorized = (list: Transaction[]): Transaction[] => list
  .filter((t) => t.sources.includes('sms') && !t.sources.includes('manual') && t.kind !== 'refund' && t.kind !== 'reversal')
  .map((t) => ({ t, c: categorize(t.merchant, t.narration, t.direction) }))
  .filter(({ t, c }) => c.categoryId !== t.categoryId || c.needsReview !== t.needsReview)
  .map(({ t, c }) => ({ ...t, categoryId: c.categoryId, needsReview: c.needsReview }));

export interface SyncResult { added: number; scannedSms: number; message: string }

interface StoreCtx {
  ready: boolean;
  txns: Transaction[];
  dashboard: Dashboard;
  budgetPaise: number | null;
  limits: Limits;
  setLimit: (p: Period, paise: number | null) => Promise<void>;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => Promise<void>;
  notifs: Notif[];
  clearNotifs: () => Promise<void>;
  testAlert: () => Promise<boolean>;
  isDemo: boolean;
  error: string | null;
  now: Date;
  refresh: () => Promise<void>;
  addManual: (raw: Omit<RawTransaction, 'source'>) => Promise<{ ok: boolean; message: string }>;
  setBudget: (paise: number) => Promise<void>;
  removeTxn: (id: string) => Promise<void>;
  reset: () => Promise<void>;
  /** Pull new bank SMS + payment-app notifications from this device. */
  /** `auto` = background poll: skips all work (and UI churn) when nothing new has arrived. */
  syncDevice: (auto?: boolean, full?: boolean) => Promise<SyncResult>;
  lastSync: number | null;
  /** Server backup state. */
  /** `offline`: the last backup failed because the server couldn't be reached (no internet). Local data keeps working. */
  server: { state: 'idle' | 'syncing' | 'ok' | 'error'; message: string | null; at: number | null; offline?: boolean };
  pushToServer: () => Promise<boolean>;
  pullFromServer: () => Promise<number>;
}
const Ctx = createContext<StoreCtx>(null as never);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [txns, setTxns] = useState<Transaction[]>([]);
  const [budgetPaise, setBudgetPaise] = useState<number | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [limits, setLimits] = useState<Limits>({ day: null, week: null, month: null });
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [server, setServer] = useState<StoreCtx['server']>({ state: 'idle', message: null, at: null });

  const refresh = useCallback(async () => {
    try {
      const [all, b, demo] = await Promise.all([db.loadAll(), db.getMeta('budget'), db.getMeta('demo')]);
      setTxns(all);
      setBudgetPaise(b ? Number(b) : null);
      setIsDemo(demo === '1');
      const [ld, lw, pj, nj] = await Promise.all([db.getMeta('limit_day'), db.getMeta('limit_week'), db.getMeta('prefs'), db.getMeta('notifs')]);
      setLimits({ day: Number(ld) || null, week: Number(lw) || null, month: Number(b) || null });
      setPrefsState({ ...DEFAULT_PREFS, ...(pj ? JSON.parse(pj) : {}) });
      setNotifs(nj ? JSON.parse(nj) : []);
      const ls = await db.getMeta('lastSync');
      setLastSync(ls ? Number(ls) : null);
      setNow(new Date());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const addManual = useCallback<StoreCtx['addManual']>(async (raw) => {
    const at = new Date();
    const existing = await db.loadAll();
    const { results, store } = ingestBatch([{ ...raw, source: 'manual' }], { existing, consents: [], now: at });
    const r = results[0]!;
    if (r.outcome === 'rejected') return { ok: false, message: r.reason };
    await db.upsertMany(store);
    await refresh();
    pushToServer();
    return { ok: true, message: r.outcome === 'merged' ? 'Matched an existing transaction — not counted twice.' : 'Transaction saved.' };
  }, [refresh]);

  const removeTxn = useCallback(async (id: string) => { await db.deleteMany([id]); await refresh(); pushToServer([id]); }, [refresh]);
  const setBudget = useCallback(async (paise: number) => { await db.setMeta('budget', String(paise)); await refresh(); }, [refresh]);
  const setLimit = useCallback(async (p: Period, paise: number | null) => {
    if (p === 'month') { if (paise) await db.setMeta('budget', String(paise)); else await db.setMeta('budget', '0'); }
    else await db.setMeta(`limit_${p}`, String(paise ?? 0));
    if (paise) await ensureNotifyPermission(); // ask once, at the moment it matters
    await refresh();
  }, [refresh]);
  const setPrefs = useCallback(async (patch: Partial<Prefs>) => {
    await db.setMeta('prefs', JSON.stringify({ ...prefs, ...patch }));
    if (patch.alerts) await ensureNotifyPermission();
    await refresh();
  }, [prefs, refresh]);
  const clearNotifs = useCallback(async () => { await db.setMeta('notifs', '[]'); await refresh(); }, [refresh]);
  const testAlert = useCallback(async () => {
    const ok = await ensureNotifyPermission();
    if (ok) postNotification('PaisaDuniya alerts are on 🔔', 'You will hear this sound when a budget is crossed.', 9000, prefs.sound);
    return ok;
  }, [prefs.sound]);
  const reset = useCallback(async () => { await db.clearAll(); await refresh(); }, [refresh]);

  const pushing = useRef(false);
  /** Best-effort backup of everything to the API. Failed deletions are remembered and retried. */
  const pushToServer = useCallback(async (newDeletes: string[] = []) => {
    if (pushing.current) return false;
    if (!(await api.getToken())) return false;
    pushing.current = true;
    setServer((s) => ({ ...s, state: 'syncing' }));
    try {
      const pending: string[] = JSON.parse((await db.getMeta('pendingDeletes')) ?? '[]');
      const deletes = [...new Set([...pending, ...newDeletes])];
      await api.pushTransactions(await db.loadAll(), deletes);
      await db.setMeta('pendingDeletes', '[]');
      setServer({ state: 'ok', message: null, at: Date.now(), offline: false });
      return true;
    } catch (e) {
      const pend: string[] = JSON.parse((await db.getMeta('pendingDeletes')) ?? '[]');
      await db.setMeta('pendingDeletes', JSON.stringify([...new Set([...pend, ...newDeletes])]));
      setServer({ state: 'error', message: (e as Error).message, at: Date.now(), offline: (e as api.ApiError).status === 0 });
      return false;
    } finally { pushing.current = false; }
  }, []);

  /** Restore/merge the account's transactions from the server (used after sign-in). */
  const pullFromServer = useCallback(async () => {
    const r = await api.pullTransactions();
    const real = r.transactions.filter((t) => !t.accountId.startsWith('demo-'));
    // Backups made by older builds carry the old categories, and they arrive after the one-time migration has run.
    const fixed = new Map(recategorized(real).map((t) => [t.id, t]));
    if (real.length) await db.upsertMany(real.map((t) => fixed.get(t.id) ?? t));
    await refresh();
    return real.length;
  }, [refresh]);

  const syncing = useRef(false);
  /** Every sync also re-reads the last few days before the saved position, so an SMS that was written late, out of order
   *  or with a skewed timestamp is never skipped for good. Messages already processed are remembered by id (`seenSms`),
   *  so re-reading adds only what was missed and never brings back something the user deleted. */
  const OVERLAP_MS = 3 * 86_400_000;
  const SEEN_MAX = 8000;
  const syncDevice = useCallback<StoreCtx['syncDevice']>(async (auto = false, full = false) => {
    if (syncing.current) return { added: 0, scannedSms: 0, message: 'Sync already running' };
    syncing.current = true;
    try {
      const at = new Date();
      // A skewed phone clock (common while offline) can stamp an SMS in the future; never let that push the cursor past real messages.
      const cursor = Math.min(Number((await db.getMeta('smsCursor')) ?? 0), Date.now());
      const seenRaw = await db.getMeta('seenSms');
      const seenList: string[] = seenRaw ? JSON.parse(seenRaw) : [];
      const seen = new Set(seenList);
      // First run of this version: trust what is already stored (no overlap), then start remembering ids.
      // Every sync also re-scans all of today (and yesterday's tail), so a message that arrived while the app/internet was off is always picked up.
      const todayStart = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - 3_600_000;
      const base = full ? 0 : seenRaw === null ? cursor : Math.max(0, cursor - OVERLAP_MS);
      const since = full ? 0 : Math.min(base, todayStart);
      const batch = await readInbox(since);
      const newSms = batch.sms.filter((r) => !r.sourceRecordId || !seen.has(r.sourceRecordId));
      const remember = async () => {
        for (const r of newSms) if (r.sourceRecordId) seen.add(r.sourceRecordId);
        await db.setMeta('seenSms', JSON.stringify([...seen].slice(-SEEN_MAX)));
      };
      if (auto && !newSms.length && !batch.notifications.length) {
        if (batch.newestSmsAt > cursor) await db.setMeta('smsCursor', String(Math.min(batch.newestSmsAt, Date.now())));
        if (seenRaw === null) await remember();
        return { added: 0, scannedSms: batch.scannedSms, message: 'Nothing new.' };
      }
      // First real data replaces sample data so demo and real numbers are never mixed.
      if ((await db.getMeta('demo')) === '1' && (newSms.length || batch.notifications.length)) {
        await db.clearTxns();
        await db.setMeta('demo', '0');
      }
      const existing = await db.loadAll();
      const known = new Set(existing.map((e) => e.id));
      const consents = [{ id: 'device', accountId: '*', sources: ['notification' as const], status: 'active' as const }];
      const first = ingestBatch([...newSms, ...batch.notifications], { existing, consents, now: at });
      const all = [...existing.filter((e) => !first.store.some((s) => s.id === e.id)), ...first.store];
      const { update, remove } = attributeApps(all);
      await db.upsertMany([...first.store.filter((t) => !update.some((u) => u.id === t.id)), ...update]);
      await db.deleteMany(remove);
      // Collapse double bank SMS for one payment (also cleans up duplicates stored by earlier versions).
      const dd = dedupeNear(await db.loadAll());
      if (dd.update.length) await db.upsertMany(dd.update);
      if (dd.remove.length) await db.deleteMany(dd.remove);
      remove.push(...dd.remove);
      await remember();
      await db.setMeta('smsCursor', String(Math.min(Math.max(cursor, batch.newestSmsAt), Date.now())));
      await db.setMeta('lastSync', String(Date.now()));
      await refresh();
      pushToServer(remove);
      const fresh = first.store.filter((t) => !known.has(t.id)).length;
      return {
        added: newSms.length + batch.notifications.length, scannedSms: batch.scannedSms,
        message: `Read ${batch.scannedSms} SMS, found ${batch.sms.length} bank alerts${batch.notifications.length ? ` and ${batch.notifications.length} app notifications` : ''}. ${fresh ? `${fresh} new transaction${fresh > 1 ? 's' : ''} added.` : 'Everything is already up to date.'}`,
      };
    } finally {
      syncing.current = false;
    }
  }, [refresh, pushToServer]);

  const dashboard = useMemo(
    () => buildDashboard(txns, now, budgetPaise ? { monthlyPaise: budgetPaise } : undefined),
    [txns, now, budgetPaise],
  );

  // Live data only: drop any leftover sample data, then read the phone's SMS on every launch once permission is granted.
  useEffect(() => {
    if (!ready) return;
    (async () => {
      try {
        if ((await db.getMeta('demo')) === '1') { await db.clearTxns(); await db.setMeta('demo', '0'); await refresh(); }
        // Sample records from old builds (possibly restored from the server) never belong in real data.
        const sample = (await db.loadAll()).filter((t) => t.accountId.startsWith('demo-')).map((t) => t.id);
        if (sample.length) { await db.deleteMany(sample); await refresh(); pushToServer(sample); }
        // One-time clean-up: earlier versions stored promos / receipts / "+7 more" notification bundles as transactions.
        if ((await db.getMeta('cleanup3')) !== '1') {
          const junk = (await db.loadAll()).filter((t) => {
            if (t.sources.includes('manual') || t.sources.includes('csv') || t.sources.includes('pdf')) return false;
            if (t.sources.every((x) => x === 'notification')) return BUNDLE_NOTE.test(t.narration);
            return t.sources.every((x) => x === 'sms') && !t.narration.startsWith('UPI/') && !isGenuineTxnText(t.narration);
          }).map((t) => t.id);
          if (junk.length) { await db.deleteMany(junk); pushToServer(junk); await refresh(); }
          await db.setMeta('cleanup3', '1');
        }
        // One-time: older builds titled payee-less bank alerts with the raw SMS text. Relabel them ("Bank debit", "Money received", or the named payee).
        if ((await db.getMeta('merchant2')) !== '1') {
          const changed = (await db.loadAll())
            .filter((t) => t.sources.includes('sms') && !t.sources.includes('manual'))
            .map((t) => ({ ...t, merchant: extractMerchant(t.narration, t.direction) }));
          const current = new Map((await db.loadAll()).map((t) => [t.id, t.merchant]));
          const diff = changed.filter((t) => current.get(t.id) !== t.merchant);
          if (diff.length) { await db.upsertMany(diff); await refresh(); }
          await db.setMeta('merchant2', '1');
        }
        // One-time: apply the new EMI / SIP / Salary categories to alerts already on the phone.
        if ((await db.getMeta('cat2')) !== '1') {
          const diff = recategorized(await db.loadAll());
          if (diff.length) { await db.upsertMany(diff); await refresh(); }
          await db.setMeta('cat2', '1');
        }
        if (await hasSmsPermission()) { await ensureReceiveSms(); await syncDevice(); }
        if (await lockScreenCardEnabled()) await ensureNotifyPermission(); // the lock-screen card is a notification
      } catch { /* the Sync card shows errors on manual sync */ }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Offline-first: everything is read from SMS and stored on the phone, so the app works with no internet.
  // Any backup that failed (usually: no connection) is retried automatically until it succeeds.
  const serverRef = useRef(server);
  serverRef.current = server;
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const retry = () => { if (serverRef.current.state === 'error') pushToServer().catch(() => {}); };
    const start = () => { if (!timer) { retry(); timer = setInterval(retry, 20_000); } };
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined; } };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (st) => (st === 'active' ? start() : stop()));
    return () => { stop(); sub.remove(); };
  }, [ready, pushToServer]);

  // Live updates: a new bank SMS / payment notification shows up on its own, no pull-to-refresh needed.
  // Polls every few seconds while the app is on screen (cheap: only SMS newer than the cursor are read)
  // and catches up immediately when the app returns from the background.
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => { syncDevice(true).catch(() => {}); };
    const start = () => { if (!timer) { tick(); timer = setInterval(tick, 4000); } };
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined; } };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (st) => (st === 'active' ? start() : stop()));
    return () => { stop(); sub.remove(); };
  }, [ready, syncDevice]);

  // Fire budget alerts (once per day/week/month per level) whenever the numbers change.
  useEffect(() => {
    if (!ready || !prefs.alerts) return;
    (async () => {
      const due = dueAlerts(statuses(txns, limits, now), now, prefs);
      if (!due.length) return;
      const seen: Record<string, 1> = JSON.parse((await db.getMeta('alerted')) ?? '{}');
      const fresh = due.filter((a) => !seen[a.key]);
      if (!fresh.length) return;
      const log: Notif[] = JSON.parse((await db.getMeta('notifs')) ?? '[]');
      for (const a of fresh) {
        seen[a.key] = 1;
        const id = Date.now() % 100000 + log.length;
        postNotification(a.title, a.body, id, prefs.sound, a.level);
        log.unshift({ id, at: Date.now(), title: a.title, body: a.body, period: a.period, level: a.level });
      }
      await db.setMeta('alerted', JSON.stringify(Object.fromEntries(Object.keys(seen).slice(-200).map((k) => [k, 1]))));
      await db.setMeta('notifs', JSON.stringify(log.slice(0, 50)));
      setNotifs(log.slice(0, 50));
    })().catch(() => {});
  }, [ready, txns, limits, prefs, now]);

  // Alert once for each unusually large payment that just happened (never for old history, never twice).
  useEffect(() => {
    if (!ready || !prefs.alerts) return;
    (async () => {
      const fresh = buildInsights(txns, now).filter((i) => i.kind === 'unusual' && i.txnId && i.occurredAt && Date.now() - Date.parse(i.occurredAt) < 24 * 3600_000);
      if (!fresh.length) return;
      const seen: Record<string, 1> = JSON.parse((await db.getMeta('unusualSeen')) ?? '{}');
      const todo = fresh.filter((i) => !seen[i.txnId!]);
      if (!todo.length) return;
      for (const i of todo) { seen[i.txnId!] = 1; postNotification(i.title, i.detail, 20000 + (Date.now() % 50000), prefs.sound, 'warn'); }
      await db.setMeta('unusualSeen', JSON.stringify(Object.fromEntries(Object.keys(seen).slice(-200).map((k) => [k, 1]))));
    })().catch(() => {});
  }, [ready, txns, prefs, now]);

  // Keep the home-screen widget in step with the dashboard.
  useEffect(() => {
    if (!ready) return;
    const t = tightest(statuses(txns, limits, now));
    pushWidget(dashboard.today.expensePaise, dashboard.today.incomePaise, dashboard.month.expensePaise, spentIn(txns, 'week', now), t ? t.pct : null, t ? PERIOD_LABEL[t.period] : '', dashboard.today.dayKey);
  }, [ready, dashboard, txns, limits, now]);

  const value = useMemo(
    () => ({ ready, txns, dashboard, budgetPaise, limits, setLimit, prefs, setPrefs, notifs, clearNotifs, testAlert, isDemo, error, now, refresh, addManual, setBudget, removeTxn, reset, syncDevice, lastSync, server, pushToServer, pullFromServer }),
    [ready, txns, dashboard, budgetPaise, limits, setLimit, prefs, setPrefs, notifs, clearNotifs, testAlert, isDemo, error, now, refresh, addManual, setBudget, removeTxn, reset, syncDevice, lastSync, server, pushToServer, pullFromServer],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useStore = () => useContext(Ctx);
