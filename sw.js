/* ═══════════════════════════════════════════════════════════
   DKM An-Nur — Service Worker v1.2
   Strategi: Cache-First untuk aset statis,
             Network-First untuk konten dinamis (GAS)
═══════════════════════════════════════════════════════════ */

const CACHE_NAME    = 'dkm-annur-v1.2';
const OFFLINE_URL   = './offline.html';
const GAS_URL       = 'https://script.google.com/macros/s/AKfycbwk4LW1ZUugXU2WHdRoxCccZcASnoKzkexAaatcrzPMvvYRMhpfnrv5Y3XEP7bFzZCJjA/exec';

/* Aset yang pasti di-cache saat install */
const PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './offline.html',
  './icons/icon-192x192.png',
  './icons/icon-512x512.png',
  './icons/apple-touch-icon.png',
];

/* ── INSTALL ── */
self.addEventListener('install', event => {
  console.log('[SW] Installing...');
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('[SW] Pre-caching assets');
        return cache.addAll(PRECACHE);
      })
      .then(() => self.skipWaiting())
      .catch(err => console.warn('[SW] Pre-cache failed:', err))
  );
});

/* ── ACTIVATE ── */
self.addEventListener('activate', event => {
  console.log('[SW] Activating...');
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME)
          .map(k => {
            console.log('[SW] Deleting old cache:', k);
            return caches.delete(k);
          })
      )
    ).then(() => self.clients.claim())
  );
});

/* ── FETCH ── */
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);

  /* Google Apps Script — Network-First, fallback ke cache offline */
  if (req.url.startsWith('https://script.google.com')) {
    event.respondWith(networkFirstGAS(req));
    return;
  }

  /* Font / CDN (Font Awesome, Google Fonts, Chart.js) — Stale-While-Revalidate */
  if (
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com') ||
    url.hostname.includes('cdnjs.cloudflare.com') ||
    url.hostname.includes('cdn.jsdelivr.net')
  ) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }

  /* API eksternal (jadwal sholat, Qur'an) — Network-First, fallback offline */
  if (
    url.hostname.includes('api.myquran.com') ||
    url.hostname.includes('equran.id')
  ) {
    event.respondWith(networkFirstAPI(req));
    return;
  }

  /* Aset lokal — Cache-First */
  if (req.destination === 'document' || req.destination === 'script' ||
      req.destination === 'style'    || req.destination === 'image') {
    event.respondWith(cacheFirst(req));
    return;
  }

  /* Default — Network */
  event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
});

/* ── STRATEGI ── */

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.status === 200) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch {
    return await caches.match(OFFLINE_URL);
  }
}

async function networkFirstGAS(req) {
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.status === 200) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch {
    const cached = await caches.match(req);
    return cached || await caches.match(OFFLINE_URL);
  }
}

async function networkFirstAPI(req) {
  try {
    const ctrl = new AbortController();
    const id = setTimeout(() => ctrl.abort(), 6000); // 6s timeout
    const fresh = await fetch(req, { signal: ctrl.signal });
    clearTimeout(id);
    if (fresh && fresh.status === 200) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch {
    const cached = await caches.match(req);
    if (cached) return cached;
    /* Return empty JSON untuk API yang gagal */
    return new Response(JSON.stringify({ success: false, message: 'Offline - gunakan data cache' }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

async function staleWhileRevalidate(req) {
  const cached = await caches.match(req);
  const fetchPromise = fetch(req).then(fresh => {
    if (fresh && fresh.status === 200) {
      caches.open(CACHE_NAME).then(cache => cache.put(req, fresh.clone()));
    }
    return fresh;
  }).catch(() => cached);
  return cached || fetchPromise;
}

/* ── PUSH NOTIFICATIONS (opsional, untuk pengembangan ke depan) ── */
self.addEventListener('push', event => {
  if (!event.data) return;
  const data = event.data.json();
  event.waitUntil(
    self.registration.showNotification(data.title || 'DKM An-Nur', {
      body:    data.body || '',
      icon:    './icons/icon-192x192.png',
      badge:   './icons/icon-96x96.png',
      vibrate: [200, 100, 200],
      data:    { url: data.url || './' }
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.openWindow(event.notification.data.url || './')
  );
});
