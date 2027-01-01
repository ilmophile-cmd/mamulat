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

/* The monthly reminder. The script sends an empty message on the 1st to those who haven't
   submitted; the words are here. */
self.addEventListener('push', e => {
  const d = new Date(); d.setDate(0);   // the last day of the month before
  const month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  e.waitUntil(self.registration.showNotification('Reminder to submit your monthly report', {
    icon: 'icon-192.png', tag: 'monthly', data: { month }
  }));
});
// A tap opens that month's report.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const month = e.notification.data && e.notification.data.month || '';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async list => {
    const open = list.find(c => c.url.startsWith(PAGE) && !c.url.includes('demo'));
    if (!open) return self.clients.openWindow(PAGE + '?report=' + month);
    open.postMessage({ report: month });
    return open.focus();
  }));
});
