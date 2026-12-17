import crypto from 'node:crypto';
import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';

/**
 * PaisaDuniya Plus, paid through Cashfree payment links (a hosted page; no card data touches us).
 * The price is decided here, and Plus is granted only after Cashfree itself says the link is paid.
 * One-off purchases: nothing renews by itself.
 */
export const PLANS = {
  monthly: { label: 'Plus · 1 month', price: 'plusMonthlyPrice', months: 1 },
  yearly: { label: 'Plus · 1 year', price: 'plusYearlyPrice', months: 12 },
} as const;
type PlanId = keyof typeof PLANS;

const APP_ID = process.env.CASHFREE_APP_ID ?? '';
const SECRET = process.env.CASHFREE_SECRET_KEY ?? '';
const BASE = process.env.CASHFREE_BASE ?? (process.env.CASHFREE_ENV === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg');
const API_VERSION = '2025-01-01';
/** Where the app sends the buyer. This domain must be whitelisted in the Cashfree dashboard. */
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://api.paisaduniya.in').replace(/\/$/, '');
const MODE = process.env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox';

interface Deps {
  db: DatabaseSync;
  HttpError: new (status: number, message: string) => Error;
  send: (res: http.ServerResponse, status: number, body: unknown) => void;
  readJson: (req: http.IncomingMessage) => Promise<any>;
  limit: (key: string, max?: number, windowMs?: number) => void;
  authUser: (req: http.IncomingMessage) => { id: string };
  getConfig: () => { paidPlans: boolean; plusMonthlyPrice: number; plusYearlyPrice: number };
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
  if (!cols.has('session_id')) db.exec('ALTER TABLE payments ADD COLUMN session_id TEXT');

  const cashfree = async (method: string, path: string, body?: unknown) => {
    const ctl = AbortSignal.timeout(12_000);
    let r: Response;
    try {
      r = await fetch(BASE + path, {
        method, signal: ctl, body: body ? JSON.stringify(body) : undefined,
        headers: { 'x-client-id': APP_ID, 'x-client-secret': SECRET, 'x-api-version': API_VERSION, 'Content-Type': 'application/json' },
      });
    } catch { throw new HttpError(502, 'The payment service is not responding. Please try again.'); }
    const data = (await r.json().catch(() => ({}))) as { message?: string; code?: string; payment_session_id?: string; order_status?: string; order_amount?: number };
    if (!r.ok) {
      console.error(`cashfree ${method} ${path}: ${r.status} ${data.code ?? ''} ${data.message ?? ''}`);
      throw new HttpError(502, 'The payment could not be started. Please try again later.');
    }
    return data;
  };

  /** Rupees, as set in the admin panel. A payment keeps the price it was started at. */
  const priceOf = (plan: PlanId) => getConfig()[PLANS[plan].price];

  const status = (userId: string) => {
    const row = db.prepare('SELECT MAX(ends_at) e FROM payments WHERE user_id = ? AND paid_at IS NOT NULL').get(userId) as { e: number | null };
    return {
      // The admin's switch decides whether the app mentions Plus at all; `enabled` also needs the keys to sell it.
      offered: getConfig().paidPlans,
      enabled: getConfig().paidPlans && !!APP_ID && !!SECRET,
      premiumUntil: row.e && row.e > Date.now() ? row.e : null,
      // When a plan has run out, so the app can offer to renew it.
      expiredAt: row.e && row.e <= Date.now() ? row.e : null,
      plans: Object.entries(PLANS).map(([id, p]) => ({ id, label: p.label, amount: priceOf(id as PlanId) })),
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
      try { link = await cashfree('GET', `/orders/${p.link_id}`); answered++; } catch (e) { failure = e; continue; }
      const dead = link.order_status === 'EXPIRED' || link.order_status === 'TERMINATED';
      db.prepare('UPDATE payments SET checked_at = ?, closed = ? WHERE link_id = ?').run(Date.now(), dead ? 1 : 0, p.link_id);
      // Cashfree marks an order PAID only once its full amount is in.
      if (link.order_status !== 'PAID' || !(Number(link.order_amount) >= p.amount)) continue;
      // Time is added after whatever is already paid for, and only once per link.
      const start = new Date(status(userId).premiumUntil ?? Date.now());
      start.setMonth(start.getMonth() + PLANS[p.plan].months);
      db.prepare('UPDATE payments SET paid_at = ?, ends_at = ? WHERE link_id = ? AND paid_at IS NULL').run(Date.now(), start.getTime(), p.link_id);
    }
    if (failure && !answered) throw failure;
  };

  const page = (res: http.ServerResponse, status: number, body: string, script = '') => {
    const nonce = crypto.randomBytes(16).toString('base64');
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
      // Cashfree checks which site the checkout came from, so this page must send its origin.
      + `<meta name="referrer" content="strict-origin"><title>PaisaDuniya Plus</title>`
      + `<body style="margin:0;background:#0A0A0C;color:#F5F1E8;font:16px/1.6 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;text-align:center">`
      + `<main style="padding:28px;max-width:420px"><h1 style="color:#D9B872;font-size:24px">PaisaDuniya Plus</h1>${body}</main>`
      + (script ? `<script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script><script nonce="${nonce}">${script}</script>` : '');
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}' https://sdk.cashfree.com; connect-src https://*.cashfree.com; frame-src https://*.cashfree.com; `
        + `form-action https://*.cashfree.com; img-src https://*.cashfree.com data:; style-src 'unsafe-inline' https://*.cashfree.com; base-uri 'none'; frame-ancestors 'none'`,
    });
    res.end(html);
  };

  async function handle(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
    const route = `${req.method} ${url.pathname}`;

    // The checkout page. No sign-in: the order id in the address is random and only opens that one payment.
    const pay = req.method === 'GET' && /^\/pay\/(pd_[0-9a-f]{24})(\/done)?$/.exec(url.pathname);
    if (pay) {
      const row = db.prepare('SELECT session_id, paid_at, closed FROM payments WHERE link_id = ?').get(pay[1]!) as { session_id: string | null; paid_at: number | null; closed: number } | undefined;
      if (!row) page(res, 404, '<p>This payment link is not valid.</p>');
      else if (pay[2] || row.paid_at) page(res, 200, '<p>Go back to the PaisaDuniya app and tap <b>I\u2019ve paid \u2014 check now</b>.</p>');
      else if (!row.session_id || row.closed) page(res, 410, '<p>This payment has expired. Start again from the app.</p>');
      else page(res, 200, '<p id="m">Opening secure payment\u2026</p>',
        `const fail=()=>{document.getElementById('m').textContent='Could not open the payment page. Go back to the app and try again.'};`
        + `try{Cashfree({mode:${JSON.stringify(MODE)}}).checkout({paymentSessionId:${JSON.stringify(row.session_id).replace(/</g, '\\u003c')},redirectTarget:'_self'}).then(r=>{if(r&&r.error)fail()},fail)}catch(e){fail()}`);
      return true;
    }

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
      const amount = priceOf(plan);
      const order = await cashfree('POST', '/orders', {
        order_id: linkId, order_amount: amount, order_currency: 'INR', order_note: `PaisaDuniya ${PLANS[plan].label}`,
        customer_details: { customer_id: u.id, customer_phone: phone, customer_name: me.name, ...(me.email ? { customer_email: me.email } : {}) },
        order_meta: { return_url: `${PUBLIC_URL}/pay/${linkId}/done` },
      });
      if (!order.payment_session_id) throw new HttpError(502, 'The payment could not be started. Please try again later.');
      const page = `${PUBLIC_URL}/pay/${linkId}`;
      db.prepare('INSERT INTO payments (link_id, user_id, plan, amount, link_url, session_id, created_at) VALUES (?,?,?,?,?,?,?)').run(linkId, u.id, plan, amount, page, order.payment_session_id, Date.now());
      send(res, 200, { url: page });
      return true;
    }
    return false;
  }

  return { handle };
}
