// Security regressions and endpoint coverage against the real built server, a temp DB and a fake Cashfree.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'paisa-sec-'));
const DB = join(dir, 't.db');
const PORT = 23000 + Math.floor(Math.random() * 500);
const ADMIN_PW = 'admin-test-password-1';
const links = new Map();
let fake, proc, logs = '';

before(async () => {
  fake = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const id = req.url.split('/').pop();
    if (req.method === 'POST') { const b = JSON.parse(raw); links.set(b.link_id, { ...b, link_status: 'ACTIVE', link_amount_paid: 0 }); return res.end(JSON.stringify({ link_url: `https://pay.test/${b.link_id}` })); }
    const link = links.get(id);
    if (!link || link.broken) { res.statusCode = 500; return res.end('{}'); }
    res.end(JSON.stringify(link));
  });
  await new Promise((r) => fake.listen(0, r));
  proc = spawn('node', ['dist/server.mjs'], {
    env: { PATH: process.env.PATH, PORT: String(PORT), DB_PATH: DB, ADMIN_PASSWORD: ADMIN_PW, NODE_NO_WARNINGS: '1', AUTH_RATE_LIMIT: '5', OTP_IP_LIMIT: '3', MAX_USER_TXNS: '40',
      CASHFREE_APP_ID: 'x', CASHFREE_SECRET_KEY: 'y', CASHFREE_BASE: `http://127.0.0.1:${fake.address().port}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (d) => { logs += d; }); proc.stderr.on('data', (d) => { logs += d; });
  for (let i = 0; i < 50; i++) { try { if ((await call('GET', '/health')).s === 200) return; } catch { /* not up yet */ } await sleep(100); }
  throw new Error('server did not start: ' + logs);
});
after(() => { proc?.kill(); fake?.close(); rmSync(dir, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ipSeq = 0;
const nextIp = () => `10.${(++ipSeq >> 8) & 255}.${ipSeq & 255}.1`; // a fresh client per call, unless a test pins one
/** Raw http: the path is sent exactly as written (fetch would tidy it up first). */
function call(method, path, body, headers = {}) {
  const data = body === undefined || body === null ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': nextIp(), ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let text = ''; res.on('data', (c) => { text += c; });
      res.on('end', () => { let b = {}; try { b = JSON.parse(text); } catch { /* not JSON */ } resolve({ s: res.statusCode, b, text, h: res.headers }); });
    });
    req.on('error', reject);
    req.end(data);
  });
}
const auth = (t) => ({ Authorization: 'Bearer ' + t });
const codeFor = (email) => [...logs.matchAll(/code for (\S+): (\d{6})/g)].filter((m) => m[1] === email).pop()?.[2];
const sql = (fn) => { const db = new DatabaseSync(DB); try { db.exec('PRAGMA busy_timeout = 2000'); return fn(db); } finally { db.close(); } };

async function adminLogin() {
  const r = await call('POST', '/admin/api/login', { password: ADMIN_PW });
  assert.equal(r.s, 200);
  return { Cookie: r.h['set-cookie'][0].split(';')[0], 'X-Admin': '1' };
}
let A;
async function makeUser(email, phone) {
  A ??= await adminLogin();
  const made = await call('POST', '/admin/api/users', { name: 'Test User', email, password: 'password1' }, A);
  assert.equal(made.s, 201, made.text);
  const l = await call('POST', '/auth/login', { contact: email, password: 'password1' });
  assert.equal(l.s, 200, l.text);
  if (phone) assert.equal((await call('PATCH', '/me', { phone }, auth(l.b.token))).s, 200);
  return { id: l.b.user.id, token: l.b.token, email };
}
const txn = (id, extra = {}) => ({ id, dayKey: '2026-12-01', occurredAt: '2026-12-01T10:00:00.000Z', fingerprint: 'fp-' + id, amountPaise: 5000, direction: 'debit', status: 'confirmed', kind: 'normal', paymentApp: 'gpay', merchant: 'Shop', categoryId: 'food', ...extra });

test('public endpoints answer, with security headers and no CORS grant', async () => {
  for (const p of ['/', '/health', '/config', '/privacy', '/delete-account']) {
    const r = await call('GET', p, undefined, { Origin: 'https://evil.example' });
    assert.equal(r.s, 200, p);
    assert.equal(r.h['x-content-type-options'], 'nosniff', p);
    assert.equal(r.h['access-control-allow-origin'], undefined, p);
  }
  assert.equal((await call('GET', '/nope')).s, 404);
});

test('every signed-in endpoint refuses a missing or made-up token', async () => {
  const routes = ['POST /feedback', 'POST /me/logout-all', 'POST /auth/logout', 'GET /me', 'PATCH /me', 'POST /me/email/start', 'POST /me/email/verify', 'POST /me/password',
    'PUT /me/avatar', 'DELETE /me/avatar', 'DELETE /me', 'POST /transactions/sync', 'GET /transactions', 'GET /summary/daily', 'GET /billing/plan', 'POST /billing/check', 'POST /billing/start'];
  for (const route of routes) {
    const [m, p] = route.split(' ');
    assert.equal((await call(m, p)).s, 401, route);
    assert.equal((await call(m, p, undefined, auth('made-up'))).s, 401, route);
  }
});

test('every admin endpoint needs the admin cookie, and writes need the CSRF header', async () => {
  const id = '00000000-0000-0000-0000-000000000000';
  const routes = ['GET /session', 'GET /stats', 'GET /users', 'GET /users.csv', 'POST /users', `GET /users/${id}`, `PATCH /users/${id}`, `DELETE /users/${id}`,
    `POST /users/${id}/suspend`, `POST /users/${id}/unsuspend`, `POST /users/${id}/logout`, `POST /users/${id}/reset-password`, `DELETE /users/${id}/transactions`,
    'GET /transactions', `DELETE /transactions/${id}/x`, 'GET /feedback', 'PATCH /feedback/1', 'DELETE /feedback/1', 'GET /sessions', 'DELETE /sessions/000000000000',
    'GET /designs', 'GET /festivals', 'GET /config', 'PUT /config', 'GET /audit', 'POST /logout'];
  const { Cookie } = await adminLogin();
  for (const route of routes) {
    const [m, p] = route.split(' ');
    assert.equal((await call(m, '/admin/api' + p)).s, 401, route);
    if (m !== 'GET') assert.equal((await call(m, '/admin/api' + p, undefined, { Cookie })).s, 403, route);
  }
});

test('admin paths cannot be disguised to slip past the proxy rule', async () => {
  for (const p of ['//x/admin/api/login', '/x\\..\\admin/api/login', '/x/../admin/api/login', '/%2e%2e/admin/api/login', '/\\x/admin/api/login']) {
    assert.equal((await call('POST', p, { password: ADMIN_PW })).s, 400, p);
  }
  assert.equal((await call('GET', '//[')).s, 400);
});

test('admin lockout holds against concurrent slow requests', async () => {
  const slow = () => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: '/admin/api/login', headers: { 'X-Forwarded-For': '203.0.113.9' } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.write('{"password":');
    setTimeout(() => req.end('"wrong-guess-here"}'), 250);
  });
  const got = await Promise.all(Array.from({ length: 30 }, slow));
  assert.equal(got.filter((s) => s === 401).length, 5);
  assert.equal(got.filter((s) => s === 429).length, 25);
});

test('rate limits key on the address the proxy wrote, not one the client claims', async () => {
  const got = [];
  for (let i = 0; i < 7; i++) got.push((await call('POST', '/auth/login', { contact: `n${i}@example.com`, password: 'x' }, { 'X-Forwarded-For': `1.1.1.${i}, 198.51.100.7` })).s);
  assert.deepEqual(got, [401, 401, 401, 401, 401, 429, 429]);
});

test('one network cannot send unlimited code emails', async () => {
  const got = [];
  for (let i = 0; i < 5; i++) got.push((await call('POST', '/auth/register/start', { name: 'Bulk Mail', email: `bulk${i}@example.com`, password: 'password1' }, { 'X-Forwarded-For': '198.51.100.8' })).s);
  assert.deepEqual(got, [200, 200, 200, 429, 429]);
});

test('hyphenated emails keep their hyphens; accounts stored without them still log in', async () => {
  const email = 'jean-luc@my-co.com';
  assert.equal((await call('POST', '/auth/register/start', { name: 'Jean Luc', email, password: 'password1' })).s, 200);
  assert.equal(codeFor('jeanluc@myco.com'), undefined); // never mailed to a different address
  const ok = await call('POST', '/auth/register/verify', { email, otp: codeFor(email) });
  assert.equal(ok.s, 201); assert.equal(ok.b.user.email, email);
  assert.equal((await call('POST', '/auth/login', { contact: email, password: 'password1' })).s, 200);
  await makeUser('oldstyle@example.com');
  assert.equal((await call('POST', '/auth/login', { contact: 'old-style@example.com', password: 'password1' })).s, 200);
});

test('login lockout follows the account across email and phone spellings', async () => {
  await makeUser('locky@example.com', '9812345678');
  const ids = ['locky@example.com', '9812345678', '+91 9812345678', '919812345678', 'LOCKY@example.com'];
  for (let i = 0; i < 8; i++) assert.equal((await call('POST', '/auth/login', { contact: ids[i % ids.length], password: 'wrong' })).s, 401);
  for (const contact of ids) assert.equal((await call('POST', '/auth/login', { contact, password: 'password1' })).s, 429, contact);
});

test('forgot password answers the same for known and unknown addresses, including repeats', async () => {
  await makeUser('known@example.com');
  const shape = async (email) => { const out = []; for (let i = 0; i < 2; i++) { const r = await call('POST', '/auth/forgot', { email }); out.push([r.s, r.b.error ?? 'ok']); } return out; };
  const known = await shape('known@example.com');
  assert.deepEqual(known, await shape('stranger@example.com'));
  assert.deepEqual(known.map((x) => x[0]), [200, 429]);
  assert.match(codeFor('known@example.com'), /^\d{6}$/);
});

test('wrong codes are capped per day, even across re-sent codes', async () => {
  const email = 'guess@example.com';
  await call('POST', '/auth/register/start', { name: 'Guess Er', email, password: 'password1' });
  const verify = (otp) => call('POST', '/auth/register/verify', { email, otp });
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < 5; i++) assert.equal((await verify('000000')).s, 400, `round ${round} try ${i}`);
    sql((db) => db.prepare('UPDATE otps SET sent_at = 0').run()); // skip the resend cooldown
    assert.equal((await call('POST', '/auth/register/resend', { email })).s, 200);
  }
  await sleep(50);
  const r = await verify(codeFor(email));
  assert.equal(r.s, 429); assert.match(r.b.error, /tomorrow/);
});

test('changing the password signs out the other devices but not this one', async () => {
  const u = await makeUser('devices@example.com');
  const other = (await call('POST', '/auth/login', { contact: u.email, password: 'password1' })).b.token;
  assert.equal((await call('POST', '/me/password', { current: 'password1', next: 'password22' }, auth(u.token))).s, 200);
  assert.equal((await call('GET', '/me', undefined, auth(u.token))).s, 200);
  assert.equal((await call('GET', '/me', undefined, auth(other))).s, 401);
});

test('bad bodies are rejected cleanly and large ones only where needed', async () => {
  for (const body of ['null', '[]', '"x"', '5', '{oops']) assert.equal((await call('POST', '/auth/login', body)).s, 400, body);
  const big = { contact: 'a@example.com', password: 'x', pad: 'x'.repeat(100_000) };
  assert.equal((await call('POST', '/auth/login', big)).s, 413);
  const u = await makeUser('big@example.com');
  assert.equal((await call('POST', '/feedback', { message: 'x'.repeat(100_000) }, auth(u.token))).s, 413);
  const many = Array.from({ length: 10 }, (_, i) => txn('big' + i, { narration: 'n'.repeat(20_000) }));
  assert.equal((await call('POST', '/transactions/sync', { transactions: many }, auth(u.token))).s, 200);
  assert.equal((await call('POST', '/transactions/sync', { transactions: [], pad: 'x'.repeat(5 * 1024 * 1024) }, auth(u.token))).s, 413);
});

test('one user cannot read, overwrite or delete another user’s transactions', async () => {
  const a = await makeUser('alice@example.com'), b = await makeUser('bob@example.com');
  await call('POST', '/transactions/sync', { transactions: [txn('same')] }, auth(a.token));
  assert.equal((await call('GET', '/transactions', undefined, auth(b.token))).b.total, 0);
  await call('POST', '/transactions/sync', { transactions: [txn('same', { amountPaise: 1 })], deleteIds: [] }, auth(b.token));
  await call('POST', '/transactions/sync', { deleteIds: ['same'] }, auth(b.token));
  const mine = await call('GET', '/transactions', undefined, auth(a.token));
  assert.equal(mine.b.total, 1); assert.equal(mine.b.transactions[0].amountPaise, 5000);
});

test('a deleted transaction cannot be uploaded back by another phone', async () => {
  const u = await makeUser('twophones@example.com');
  await call('POST', '/transactions/sync', { transactions: [txn('gone'), txn('kept')] }, auth(u.token));
  await call('POST', '/transactions/sync', { deleteIds: ['gone'] }, auth(u.token));
  assert.equal((await call('POST', '/transactions/sync', { transactions: [txn('gone'), txn('kept')] }, auth(u.token))).s, 200);
  const list = await call('GET', '/transactions', undefined, auth(u.token));
  assert.deepEqual(list.b.transactions.map((t) => t.id), ['kept']);
});

test('list paging and the daily summary', async () => {
  const u = await makeUser('pages@example.com');
  const list = [txn('p1'), txn('p2', { dayKey: '2026-12-02', occurredAt: '2026-12-02T10:00:00.000Z' }), txn('p3', { dayKey: '2026-12-02', occurredAt: '2026-12-02T11:00:00.000Z', direction: 'credit', amountPaise: 900 })];
  assert.equal((await call('POST', '/transactions/sync', { transactions: list }, auth(u.token))).s, 200);
  const get = async (q) => (await call('GET', '/transactions' + q, undefined, auth(u.token))).b.transactions.map((t) => t.id);
  assert.deepEqual(await get('?limit=20000'), ['p3', 'p2', 'p1']);
  assert.deepEqual(await get('?limit=1&offset=1'), ['p2']);
  assert.deepEqual(await get('?limit=abc&offset=-5'), ['p3', 'p2', 'p1']);
  assert.deepEqual(await get('?from=2026-12-02&to=2026-12-02'), ['p3', 'p2']);
  assert.deepEqual(await get(`?from=${encodeURIComponent("' OR 1=1 --")}&to=0`), []);
  const days = (await call('GET', '/summary/daily', undefined, auth(u.token))).b.days;
  assert.deepEqual(days.map((d) => [d.dayKey, d.debitPaise, d.creditPaise, d.count]), [['2026-12-02', 5000, 900, 2], ['2026-12-01', 5000, 0, 1]]);
});

test('nested or oversized data cannot break admin reports or fill the disk', async () => {
  const u = await makeUser('hostile@example.com');
  let deep = 1; for (let i = 0; i < 1500; i++) deep = [deep];
  assert.equal((await call('POST', '/transactions/sync', { transactions: [txn('deep', { extra: deep })] }, auth(u.token))).s, 400);
  // ordinary nesting, as the app sends it, is fine
  assert.equal((await call('POST', '/transactions/sync', { transactions: [txn('ok', { originals: [{ source: 'manual', payload: { a: { b: 1 } } }] })] }, auth(u.token))).s, 200);
  const huge = [1, 2, 3].map((i) => txn('huge' + i, { amountPaise: Number.MAX_SAFE_INTEGER }));
  assert.equal((await call('POST', '/transactions/sync', { transactions: huge }, auth(u.token))).s, 200);
  assert.equal((await call('GET', '/admin/api/stats', undefined, A)).s, 200);
  assert.equal((await call('GET', '/admin/api/users/' + u.id, undefined, A)).s, 200);
  const over = Array.from({ length: 41 }, (_, i) => txn('n' + i));
  assert.equal((await call('POST', '/transactions/sync', { transactions: over }, auth(u.token))).s, 413);
  assert.equal((await call('GET', '/transactions', undefined, auth(u.token))).b.total, 4); // nothing from the refused batch
});

test('admin: users, transactions, sessions, settings and audit all work', async () => {
  A ??= await adminLogin();
  const u = await makeUser('managed@example.com'), v = await makeUser('neighbour@example.com', '9700000001');
  await call('POST', '/transactions/sync', { transactions: [txn('m1'), txn('m2')] }, auth(u.token));
  const get = (p) => call('GET', '/admin/api' + p, undefined, A);
  const post = (p, body) => call('POST', '/admin/api' + p, body, A);

  for (const p of ['/session', '/stats', '/users?search=managed&status=active', '/sessions', '/designs', '/festivals', '/config', '/audit', '/transactions?search=Shop&direction=debit&status=confirmed&from=2026-01-01&to=2027-01-01']) {
    assert.equal((await get(p)).s, 200, p);
  }
  assert.equal((await get('/users?search=' + encodeURIComponent("%' OR 1=1 --"))).b.total, 0);
  assert.equal((await get('/users/' + u.id)).b.totals.debitPaise, 10_000);

  await call('PATCH', '/me', { name: '=HYPERLINK("http://evil")' }, auth(u.token));
  const csv = await get('/users.csv');
  assert.equal(csv.h['x-content-type-options'], 'nosniff');
  assert.ok(csv.text.includes(`"'=HYPERLINK(""http://evil"")"`));

  const patch = (body) => call('PATCH', '/admin/api/users/' + u.id, body, A);
  assert.equal((await patch({ name: 'Managed One' })).s, 200);
  assert.equal((await patch({ contact: 'neighbour@example.com' })).s, 409);
  assert.equal((await patch({ contact: '9700000001' })).s, 409); // another user's phone: was a 500
  assert.equal((await patch({ contact: 'x' })).s, 400);

  assert.equal((await call('DELETE', `/admin/api/transactions/${u.id}/%E0%A4%A`, undefined, A)).s, 400);
  assert.equal((await call('DELETE', `/admin/api/transactions/${u.id}/m1`, undefined, A)).s, 200);
  assert.equal((await call('DELETE', `/admin/api/users/${u.id}/transactions`, undefined, A)).b.deleted, 1);

  assert.equal((await post(`/users/${u.id}/suspend`)).s, 200);
  assert.equal((await call('GET', '/me', undefined, auth(u.token))).s, 401);
  assert.equal((await call('POST', '/auth/login', { contact: u.email, password: 'password1' })).s, 403);
  assert.equal((await post(`/users/${u.id}/unsuspend`)).s, 200);
  assert.equal((await post(`/users/${u.id}/logout`)).s, 200);
  const reset = await post(`/users/${u.id}/reset-password`, {});
  assert.equal(reset.s, 200);
  const t = (await call('POST', '/auth/login', { contact: u.email, password: reset.b.password })).b.token;
  assert.ok(t);
  const session = (await get('/users/' + u.id)).b.sessions[0].id;
  assert.equal((await call('DELETE', '/admin/api/sessions/' + session, undefined, A)).b.revoked, 1);
  assert.equal((await call('GET', '/me', undefined, auth(t))).s, 401);

  assert.equal((await call('PUT', '/admin/api/config', { nope: true }, A)).s, 400);
  assert.equal((await call('PUT', '/admin/api/config', { syncEnabled: 'yes' }, A)).s, 400);
  assert.equal((await call('PUT', '/admin/api/config', { syncEnabled: false }, A)).s, 200);
  assert.equal((await call('POST', '/transactions/sync', { transactions: [] }, auth(v.token))).s, 503);
  await call('PUT', '/admin/api/config', { syncEnabled: true, maintenanceMode: true }, A);
  assert.equal((await call('POST', '/auth/login', { contact: v.email, password: 'password1' })).s, 503);
  await call('PUT', '/admin/api/config', { maintenanceMode: false }, A);

  assert.equal((await call('DELETE', '/admin/api/users/' + u.id, undefined, A)).s, 200);
  assert.equal((await get('/users/' + u.id)).s, 404);
  const page = await call('GET', '/admin');
  assert.match(page.h['content-security-policy'], /script-src 'nonce-/);
  const out = await post('/logout');
  assert.equal(out.s, 200);
  assert.equal((await get('/session')).s, 401);
  A = undefined;
});

test('payments: no crash on odd input, no paid link forgotten, dead links dropped', async () => {
  sql((db) => db.prepare("INSERT OR REPLACE INTO app_config VALUES ('paidPlans', 'true')").run());
  const u = await makeUser('payer@example.com'), other = await makeUser('other-payer@example.com');
  const start = (body) => call('POST', '/billing/start', { phone: '9876543210', ...body }, auth(u.token));
  assert.equal((await start({ plan: ['monthly'] })).s, 400);
  assert.equal((await start({ plan: '__proto__' })).s, 400);
  assert.equal((await call('GET', '/billing/nothing', undefined, auth(u.token))).s, 404);

  const made = [];
  for (let i = 0; i < 10; i++) { const r = await start({ plan: 'monthly' }); assert.equal(r.s, 200); made.push(r.b.url.split('/').pop()); }
  assert.equal((await start({ plan: 'monthly' })).s, 429); // daily cap on new links
  const check = async () => (await call('POST', '/billing/check', undefined, auth(u.token))).b.premiumUntil;

  // The oldest of ten links is paid, seen after the newer ones, and after more than a week.
  sql((db) => db.prepare('UPDATE payments SET created_at = created_at - ?').run(20 * 86_400_000));
  Object.assign(links.get(made[0]), { link_status: 'PAID', link_amount_paid: 49 });
  links.get(made[9]).broken = true;               // one failing lookup must not hide the rest
  links.get(made[8]).link_status = 'EXPIRED';
  let until = null;
  for (let i = 0; i < 3 && !until; i++) until = await check();
  assert.ok(until > Date.now());
  assert.equal(sql((db) => db.prepare('SELECT closed FROM payments WHERE link_id = ?').get(made[8]).closed), 1);
  assert.equal((await call('GET', '/billing/plan', undefined, auth(other.token))).b.premiumUntil, null);
});
