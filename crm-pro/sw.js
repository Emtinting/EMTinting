// EM Shop Manager service worker: caches the app shell for instant launch; never caches CRM data.
const CACHE = 'emx-shell-v10';
const SHELL = ['./', 'index.html', 'app.css?v=10', 'js/app.js?v=10', 'js/core.js', 'js/forms.js', 'js/dnd.js', 'js/calendar.js', 'js/appointment.js', 'js/pipeline.js', 'js/prospects.js', 'js/growth.js',
  'js/customers.js', 'js/billing.js', 'js/warranties.js', 'js/dashboard.js', 'js/settings.js', 'js/arch.js', 'js/pdf.js', 'js/proposal.js', '../em-proposal-data.js', 'vendor/jspdf-2.5.1.umd.min.js', 'vendor/supabase-2.45.4.js', 'vendor/591.supabase.js',
  'manifest.webmanifest', 'icons/icon-192.png', '../media/em-logo-white.webp'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase, Stripe etc. always go to the network
  // network first so updates land immediately; fall back to cache when offline
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
