let items = [], cart = {}, category, session = JSON.parse(sessionStorage.getItem('qr') || 'null');
const auth = () => ({ 'x-token': session.token });
const fail = e => { alert(e.message); if (e.status === 401) { sessionStorage.removeItem('qr'); location.reload(); } };

const icons = { Burger: '🍔', Pizza: '🍕', Coffee: '☕', Drinks: '🥤', Desserts: '🍰', Starters: '🍢', 'Main Course': '🍛', Breads: '🫓', Pasta: '🍝', Snacks: '🍟' };
let bill = '';
category = 'All items';

async function init() {
  const data = await api('/api/menu'); items = data.items;
  for (let t = 1; t <= data.tables; t++) $('table').add(new Option('Table ' + t, t));
  const t = session?.table || +new URLSearchParams(location.search).get('table');
  if (t >= 1 && t <= data.tables) $('table').value = t;
  renderMenu(); renderCart();
  if (session) start();
}
function start() {
  $('table').value = session.table; $('name').value = session.name || ''; $('phone').value = session.phone || '';
  ['table', 'name', 'phone'].forEach(id => $(id).disabled = true);
  live(session.token, loadOrders);
}
async function ensureSession() {
  if (session) return true;
  if (!$('who').reportValidity()) return false;
  const who = { table: +$('table').value, name: $('name').value, phone: $('phone').value };
  session = { ...who, ...await api('/api/session', who) };
  sessionStorage.setItem('qr', JSON.stringify(session)); start(); return true;
}
$('who').onsubmit = e => e.preventDefault();
$('search').oninput = renderMenu;
$('refresh').onclick = async () => { try { items = (await api('/api/menu')).items; cart = {}; renderMenu(); renderCart(); } catch (e) { fail(e); } };
$('theme').onclick = () => { const d = document.documentElement; d.dataset.bsTheme = d.dataset.bsTheme === 'dark' ? 'light' : 'dark'; };
$('wa').onclick = () => window.open(`https://wa.me/91${session.phone}?text=${encodeURIComponent(bill)}`, '_blank');

let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').classList.remove('d-none');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('d-none'), 1500);
}

function renderMenu() {
  const text = $('search').value.trim().toLowerCase();
  $('cats').innerHTML = ['All items', ...new Set(items.map(i => i.category))].map(c =>
    `<button class="btn ${c === category ? 'btn-y' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  $('catName').textContent = category;
  $('menu').innerHTML = items.filter(i => (category === 'All items' || i.category === category) && i.name.toLowerCase().includes(text)).map(i =>
    `<div class="food"><div class="pic">${icons[i.category] || '🍽️'}</div><div class="mt-2">${esc(i.name)}</div><small class="text-secondary">${esc(i.category)}</small>
     <div class="price mt-auto">₹${i.price}</div><button class="btn btn-y btn-sm mt-1" data-id="${i.id}" data-d="1">+ Add</button></div>`).join('') || '<p>No items found.</p>';
}
function renderCart() {
  let total = 0, n = 0;
  $('cart').innerHTML = Object.entries(cart).map(([id, qty]) => {
    const i = items.find(x => x.id == id); total += i.price * qty; n += qty;
    return `<div class="d-flex justify-content-between mb-2"><span>${esc(i.name)}</span><span class="text-nowrap">
      <button class="btn btn-sm btn-outline-secondary" data-id="${id}" data-d="-1" aria-label="Less">−</button> ${qty}
      <button class="btn btn-sm btn-outline-secondary" data-id="${id}" data-d="1" aria-label="More">+</button> ₹${(i.price * qty).toFixed(2)}</span></div>`;
  }).join('') || '<p class="text-secondary text-center">No items added yet.</p>';
  $('cart').innerHTML += `<div class="d-flex justify-content-between border-top pt-2 fs-5 fw-bold"><span>Total</span><span>₹${total.toFixed(2)}</span></div>`;
  $('count').textContent = n + ' items';
  $('place').disabled = !total;
  $('jump').classList.toggle('d-none', !total);
}
async function loadOrders() {
  try {
    const orders = await api('/api/orders', null, auth()); let sum = 0; const lines = [];
    $('status').innerHTML = orders.map(o => {
      o.items.forEach(i => { sum += i.price * i.qty; lines.push(`${i.qty} x ${i.name} = ₹${(i.price * i.qty).toFixed(2)}`); });
      const step = ['Received', 'Preparing', 'Ready', 'Served'].indexOf(o.status);
      return `<div class="mb-3">Order #${o.id}: <b>${o.status}</b> · ${o.paid ? 'Paid' : `<a href="payment.html?order=${o.id}">Pay</a>`}<div class="progress my-1"><div class="progress-bar bg-success" style="width:${(step + 1) * 25}%"></div></div>
        <small>${o.items.map(i => `${i.qty} × ${esc(i.name)}`).join(', ')}</small></div>`;
    }).join('') + (sum ? `<b>Bill so far ₹${sum.toFixed(2)}</b>` : 'No orders yet.');
    bill = `Table ${session.table} bill\n${lines.join('\n')}\nTotal: ₹${sum.toFixed(2)}`;
    $('wa').classList.toggle('d-none', !sum);
  } catch (e) { if (e.status) fail(e); } // ignore requests cut off by page change
}
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const { cat, id, d, req } = b.dataset;
  if (cat) { category = cat; renderMenu(); }
  if (id) { cart[id] = Math.min(20, (cart[id] || 0) + +d); if (cart[id] < 1) delete cart[id]; renderCart(); if (+d > 0) toast(`${items.find(x => x.id == id).name} added successfully`); }
  try {
    if (req && await ensureSession()) { await api('/api/requests', { type: req }, auth()); alert(req === 'bill' ? 'Bill requested' : 'Waiter called'); }
    if (b.id === 'place') {
      b.disabled = true;
      if (!await ensureSession()) return renderCart();
      b.disabled = true;
      const order = await api('/api/orders', { items: Object.entries(cart).map(([id, qty]) => ({ id: +id, qty })), note: $('note').value }, auth());
      location.href = `payment.html?order=${order.id}`;
    }
  } catch (err) { fail(err); renderCart(); }
});
init().catch(fail);
