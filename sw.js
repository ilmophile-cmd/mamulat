// Keeps a copy of the page on the phone so the tracker opens without internet.
// Online, the newest page is always fetched first. Entries are not handled here: the page
// itself keeps unsent ticks and sends them later.
const CACHE = 'mamulat-1';
const PAGE = self.registration.scope;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('mamulat-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') {
    const p = u.origin + u.pathname;
    if (p === PAGE || p === PAGE + 'index.html') e.respondWith(page(e));
  } else if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(CACHE).then(c => c.match(e.request).then(hit => hit ||
      fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
  }
});

// The network's page, or the kept copy if there is no answer within four seconds.
// Stored without the ?t= part, so one copy serves the link and the installed app.
async function page(e) {
  const cache = await caches.open(CACHE);
  const net = fetch(e.request).then(async r => { if (r.ok) await cache.put(PAGE, r.clone()); return r; });
  e.waitUntil(net.catch(() => {}));
  const kept = await cache.match(PAGE);
  if (!kept) return net;
  return Promise.race([net.catch(() => kept), new Promise(res => setTimeout(() => res(kept), 4000))]);
}

/* The monthly reminder, on the 1st, to those who haven't submitted. The script's messages are empty;
   the words are here. */
self.addEventListener('push', e => e.waitUntil(whose().then(box => box ? notices(box) : reminder())));
function show(title, tag, data, silent) {
  return self.registration.showNotification(title, { icon: 'icon-192.png', tag, data, silent: !!silent });
}
function reminder(silent) {
  const d = new Date(); d.setDate(0);   // the last day of the month before
  return show('Reminder: Submit Monthly Report', 'monthly',
    { month: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') }, silent);
}

/* A murid is also told when he is replied to, and the shaykh when a murid submits. The page keeps
   here the link to ask with (box.murid: a murid's); the script then says what there is to show. */
const BOX = 'shaykh-notices', WHO = PAGE + 'shaykh';
const whose = () => caches.open(BOX).then(c => c.match(WHO)).then(r => r && r.json()).catch(() => null);
async function notices(box) {
  let list;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
  try {
    const r = await (await fetch(box.api, { method: 'POST', credentials: 'omit', signal: stop.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn: 'getNotices', token: box.token, args: [] }) })).json();
    if (r.ok) list = r.result;
  } catch (e) { /* no answer */ } finally { clearTimeout(timer); }
  // No answer. On the shaykh's phone the names come with the next one.
  if (!list || !list.length) return !box.murid ? show('Monthly report submitted', 'submitted', {})
    : new Date().getDate() === 1 ? reminder() : show('Open Your Tracker', 'tracker', {});
  const one = (n, silent) => n.reminder ? reminder(silent)
    : n.reply ? show('Reply to Your Monthly Report', 'reply-' + n.reply, { reply: n.reply }, silent) : show(n.text, 'submitted-' + n.id, {}, silent);
  const seen = box.seen || [], fresh = list.filter(n => !seen.includes(n.id));
  // Two arrived together and the first showed both: a phone must still show something, so the last again.
  if (!fresh.length) return one(list[list.length - 1], true);
  for (const n of fresh) await one(n);
  const c = await caches.open(BOX);
  await c.put(WHO, new Response(JSON.stringify({ ...box, seen: list.map(n => n.id) })));
}
// The page asks whether this version, which knows reply notices, is the one running.
self.addEventListener('message', e => { if (e.data === 'replies?' && e.ports[0]) e.ports[0].postMessage(true); });
// A tap on the reminder opens that month's report; on a reply, the reply; on a submission, the tracker.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {}, go = d.month ? { report: d.month } : d.reply ? { reply: d.reply } : null;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async list => {
    const open = list.find(c => c.url.startsWith(PAGE) && !c.url.includes('demo'));
    if (!open) return self.clients.openWindow(PAGE + (go ? '?' + new URLSearchParams(go) : ''));
    if (go) open.postMessage(go);
    return open.focus();
  }));
});
