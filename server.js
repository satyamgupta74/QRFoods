require('dotenv').config();
const QR = require('qrcode');
const express = require('express'), http = require('http'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const db = require('mysql2/promise').createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: +(process.env.DB_PORT || 3306),

    
    connectionLimit: 3,

    ssl: process.env.DB_SSL === 'true'
        ? (process.env.DB_CA
            ? { ca: process.env.DB_CA.replace(/\\n/g, '\n') }
            : {})
        : undefined,

    allowPublicKeyRetrieval: true
});
const { STAFF_PIN, PORT = 3000, TABLES = 10 } = process.env;
if (!STAFF_PIN) throw new Error('Set STAFF_PIN in .env');

const app = express(), server = http.createServer(app), wss = new WebSocketServer({ server });
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf.toString(); } }), express.static(require('path').join(__dirname, 'public')));

// Sockets only say "something changed"; clients then re-read over the API.
wss.on('connection', ws => ws.on('message', m => {
  const s = String(m);
  if (s === 'staff:' + STAFF_PIN) ws.staff = true; else ws.token = s;
}));
const notify = token => wss.clients.forEach(c => (c.staff || c.token === token) && c.send('refresh'));
const run = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'Server error' }); });
const q = async (sql, args) => (await db.query(sql, args))[0];

const guest = fn => run(async (req, res) => {
  const [s] = await q('SELECT * FROM sessions WHERE token=? AND closed=0', [req.get('x-token') || '']);
  if (!s) return res.status(401).json({ error: 'Session ended. Please start again.' });
  await fn(req, res, s);
});
const staff = fn => run(async (req, res) =>
  req.get('x-pin') === STAFF_PIN ? fn(req, res) : res.status(401).json({ error: 'Wrong PIN' }));

async function withItems(orders) {
  for (const o of orders) o.items = await q('SELECT name,price,qty FROM order_items WHERE order_id=?', [o.id]);
  return orders;
}

app.get('/api/menu', run(async (req, res) =>
  res.json({ tables: +TABLES, items: await q('SELECT * FROM menu_items WHERE available=1 ORDER BY id') })));

app.post('/api/session', run(async (req, res) => {
  const table = Number(req.body.table), phone = String(req.body.phone || '');
  if (!Number.isInteger(table) || table < 1 || table > TABLES || !/^[6-9]\d{9}$/.test(phone))
    return res.status(400).json({ error: 'Choose a table and enter a 10-digit mobile number' });
  const token = crypto.randomUUID();
  await q('INSERT INTO sessions(token,table_no,phone) VALUES(?,?,?)', [token, table, phone]);
  res.json({ token, table });
}));

app.post('/api/orders', guest(async (req, res, s) => {
  const cart = Array.isArray(req.body.items) ? req.body.items : [];
  if (!cart.length || cart.length > 50 || cart.some(i => !i || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 20))
    return res.status(400).json({ error: 'Check your quantities (1 to 20 per item)' });
  const menu = await q('SELECT * FROM menu_items WHERE available=1 AND id IN (?)', [cart.map(i => i.id)]);
  const lines = cart.map(i => ({ ...menu.find(m => m.id === i.id), qty: i.qty }));
  if (lines.some(l => !l.name)) return res.status(400).json({ error: 'An item is no longer available' });
  let orderId;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query('INSERT INTO orders(session_id,note) VALUES(?,?)', [s.id, String(req.body.note || '').slice(0, 255)]);
    await conn.query('INSERT INTO order_items VALUES ?', [lines.map(l => [r.insertId, l.name, l.price, l.qty])]);
    await conn.commit();
    orderId = r.insertId;
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  notify(s.token); res.json({ ok: true, id: orderId });
}));

// Cashfree Payment Gateway (switched off until the keys are filled in .env)
const E = process.env;
const cashfreeOn = !!(E.CASHFREE_CLIENT_ID && E.CASHFREE_CLIENT_SECRET);
const cfMode = E.CASHFREE_ENV === 'production' ? 'production' : 'sandbox';
const cfUrl = cfMode === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
async function cf(path, body) {
  const r = await fetch(cfUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json', 'x-api-version': '2025-01-01',
      'x-client-id': E.CASHFREE_CLIENT_ID, 'x-client-secret': E.CASHFREE_CLIENT_SECRET
    },
    body: body && JSON.stringify(body)
  });
  const data = await r.json();
  if (!r.ok) throw new Error('Cashfree ' + r.status + ': ' + data.message);
  return data;
}
// Ask Cashfree for the latest attempt's status; returns true once paid
async function syncPayment(id) {
  const [row] = await q('SELECT pg_id FROM orders WHERE id=?', [id]);
  if (!row?.pg_id?.startsWith('QR-')) return false;
  const { order_status } = await cf(`/orders/${row.pg_id}`);
  if (order_status !== 'PAID') return false;
  await q('UPDATE orders SET paid=1 WHERE id=?', [id]);
  return true;
}

// Payment details for one of this guest's orders
const findOrder = async (id, s) => (await q(`SELECT o.id,o.paid,o.pay_method,SUM(i.price*i.qty) total FROM orders o
  JOIN order_items i ON i.order_id=o.id WHERE o.id=? AND o.session_id=? GROUP BY o.id`, [id, s.id]))[0];

app.get('/api/payment/:id', guest(async (req, res, s) => {
  const o = await findOrder(req.params.id, s);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (cashfreeOn && !o.paid) {
    try { if (await syncPayment(o.id)) { o.paid = 1; notify(s.token); } }
    catch (e) { console.error(e.message); }
  }
  const { UPI_ID, UPI_NAME = 'Restaurant' } = process.env;
  const link = UPI_ID && `upi://pay?pa=${encodeURIComponent(UPI_ID).replace('%40', '@')}&pn=${encodeURIComponent(UPI_NAME)}&am=${Number(o.total).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Order ' + o.id)}`;
  res.json({ ...o, cashfree: cashfreeOn, total: Number(o.total), upi: link ? { id: UPI_ID, link, qr: await QR.toDataURL(link, { width: 260 }) } : null });
}));

app.post('/api/pay', guest(async (req, res, s) => {
  const { id, method } = req.body;
  if (!['counter', 'upi'].includes(method)) return res.status(400).json({ error: 'Choose a payment option' });
  const o = await findOrder(id, s);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!o.paid) await q('UPDATE orders SET pay_method=? WHERE id=?', [method, o.id]);
  notify(s.token); res.json({ ok: true });
}));

app.post('/api/cashfree/pay', guest(async (req, res, s) => {
  if (!cashfreeOn) return res.status(400).json({ error: 'Online payment is not set up' });
  const o = await findOrder(req.body.id, s);
  if (!o || o.paid) return res.status(400).json({ error: 'Nothing to pay' });
  // don't charge twice if an earlier attempt already went through
  if (await syncPayment(o.id)) { notify(s.token); return res.status(400).json({ error: 'Already paid. Refresh this page.' }); }
  const pgId = `QR-${o.id}-${Date.now()}`;
  const data = await cf('/orders', {
    order_id: pgId, order_amount: Number(Number(o.total).toFixed(2)), order_currency: 'INR',
    customer_details: { customer_id: `session_${s.id}`, customer_phone: s.phone },
    order_meta: {
      return_url: `${E.BASE_URL}/payment.html?order=${o.id}&back=1`,
      // webhooks need a public https address, so skipped on localhost / LAN
      ...(E.BASE_URL?.startsWith('https://') && { notify_url: `${E.BASE_URL}/api/cashfree/webhook` })
    }
  });
  await q('UPDATE orders SET pg_id=?, pay_method=? WHERE id=?', [pgId, 'upi', o.id]);
  res.json({ sessionId: data.payment_session_id, mode: cfMode });
}));

app.post('/api/cashfree/webhook', run(async (req, res) => {
  const expected = crypto.createHmac('sha256', E.CASHFREE_CLIENT_SECRET || '')
    .update((req.get('x-webhook-timestamp') || '') + (req.rawBody || '')).digest('base64');
  if (!cashfreeOn || req.get('x-webhook-signature') !== expected) return res.sendStatus(401);
  const { type, data } = req.body;
  if (type === 'PAYMENT_SUCCESS_WEBHOOK' && data?.payment?.payment_status === 'SUCCESS') {
    const id = Number(String(data.order.order_id).split('-')[1]);
    await q('UPDATE orders SET paid=1 WHERE id=?', [id]);
    const [s] = await q('SELECT token FROM sessions s JOIN orders o ON o.session_id=s.id WHERE o.id=?', [id]);
    notify(s?.token);
  }
  res.sendStatus(200);
}));

app.get('/api/orders', guest(async (req, res, s) =>
  res.json(await withItems(await q('SELECT * FROM orders WHERE session_id=? ORDER BY id DESC', [s.id])))));

app.post('/api/requests', guest(async (req, res, s) => {
  const type = req.body.type === 'bill' ? 'bill' : 'waiter';
  const [open] = await q('SELECT id FROM requests WHERE session_id=? AND type=? AND done=0', [s.id, type]);
  if (!open) await q('INSERT INTO requests(session_id,type) VALUES(?,?)', [s.id, type]);
  notify(s.token); res.json({ ok: true });
}));

app.get('/api/staff', staff(async (req, res) => res.json({
  orders: await withItems(await q(`SELECT o.*,s.table_no,s.phone FROM orders o JOIN sessions s ON s.id=o.session_id WHERE s.closed=0 ORDER BY o.id`)),
  requests: await q(`SELECT r.*,s.table_no FROM requests r JOIN sessions s ON s.id=r.session_id WHERE r.done=0 AND s.closed=0`)
})));

app.post('/api/staff/status', staff(async (req, res) => {
  const { id, status } = req.body;
  if (!['Preparing', 'Ready', 'Served'].includes(status)) return res.status(400).json({ error: 'Bad status' });
  await q('UPDATE orders SET status=? WHERE id=?', [status, id]);
  const [s] = await q('SELECT token FROM sessions s JOIN orders o ON o.session_id=s.id WHERE o.id=?', [id]);
  notify(s?.token); res.json({ ok: true });
}));

app.post('/api/staff/paid', staff(async (req, res) => {
  await q('UPDATE orders SET paid=1 WHERE id=?', [req.body.id]);
  const [s] = await q('SELECT token FROM sessions s JOIN orders o ON o.session_id=s.id WHERE o.id=?', [req.body.id]);
  notify(s?.token); res.json({ ok: true });
}));

app.post('/api/staff/done', staff(async (req, res) => {
  const [r] = await q('SELECT r.*,s.token FROM requests r JOIN sessions s ON s.id=r.session_id WHERE r.id=?', [req.body.id]);
  if (!r) return res.status(404).json({ error: 'Not found' });
  await q('UPDATE requests SET done=1 WHERE id=?', [r.id]);
  if (r.type === 'bill') await q('UPDATE sessions SET closed=1 WHERE id=?', [r.session_id]); // paid
  if (r.type === 'bill') await q('UPDATE orders SET paid=1 WHERE session_id=?', [r.session_id]);
  notify(r.token); res.json({ ok: true });
}));

// Vercel uses the exported server; elsewhere we listen ourselves
if (!process.env.VERCEL) server.listen(PORT, () => console.log('Running on port ' + PORT));
module.exports = server;
