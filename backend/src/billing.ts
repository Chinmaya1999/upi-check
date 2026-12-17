import crypto from 'node:crypto';
import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';

/**
 * PaisaDuniya Plus, paid through Cashfree payment links (a hosted page; no card data touches us).
 * The price is decided here, and Plus is granted only after Cashfree itself says the link is paid.
 * One-off purchases: nothing renews by itself.
 */
export const PLANS = {
  monthly: { label: 'Plus · 1 month', amount: 49, months: 1 },
  yearly: { label: 'Plus · 1 year', amount: 499, months: 12 },
} as const;
type PlanId = keyof typeof PLANS;

const APP_ID = process.env.CASHFREE_APP_ID ?? '';
const SECRET = process.env.CASHFREE_SECRET_KEY ?? '';
const BASE = process.env.CASHFREE_BASE ?? (process.env.CASHFREE_ENV === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg');
const API_VERSION = '2026-01-01';

interface Deps {
  db: DatabaseSync;
  HttpError: new (status: number, message: string) => Error;
  send: (res: http.ServerResponse, status: number, body: unknown) => void;
  readJson: (req: http.IncomingMessage) => Promise<any>;
  limit: (key: string, max?: number, windowMs?: number) => void;
  authUser: (req: http.IncomingMessage) => { id: string };
  getConfig: () => { paidPlans: boolean };
}

export function createBilling({ db, HttpError, send, readJson, limit, authUser, getConfig }: Deps) {
  // Deliberately no foreign key: a payment record outlives a deleted account, for the accounts books.
  db.exec(`CREATE TABLE IF NOT EXISTS payments (
    link_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plan TEXT NOT NULL, amount INTEGER NOT NULL,
    link_url TEXT NOT NULL, created_at INTEGER NOT NULL, paid_at INTEGER, ends_at INTEGER,
    checked_at INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0
  )`);
  const cols = new Set((db.prepare('PRAGMA table_info(payments)').all() as { name: string }[]).map((c) => c.name));
  for (const c of ['checked_at', 'closed']) if (!cols.has(c)) db.exec(`ALTER TABLE payments ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);

  const cashfree = async (method: string, path: string, body?: unknown) => {
    const ctl = AbortSignal.timeout(12_000);
    let r: Response;
    try {
      r = await fetch(BASE + path, {
        method, signal: ctl, body: body ? JSON.stringify(body) : undefined,
        headers: { 'x-client-id': APP_ID, 'x-client-secret': SECRET, 'x-api-version': API_VERSION, 'Content-Type': 'application/json' },
      });
    } catch { throw new HttpError(502, 'The payment service is not responding. Please try again.'); }
    const data = (await r.json().catch(() => ({}))) as { message?: string; code?: string; link_url?: string; link_status?: string; link_amount_paid?: number };
    if (!r.ok) {
      console.error(`cashfree ${method} ${path}: ${r.status} ${data.code ?? ''} ${data.message ?? ''}`);
      throw new HttpError(502, 'The payment could not be started. Please try again later.');
    }
    return data;
  };

  const status = (userId: string) => {
    const row = db.prepare('SELECT MAX(ends_at) e FROM payments WHERE user_id = ? AND paid_at IS NOT NULL').get(userId) as { e: number | null };
    return {
      // The admin's switch decides whether the app mentions Plus at all; `enabled` also needs the keys to sell it.
      offered: getConfig().paidPlans,
      enabled: getConfig().paidPlans && !!APP_ID && !!SECRET,
      premiumUntil: row.e && row.e > Date.now() ? row.e : null,
      plans: Object.entries(PLANS).map(([id, p]) => ({ id, label: p.label, amount: p.amount })),
    };
  };

  /**
   * Asks Cashfree about links we have not yet seen paid. There is no webhook, so a paid link must never drop out of
   * view: the newest few are asked every time, older ones take turns, and only dead links are given up on.
   */
  const settle = async (userId: string) => {
    const open = db.prepare('SELECT link_id, plan, amount, checked_at FROM payments WHERE user_id = ? AND paid_at IS NULL AND closed = 0 AND created_at > ? ORDER BY created_at DESC')
      .all(userId, Date.now() - 90 * 86_400_000) as { link_id: string; plan: PlanId; amount: number; checked_at: number }[];
    const due = [...open.slice(0, 3), ...open.slice(3).sort((a, b) => a.checked_at - b.checked_at).slice(0, 7)];
    let failure: unknown, answered = 0;
    for (const p of due) {
      let link: Awaited<ReturnType<typeof cashfree>>;
      // One broken link must not hide a paid one behind it.
      try { link = await cashfree('GET', `/links/${p.link_id}`); answered++; } catch (e) { failure = e; continue; }
      const dead = link.link_status === 'EXPIRED' || link.link_status === 'CANCELLED';
      db.prepare('UPDATE payments SET checked_at = ?, closed = ? WHERE link_id = ?').run(Date.now(), dead ? 1 : 0, p.link_id);
      if (link.link_status !== 'PAID' || !(Number(link.link_amount_paid) >= p.amount)) continue;
      // Time is added after whatever is already paid for, and only once per link.
      const start = new Date(status(userId).premiumUntil ?? Date.now());
      start.setMonth(start.getMonth() + PLANS[p.plan].months);
      db.prepare('UPDATE payments SET paid_at = ?, ends_at = ? WHERE link_id = ? AND paid_at IS NULL').run(Date.now(), start.getTime(), p.link_id);
    }
    if (failure && !answered) throw failure;
  };

  async function handle(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /billing/plan') { send(res, 200, status(authUser(req).id)); return true; }

    if (route === 'POST /billing/check') {
      const u = authUser(req);
      limit(`bill:${u.id}`, 20);
      if (APP_ID && SECRET) await settle(u.id);
      send(res, 200, status(u.id));
      return true;
    }

    if (route === 'POST /billing/start') {
      const u = authUser(req);
      limit(`bill:${u.id}`, 20);
      if (!status(u.id).enabled) throw new HttpError(503, 'Paid plans are not available right now.');
      const b = await readJson(req);
      const plan = typeof b.plan === 'string' && Object.hasOwn(PLANS, b.plan) ? (b.plan as PlanId) : null;
      if (!plan) throw new HttpError(400, 'Choose a plan');
      const me = db.prepare('SELECT name, email, phone FROM users WHERE id = ?').get(u.id) as { name: string; email: string | null; phone: string | null };
      const phone = String(b.phone || me.phone || '').replace(/\D/g, '').slice(-10);
      if (!/^[6-9]\d{9}$/.test(phone)) throw new HttpError(400, 'Enter a 10-digit mobile number for the payment');
      limit(`billnew:${u.id}`, 10, 86_400_000); // unpaid links are all re-checked later, so keep their number small
      const linkId = `pd_${crypto.randomBytes(12).toString('hex')}`;
      const link = await cashfree('POST', '/links', {
        link_id: linkId, link_amount: PLANS[plan].amount, link_currency: 'INR', link_purpose: `PaisaDuniya ${PLANS[plan].label}`,
        customer_details: { customer_phone: phone, customer_name: me.name, ...(me.email ? { customer_email: me.email } : {}) },
        link_notify: { send_sms: false, send_email: false },
      });
      if (!link.link_url?.startsWith('https://')) throw new HttpError(502, 'The payment could not be started. Please try again later.');
      db.prepare('INSERT INTO payments (link_id, user_id, plan, amount, link_url, created_at) VALUES (?,?,?,?,?,?)').run(linkId, u.id, plan, PLANS[plan].amount, link.link_url, Date.now());
      send(res, 200, { url: link.link_url });
      return true;
    }
    return false;
  }

  return { handle };
}
