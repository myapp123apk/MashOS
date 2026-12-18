const CACHE_NAME = 'mashos-shell-v1';
const APP_SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/') || Response.error())
    );
    return;
  }

  if (
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/icon.svg' ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.jpg') ||
    url.pathname.endsWith('.ico')
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => undefined);
          }
          return resp;
        });
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'MashOS',
    body: 'New desktop notification',
    appId: '',
    tag: `mashos-push-${Date.now()}`,
    url: '/'
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed
      };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const targetUrl = payload.appId ? `/?openApp=${encodeURIComponent(payload.appId)}` : (payload.url || '/');

  event.waitUntil(
    self.registration.showNotification(payload.title || 'MashOS', {
      body: payload.body || '',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag || undefined,
      data: {
        appId: payload.appId || '',
        url: targetUrl,
        extra: payload.data || null
      }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const appId = typeof data.appId === 'string' ? data.appId : '';
  const targetUrl = typeof data.url === 'string' && data.url ? data.url : (appId ? `/?openApp=${encodeURIComponent(appId)}` : '/');

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'MASHOS_NOTIFICATION_CLICK',
            appId,
            data: data.extra || null
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (msg.type === 'SHOW_NOTIFICATION' && msg.payload) {
    const p = msg.payload;
    self.registration.showNotification(String(p.title || 'MashOS'), {
      body: String(p.body || ''),
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: p.tag ? String(p.tag) : undefined,
      data: {
        appId: p.appId || '',
        url: p.appId ? `/?openApp=${encodeURIComponent(p.appId)}` : '/',
        extra: p.data || null
      }
    }).catch(() => undefined);
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'mashos-cloud-sync') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
        for (const client of clientsList) {
          client.postMessage({ type: 'MASHOS_BACKGROUND_SYNC_TICK' });
        }
      })
    );
  }
});
