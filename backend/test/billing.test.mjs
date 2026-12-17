// Payments against a local stand-in for Cashfree: nothing here talks to the real service.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'paisa-bill-'));
const DB = join(dir, 't.db');
const PORT = 22000 + Math.floor(Math.random() * 500);
const U = `http://127.0.0.1:${PORT}`;
const links = new Map();
let fake, proc;

before(async () => {
  fake = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const id = req.url.split('/').pop();
    if (req.method === 'POST') { const b = JSON.parse(raw); links.set(b.order_id, { ...b, order_status: 'ACTIVE' }); res.end(JSON.stringify({ payment_session_id: `session_${b.order_id}` })); }
    else res.end(JSON.stringify(links.get(id) ?? {}));
  });
  await new Promise((r) => fake.listen(0, r));
  proc = spawn('node', ['dist/server.mjs'], { env: { ...process.env, PORT: String(PORT), DB_PATH: DB, NODE_NO_WARNINGS: '1', CASHFREE_APP_ID: 'x', CASHFREE_SECRET_KEY: 'y', CASHFREE_BASE: `http://127.0.0.1:${fake.address().port}` }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(U + '/health')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
  const db = new DatabaseSync(DB);
  db.prepare('INSERT INTO users (id, name, contact, pass_hash, salt, created_at) VALUES (?,?,?,?,?,?)').run('u1', 'Asha', 'a@example.com', 'x', 'y', new Date().toISOString());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(crypto.createHash('sha256').update('tok').digest('hex'), 'u1', Date.now() + 1e7);
  db.close();
});
after(() => { proc?.kill(); fake?.close(); rmSync(dir, { recursive: true, force: true }); });

const call = async (m, p, b) => { const r = await fetch(U + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json() }; };
const setPaid = (v) => { const db = new DatabaseSync(DB); db.prepare("INSERT OR REPLACE INTO app_config VALUES ('paidPlans', ?)").run(JSON.stringify(v)); db.close(); };

test('nothing can be bought until the admin turns paid plans on', async () => {
  assert.equal((await call('GET', '/billing/plan')).b.enabled, false);
  assert.equal((await call('GET', '/billing/plan')).b.offered, false);
  assert.equal((await call('POST', '/billing/start', { plan: 'monthly', phone: '9876543210' })).s, 503);
});

test('Plus is granted once, only after Cashfree reports the full amount paid', async () => {
  setPaid(true);
  assert.equal((await call('GET', '/billing/plan')).b.offered, true);
  assert.equal((await call('POST', '/billing/start', { plan: 'free', phone: '9876543210' })).s, 400);
  assert.equal((await call('POST', '/billing/start', { plan: 'monthly' })).s, 400);
  const start = await call('POST', '/billing/start', { plan: 'monthly', phone: '+91 98765 43210', amount: 1 });
  assert.equal(start.s, 200);
  const link = [...links.values()][0];
  assert.equal(link.order_amount, 49);
  // The app is sent to our own checkout page, which carries the session to Cashfree.
  assert.match(start.b.url, new RegExp(`/pay/${link.order_id}$`));
  const html = await (await fetch(`${U}/pay/${link.order_id}`)).text();
  assert.ok(html.includes(`session_${link.order_id}`) && html.includes('sdk.cashfree.com'));
  assert.equal((await fetch(`${U}/pay/pd_${'0'.repeat(24)}`)).status, 404);
  assert.equal((await call('POST', '/billing/check')).b.premiumUntil, null);
  Object.assign(link, { order_status: 'PAID', order_amount: 1 });
  assert.equal((await call('POST', '/billing/check')).b.premiumUntil, null);
  link.order_amount = 49;
  const paid = (await call('POST', '/billing/check')).b.premiumUntil;
  assert.ok(paid > Date.now() + 27 * 86_400_000);
  assert.equal((await call('POST', '/billing/check')).b.premiumUntil, paid);
});

test('a plan that has run out is reported as expired, and can be bought again', async () => {
  const ended = Date.now() - 86_400_000;
  const db = new DatabaseSync(DB); db.prepare('UPDATE payments SET ends_at = ? WHERE paid_at IS NOT NULL').run(ended); db.close();
  const plan = (await call('GET', '/billing/plan')).b;
  assert.equal(plan.premiumUntil, null);
  assert.equal(plan.expiredAt, ended);
  assert.equal((await call('POST', '/billing/start', { plan: 'yearly', phone: '9876543210' })).s, 200);
});

test('a price changed in the admin panel is what the app shows and what is charged', async () => {
  const db = new DatabaseSync(DB); db.prepare("INSERT OR REPLACE INTO app_config VALUES ('plusMonthlyPrice', '79')").run(); db.close();
  assert.equal((await call('GET', '/billing/plan')).b.plans.find((p) => p.id === 'monthly').amount, 79);
  const before = links.size;
  assert.equal((await call('POST', '/billing/start', { plan: 'monthly', phone: '9876543210' })).s, 200);
  assert.equal([...links.values()][before].order_amount, 79);
});
