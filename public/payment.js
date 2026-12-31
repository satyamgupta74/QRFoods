const session = JSON.parse(sessionStorage.getItem('qr') || 'null');
const id = +new URLSearchParams(location.search).get('order');
let pay;

async function choose(method) {
  if (method === 'upi' && !pay.upi) return $('msg').textContent = 'UPI is not set up yet. Please pay at the counter.';
  try {
    await api('/api/pay', { id, method }, { 'x-token': session.token });
    $('upiBox').classList.toggle('d-none', method !== 'upi');
    $('msg').textContent = method === 'counter' ? `Please pay ₹${pay.total.toFixed(2)} at the counter. Order #${id}.` : '';
  } catch (e) { $('msg').textContent = e.message; }
}
async function init() {
  if (!session) return location.replace('/');
  pay = await api(`/api/payment/${id}`, null, { 'x-token': session.token });
  $('info').textContent = `Order #${id} · ₹${pay.total.toFixed(2)}`;
  if (pay.paid) return $('msg').textContent = 'Payment received. This order is paid.';
  if (new URLSearchParams(location.search).has('back')) $('msg').textContent = 'Payment not completed yet. You can try again.';
  $('online').classList.toggle('d-none', !pay.cashfree);
  if (pay.upi) { $('qr').src = pay.upi.qr; $('upiId').textContent = pay.upi.id; $('open').href = pay.upi.link; }
    if (pay.upi) {
    const apps = { 'Google Pay': 'tez://upi/pay', 'PhonePe': 'phonepe://pay', 'Paytm': 'paytmmp://pay' };
    for (const [name, start] of Object.entries(apps)) {
      const a = document.createElement('a');
      a.className = 'btn btn-outline-light w-100 mt-2';
      a.textContent = `Pay with ${name}`;
      a.href = pay.upi.link.replace('upi://pay', start);
      $('open').before(a);
    }
    $('open').textContent = 'Other UPI app';
  }
  $('options').classList.remove('d-none');
}
$('online').onclick = async () => {
  $('online').disabled = true;
  try {
    const { sessionId, mode } = await api('/api/cashfree/pay', { id }, { 'x-token': session.token });
    await Cashfree({ mode }).checkout({ paymentSessionId: sessionId, redirectTarget: '_self' });
  } catch (e) { $('msg').textContent = e.message; }
  $('online').disabled = false;
};
$('counter').onclick = () => choose('counter');
$('upi').onclick = () => choose('upi');
init().catch(e => $('info').textContent = e.message);
