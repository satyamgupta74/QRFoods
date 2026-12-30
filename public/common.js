const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
async function api(url, body, headers = {}) {
  const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error), { status: r.status });
  return data;
}
function live(hello, refresh) { // auto-reconnecting socket
  // Vercel may run several copies of the server, so also re-check every 10 seconds
  live.timer ||= setInterval(refresh, 10000);
  const ws = new WebSocket(location.origin.replace('http', 'ws') + '/ws');
  ws.onopen = () => { ws.send(hello); refresh(); };
  ws.onmessage = refresh;
  ws.onclose = () => setTimeout(() => live(hello, refresh), 2000);
}
