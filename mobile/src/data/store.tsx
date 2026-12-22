import { Alert, AppState } from 'react-native';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BUNDLE_NOTE, PRIVATE_NARRATION, privateFingerprint, CONFIDENCE_MIN, predictCategory, trainModel, categorize, attributeApps, extractMerchant, buildDashboard, buildInsights, budgetLevel, dayKeyOf, extraBudgetStatus, formatINR, ingestBatch, isGenuineTxnText, type Bill, type Dashboard, type Debt, type ExtraBudget, type Goal, type Holding, type RawTransaction, type Transaction } from '@upi/core';
import * as db from './db';
import { clearDeviceData, ensureNotifyPermission, ensureReceiveSms, hasSmsPermission, lockScreenCardEnabled, postNotification, pushWidget, readInbox, scheduleReminders } from './inbox';
import { dedupeNear } from './dedupe';
import { planReminders } from './reminders';
import { DEFAULT_PREFS, PERIOD_LABEL, dueAlerts, isQuiet, spentIn, statuses, tightest, type Limits, type Notif, type Period, type Prefs } from './budgets';
import * as api from './api';

/** SMS transactions whose category differs under the current rules (only the changed ones). Manual and refund rows are left alone. */
const recategorized = (list: Transaction[]): Transaction[] => list
  .filter((t) => !t.edited && t.sources.includes('sms') && !t.sources.includes('manual') && t.kind !== 'refund' && t.kind !== 'reversal' && t.kind !== 'self_transfer')
  .map((t) => ({ t, c: categorize(t.merchant, t.narration, t.direction) }))
  .filter(({ t, c }) => c.categoryId !== t.categoryId || c.needsReview !== t.needsReview)
  .map(({ t, c }) => ({ ...t, categoryId: c.categoryId, needsReview: c.needsReview }));

/** Rows that are new or were modified. Writing back untouched rows would undo an edit or delete made meanwhile. */
const changedOnly = (next: Transaction[], before: Transaction[]) => {
  const old = new Set(before);
  return next.filter((t) => !old.has(t));
};
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const failed = (title: string) => (e: unknown) => Alert.alert(title, (e as Error).message);

/** The user's own entries that are not transactions. Stored on the phone only. */
export interface Lists { goals: Goal[]; bills: Bill[]; debts: Debt[]; holdings: Holding[]; budgets: ExtraBudget[] }
const NO_LISTS: Lists = { goals: [], bills: [], debts: [], holdings: [], budgets: [] };
export type TxnEdit = Partial<Pick<Transaction, 'merchant' | 'categoryId' | 'amountPaise' | 'direction' | 'occurredAt' | 'gst'>>;

export interface SyncResult { added: number; scannedSms: number; message: string }

interface StoreCtx {
  ready: boolean;
  txns: Transaction[];
  /** Entries the user hid; not part of `txns` or any total. */
  hidden: Transaction[];
  updateTxn: (id: string, edit: TxnEdit) => Promise<void>;
  setHidden: (id: string, hidden: boolean) => Promise<void>;
  lists: Lists;
  saveList: <K extends keyof Lists>(key: K, value: Lists[K]) => Promise<void>;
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
  addManual: (raw: Omit<RawTransaction, 'source'>, categoryId?: string) => Promise<{ ok: boolean; message: string }>;
  /** Adds statement rows (already parsed); anything already stored is matched, never counted twice. */
  importRows: (rows: RawTransaction[]) => Promise<{ added: number; matched: number; rejected: number }>;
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
  /** Stores the session and restores this account's backup. Data left by a different account is erased first. */
  signIn: (session: api.AuthResult) => Promise<void>;
}
const Ctx = createContext<StoreCtx>(null as never);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [all, setTxns] = useState<Transaction[]>([]);
  const txns = useMemo(() => all.filter((t) => !t.hidden), [all]);
  const hidden = useMemo(() => all.filter((t) => t.hidden), [all]);
  const [lists, setLists] = useState<Lists>(NO_LISTS);
  const [budgetPaise, setBudgetPaise] = useState<number | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [limits, setLimits] = useState<Limits>({ day: null, week: null, month: null });
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [server, setServer] = useState<StoreCtx['server']>({ state: 'idle', message: null, at: null });
  // Widgets, reminders and alerts carry amounts and payee names, so nothing is published while signed out.
  const [signedIn, setSignedIn] = useState(false);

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
      const keys = Object.keys(NO_LISTS) as (keyof Lists)[];
      const stored = await Promise.all(keys.map((k) => db.getMeta(k)));
      setLists(Object.fromEntries(keys.map((k, i) => [k, stored[i] ? JSON.parse(stored[i]!) : []])) as unknown as Lists);
      const ls = await db.getMeta('lastSync');
      setLastSync(ls ? Number(ls) : null);
      setNow(new Date());
      setSignedIn(!!(await api.getToken()));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const addManual = useCallback<StoreCtx['addManual']>(async (raw, categoryId) => {
    const at = new Date();
    const existing = await db.loadAll();
    const { results, store } = ingestBatch([{ ...raw, source: 'manual' }], { existing, consents: [], now: at });
    const r = results[0]!;
    if (r.outcome === 'rejected') return { ok: false, message: r.reason };
    const chosen = categoryId && r.outcome === 'saved' ? r.transaction.id : null;
    await db.upsertMany(changedOnly(store, existing).map((t) => (t.id === chosen ? { ...t, categoryId: categoryId!, needsReview: false, edited: true } : t)));
    await refresh();
    pushToServer();
    return { ok: true, message: r.outcome === 'merged' ? 'Matched an existing transaction — not counted twice.' : 'Transaction saved.' };
  }, [refresh]);

  const importRows = useCallback<StoreCtx['importRows']>(async (rows) => {
    const at = new Date();
    const existing = await db.loadAll();
    const { results, store } = ingestBatch(rows, { existing, consents: [], now: at });
    await db.upsertMany(changedOnly(store, existing));
    await refresh();
    pushToServer();
    return { added: results.filter((r) => r.outcome === 'saved').length, matched: results.filter((r) => r.outcome === 'merged').length, rejected: results.filter((r) => r.outcome === 'rejected').length };
  }, [refresh]);

  const removeTxn = useCallback(async (id: string) => { await db.deleteMany([id]); await refresh(); pushToServer([id]); }, [refresh]);
  const change = useCallback(async (id: string, patch: (t: Transaction) => Transaction) => {
    const t = (await db.loadAll()).find((x) => x.id === id);
    if (!t) return;
    await db.upsertMany([patch(t)]);
    await refresh();
    pushToServer();
  }, [refresh]);
  const updateTxn = useCallback<StoreCtx['updateTxn']>((id, edit) => change(id, (t) => {
    const next = { ...t, ...edit, edited: true, needsReview: false };
    return { ...next, dayKey: dayKeyOf(next.occurredAt) };
  }), [change]);
  const setHidden = useCallback<StoreCtx['setHidden']>((id, value) => change(id, (t) => ({ ...t, hidden: value })), [change]);
  const saveList = useCallback<StoreCtx['saveList']>(async (key, value) => {
    setLists((l) => ({ ...l, [key]: value }));
    try {
      await db.setMeta(key, JSON.stringify(value));
      if ((key === 'bills' || key === 'budgets') && value.length) await ensureNotifyPermission();
    } catch (e) { failed('Could not save')(e); }
  }, []);
  const setBudget = useCallback(async (paise: number) => { await db.setMeta('budget', String(paise)); await refresh(); }, [refresh]);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const setLimit = useCallback(async (p: Period, paise: number | null) => {
    try {
      await db.setMeta(p === 'month' ? 'budget' : `limit_${p}`, String(paise ?? 0));
      await refresh(); // show the new budget first; a failing permission prompt must never leave the screens stale
      if (paise) await ensureNotifyPermission().catch(() => {}); // ask once, at the moment it matters
    } catch (e) { failed('Could not save the budget')(e); }
  }, [refresh]);
  const setPrefs = useCallback(async (patch: Partial<Prefs>) => {
    // Two quick toggles must both stick, so build on the latest value rather than the rendered one.
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    setPrefsState(next);
    try {
      await db.setMeta('prefs', JSON.stringify(next));
      if (patch.alerts || patch.dueReminders || patch.dailySummary || patch.weeklySummary || patch.salary || patch.largePaise) await ensureNotifyPermission();
    } catch (e) { failed('Could not save the setting')(e); }
  }, []);
  const clearNotifs = useCallback(async () => { try { await db.setMeta('notifs', '[]'); await refresh(); } catch (e) { failed('Could not clear')(e); } }, [refresh]);
  const testAlert = useCallback(async () => {
    const ok = await ensureNotifyPermission();
    if (ok) postNotification('PaisaDuniya alerts are on 🔔', 'You will hear this sound when a budget is crossed.', 9000, prefs.sound);
    return ok;
  }, [prefs.sound]);
  const syncing = useRef(false);
  const pushChain = useRef<Promise<unknown>>(Promise.resolve());
  const deleteQueue = useRef<Promise<unknown>>(Promise.resolve());
  /** Deletions waiting to reach the server. Edited one at a time so none is overwritten. */
  const editDeletes = useCallback((change: (ids: string[]) => string[]) => {
    const run = deleteQueue.current.then(async () => db.setMeta('pendingDeletes', JSON.stringify(change(JSON.parse((await db.getMeta('pendingDeletes')) ?? '[]')))));
    deleteQueue.current = run.catch(() => {});
    return run;
  }, []);

  const backUp = useCallback(async () => {
    if (!(await api.getToken())) return false;
    setServer((s) => ({ ...s, state: 'syncing' }));
    try {
      const deletes: string[] = JSON.parse((await db.getMeta('pendingDeletes')) ?? '[]');
      await api.pushTransactions(await db.loadAll(), deletes);
      const sent = new Set(deletes);
      await editDeletes((ids) => ids.filter((id) => !sent.has(id)));
      setServer({ state: 'ok', message: null, at: Date.now(), offline: false });
      return true;
    } catch (e) {
      setServer({ state: 'error', message: (e as Error).message, at: Date.now(), offline: (e as api.ApiError).status === 0 });
      return false;
    }
  }, [editDeletes]);

  /** Best-effort backup of everything to the API. Calls run one after another, so a change made during a backup goes in the next one. */
  const pushToServer = useCallback(async (newDeletes: string[] = []) => {
    if (newDeletes.length) await editDeletes((ids) => [...new Set([...ids, ...newDeletes])]).catch(() => {});
    const run = pushChain.current.then(backUp).catch(() => false);
    pushChain.current = run;
    return run;
  }, [backUp, editDeletes]);

  /** Merge the account's transactions from the server. A row edited or hidden on this phone wins over the server copy. */
  const pull = useCallback(async () => {
    const r = await api.pullTransactions();
    const deleted = new Set<string>(JSON.parse((await db.getMeta('pendingDeletes')) ?? '[]'));
    const local = await db.loadAll();
    const byId = new Map(local.map((t) => [t.id, t]));
    const byFingerprint = new Map(local.map((t) => [privateFingerprint(t.fingerprint), t]));
    const replaced: string[] = [];
    const real = r.transactions.filter((t) => {
      if (t.accountId.startsWith('demo-') || deleted.has(t.id)) return false;
      const mine = byId.get(t.id) ?? byFingerprint.get(privateFingerprint(t.fingerprint));
      if (!mine) return true;
      if (mine.edited || mine.hidden) return false;
      if (mine.id !== t.id) replaced.push(mine.id); // the same SMS was read on this phone before the restore
      return true;
    });
    // Backups made by older builds carry the old categories, and they arrive after the one-time migration has run.
    const fixed = new Map(recategorized(real).map((t) => [t.id, t]));
    if (replaced.length) await db.deleteMany(replaced);
    if (real.length) await db.upsertMany(real.map((t) => fixed.get(t.id) ?? t));
    await db.setMeta('needsPull', '0');
    await refresh();
    if (replaced.length) pushToServer(replaced);
  }, [refresh, pushToServer]);

  /** Waits for any running sync or backup, then keeps new syncs out until `work` is done. */
  const exclusively = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    while (syncing.current) await pause(100);
    syncing.current = true;
    try { await pushChain.current; return await work(); }
    finally { syncing.current = false; }
  }, []);

  const wipe = useCallback(async () => {
    setSignedIn(false);
    await db.clearAll();
    clearDeviceData();
    setServer({ state: 'idle', message: null, at: null });
    await refresh();
  }, [refresh]);
  const reset = useCallback(() => exclusively(wipe), [exclusively, wipe]);

  const signIn = useCallback<StoreCtx['signIn']>(async (session) => {
    await exclusively(async () => {
      const owner = await db.getMeta('owner');
      if (owner && owner !== session.user.id) await wipe();
      await api.setToken(session.token);
      await db.setMeta('owner', session.user.id);
      await db.setMeta('needsPull', '1'); // retried until it succeeds
      await pull().catch(() => {});
      setSignedIn(true);
    });
    pushToServer();
  }, [exclusively, wipe, pull, pushToServer]);

  // The server ended the session: keep the data for the next login, but take it off the widgets and notifications.
  useEffect(() => api.onSessionExpired(() => { setSignedIn(false); clearDeviceData(); }), []);

  /** Every sync also re-reads the last few days before the saved position, so an SMS that was written late, out of order
   *  or with a skewed timestamp is never skipped for good. Messages already processed are remembered by id (`seenSms`),
   *  so re-reading adds only what was missed and never brings back something the user deleted. */
  const OVERLAP_MS = 3 * 86_400_000;
  const SEEN_MAX = 20000;
  const syncDevice = useCallback<StoreCtx['syncDevice']>(async (auto = false, full = false) => {
    if (syncing.current) return { added: 0, scannedSms: 0, message: 'Sync already running' };
    syncing.current = true;
    try {
      // Signed out, nothing is read: otherwise the background poll would refill the data that sign-out just removed.
      if (!(await api.getToken())) return { added: 0, scannedSms: 0, message: 'Log in to sync.' };
      const at = new Date();
      // One-time: read the whole inbox again, for bank alerts that older parsing rules rejected.
      const rescan = (await db.getMeta('rescan1')) !== '1' && (await hasSmsPermission());
      if (rescan) full = true;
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
        if (rescan) await db.setMeta('rescan1', '1');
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
      await db.upsertMany([...changedOnly(first.store, existing).filter((t) => !update.some((u) => u.id === t.id)), ...update]);
      await db.deleteMany(remove);
      // Collapse double bank SMS for one payment (also cleans up duplicates stored by earlier versions).
      const dd = dedupeNear(await db.loadAll());
      if (dd.update.length) await db.upsertMany(dd.update);
      if (dd.remove.length) await db.deleteMany(dd.remove);
      remove.push(...dd.remove);
      await remember();
      await db.setMeta('smsCursor', String(Math.min(Math.max(cursor, batch.newestSmsAt), Date.now())));
      await db.setMeta('lastSync', String(Date.now()));
      if (rescan) await db.setMeta('rescan1', '1');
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
        // Installs from before accounts were tracked: note whose data this is.
        if (!(await db.getMeta('owner')) && (await api.getToken())) api.me().then((r) => db.setMeta('owner', r.user.id)).catch(() => {});
        if ((await db.getMeta('demo')) === '1') { await db.clearTxns(); await db.setMeta('demo', '0'); await refresh(); }
        // Sample records from old builds (possibly restored from the server) never belong in real data.
        const sample = (await db.loadAll()).filter((t) => t.accountId.startsWith('demo-')).map((t) => t.id);
        if (sample.length) { await db.deleteMany(sample); await refresh(); pushToServer(sample); }
        // One-time clean-up: earlier versions stored promos / receipts / "+7 more" notification bundles as transactions.
        if ((await db.getMeta('cleanup3')) !== '1') {
          const junk = (await db.loadAll()).filter((t) => {
            if (t.sources.includes('manual') || t.sources.includes('csv') || t.sources.includes('pdf')) return false;
            if (t.sources.every((x) => x === 'notification')) return BUNDLE_NOTE.test(t.narration);
            return t.sources.every((x) => x === 'sms') && !t.narration.startsWith('UPI/') && !t.narration.startsWith(PRIVATE_NARRATION) && !isGenuineTxnText(t.narration);
          }).map((t) => t.id);
          if (junk.length) { await db.deleteMany(junk); pushToServer(junk); await refresh(); }
          await db.setMeta('cleanup3', '1');
        }
        // One-time: older builds titled payee-less bank alerts with the raw SMS text. Relabel them ("Bank debit", "Money received", or the named payee).
        if ((await db.getMeta('merchant2')) !== '1') {
          const changed = (await db.loadAll())
            .filter((t) => !t.edited && t.sources.includes('sms') && !t.sources.includes('manual'))
            .map((t) => ({ ...t, merchant: extractMerchant(t.narration, t.direction) }));
          const current = new Map((await db.loadAll()).map((t) => [t.id, t.merchant]));
          const diff = changed.filter((t) => current.get(t.id) !== t.merchant);
          if (diff.length) { await db.upsertMany(diff); await refresh(); }
          await db.setMeta('merchant2', '1');
        }
        // One-time: recompute categories on stored alerts after the rules change. Ones the user set are left alone.
        if ((await db.getMeta('cat3')) !== '1') {
          const diff = recategorized(await db.loadAll());
          if (diff.length) { await db.upsertMany(diff); await refresh(); }
          await db.setMeta('cat3', '1');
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
    const retry = () => {
      if (serverRef.current.state === 'error') pushToServer().catch(() => {});
      db.getMeta('needsPull').then(async (v) => { if (v === '1' && !syncing.current && (await api.getToken())) await exclusively(pull); }).catch(() => {});
    };
    const start = () => { if (!timer) { retry(); timer = setInterval(retry, 20_000); } };
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined; } };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (st) => (st === 'active' ? start() : stop()));
    return () => { stop(); sub.remove(); };
  }, [ready, pushToServer, exclusively, pull]);

  // Live updates: a new bank SMS / payment notification shows up on its own, no pull-to-refresh needed.
  // Polls every few seconds while the app is on screen (cheap: only SMS newer than the cursor are read)
  // and catches up immediately when the app returns from the background.
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      // Left open past midnight: "today" has to move on even when nothing new arrives.
      setNow((n) => (dayKeyOf(n) === dayKeyOf(new Date()) ? n : new Date()));
      syncDevice(true).catch(() => {});
    };
    const start = () => { if (!timer) { tick(); timer = setInterval(tick, 4000); } };
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined; } };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (st) => (st === 'active' ? start() : stop()));
    return () => { stop(); sub.remove(); };
  }, [ready, syncDevice]);

  // Fire budget alerts (once per day/week/month per level) whenever the numbers change.
  useEffect(() => {
    if (!ready || !signedIn || !prefs.alerts) return;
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
        postNotification(a.title, a.body, id, prefs.sound && !isQuiet(prefs, new Date()), a.level);
        log.unshift({ id, at: Date.now(), title: a.title, body: a.body, period: a.period, level: a.level });
      }
      await db.setMeta('alerted', JSON.stringify(Object.fromEntries(Object.keys(seen).slice(-200).map((k) => [k, 1]))));
      await db.setMeta('notifs', JSON.stringify(log.slice(0, 50)));
      setNotifs(log.slice(0, 50));
    })().catch(() => {});
  }, [ready, signedIn, txns, limits, prefs, now]);

  // Alert once for each unusually large payment that just happened (never for old history, never twice).
  useEffect(() => {
    if (!ready || !signedIn || !prefs.alerts) return;
    (async () => {
      const fresh = buildInsights(txns, now).filter((i) => (i.kind === 'unusual' || i.kind === 'double') && i.txnId && i.occurredAt && Date.now() - Date.parse(i.occurredAt) < 24 * 3600_000);
      if (!fresh.length) return;
      const seen: Record<string, 1> = JSON.parse((await db.getMeta('unusualSeen')) ?? '{}');
      const todo = fresh.filter((i) => !seen[i.txnId!]);
      if (!todo.length) return;
      for (const i of todo) { seen[i.txnId!] = 1; postNotification(i.title, i.detail, 20000 + (Date.now() % 50000), prefs.sound && !isQuiet(prefs, new Date()), 'warn'); }
      await db.setMeta('unusualSeen', JSON.stringify(Object.fromEntries(Object.keys(seen).slice(-200).map((k) => [k, 1]))));
    })().catch(() => {});
  }, [ready, signedIn, txns, prefs, now]);

  // Category / custom-date budgets, large payments and salary: each alert fires once.
  useEffect(() => {
    if (!ready || !signedIn || !prefs.alerts) return;
    (async () => {
      const today = dayKeyOf(now);
      const due: { key: string; title: string; body: string; level: 'warn' | 'over'; budget: boolean }[] = [];
      for (const b of lists.budgets) {
        const st = extraBudgetStatus(txns, b, today);
        const level = st.active ? budgetLevel(st.pct) : null;
        if (!level || (level === 50 && !prefs.warnAt50) || (level === 80 && !prefs.warnAt80)) continue;
        due.push({
          key: `extra:${b.id}:${st.from}:${level}`, budget: true, level: level >= 100 ? 'over' : 'warn',
          title: level > 100 ? `${b.name}: over budget` : level === 100 ? `${b.name}: budget used up` : `${b.name}: ${st.pct}% used`,
          body: `${formatINR(st.spent)} of ${formatINR(b.limitPaise)} spent.`,
        });
      }
      for (const t of txns) {
        const age = Date.now() - Date.parse(t.occurredAt);
        if (age < 0 || age > 24 * 3600_000 || t.status !== 'confirmed' || t.kind !== 'normal') continue;
        if (prefs.salary && t.direction === 'credit' && t.categoryId === 'salary') due.push({ key: `salary:${t.id}`, budget: false, level: 'warn', title: 'Salary received 🎉', body: `${formatINR(t.amountPaise)} credited.` });
        if (prefs.largePaise && t.direction === 'debit' && t.amountPaise >= prefs.largePaise) due.push({ key: `large:${t.id}`, budget: false, level: 'warn', title: 'Large payment', body: `${formatINR(t.amountPaise)} to ${t.merchant}.` });
      }
      const seen: Record<string, 1> = JSON.parse((await db.getMeta('alertedExtra')) ?? '{}');
      const fresh = due.filter((a) => !seen[a.key]);
      if (!fresh.length) return;
      const log: Notif[] = JSON.parse((await db.getMeta('notifs')) ?? '[]');
      fresh.forEach((a, i) => {
        seen[a.key] = 1;
        const id = 80000 + ((Date.now() + i) % 10000);
        postNotification(a.title, a.body, id, prefs.sound && !isQuiet(prefs, new Date()), a.level);
        if (a.budget) log.unshift({ id, at: Date.now(), title: a.title, body: a.body, period: 'extra', level: a.level });
      });
      await db.setMeta('alertedExtra', JSON.stringify(Object.fromEntries(Object.keys(seen).slice(-400).map((k) => [k, 1]))));
      await db.setMeta('notifs', JSON.stringify(log.slice(0, 50)));
      setNotifs(log.slice(0, 50));
    })().catch(() => {});
  }, [ready, signedIn, txns, lists.budgets, prefs, now]);

  // The on-device model suggests a category where the rules have none. It stays marked "Review", and every
  // category the user sets teaches it.
  useEffect(() => {
    if (!ready) return;
    const unknown = txns.filter((t) => !t.edited && t.needsReview && t.direction === 'debit' && categorize(t.merchant, t.narration, t.direction).categoryId === 'uncategorized');
    if (!unknown.length) return;
    const model = trainModel(txns.filter((t) => t.edited && !t.needsReview && t.direction === 'debit'));
    const changed = unknown.flatMap((t) => {
      const g = predictCategory(model, t.merchant);
      const categoryId = g && g.confidence >= CONFIDENCE_MIN ? g.categoryId : 'uncategorized';
      return categoryId === t.categoryId ? [] : [{ ...t, categoryId }];
    });
    if (changed.length) db.upsertMany(changed).then(refresh).catch(() => {});
  }, [ready, txns, refresh]);

  // Bill / recurring-payment reminders and summaries, scheduled with Android so they arrive with the app closed.
  useEffect(() => {
    if (ready && signedIn) scheduleReminders(JSON.stringify({ quiet: prefs.quiet, items: planReminders(txns, lists.bills, prefs, now) }));
  }, [ready, signedIn, txns, lists.bills, prefs, now]);

  // Keep the home-screen widget in step with the dashboard.
  useEffect(() => {
    if (!ready || !signedIn) return;
    const t = tightest(statuses(txns, limits, now));
    pushWidget(dashboard.today.expensePaise, dashboard.today.incomePaise, dashboard.month.expensePaise, spentIn(txns, 'week', now), t ? t.pct : null, t ? PERIOD_LABEL[t.period] : '', dashboard.today.dayKey);
  }, [ready, signedIn, dashboard, txns, limits, now]);

  const value = useMemo(
    () => ({ ready, txns, hidden, updateTxn, setHidden, lists, saveList, dashboard, budgetPaise, limits, setLimit, prefs, setPrefs, notifs, clearNotifs, testAlert, isDemo, error, now, refresh, addManual, importRows, setBudget, removeTxn, reset, syncDevice, lastSync, server, pushToServer, signIn }),
    [ready, txns, hidden, updateTxn, setHidden, lists, saveList, dashboard, budgetPaise, limits, setLimit, prefs, setPrefs, notifs, clearNotifs, testAlert, isDemo, error, now, refresh, addManual, importRows, setBudget, removeTxn, reset, syncDevice, lastSync, server, pushToServer, signIn],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useStore = () => useContext(Ctx);
