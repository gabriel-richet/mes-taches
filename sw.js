// Service worker : l'app marche hors connexion, et se met à jour toute seule.
const CACHE = 'mes-taches-v17';
const FICHIERS = [
  './', 'index.html', 'style.css', 'app.js', 'notifs.js', 'sauvegarde.js', 'manifest.webmanifest',
  'icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Notification push envoyée par le serveur à l'heure d'un rappel (app ouverte ou fermée)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (err) { d = { t: 'Mes tâches', b: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.t || 'Mes tâches', {
    body: d.b || '', tag: d.k || undefined, icon: 'icones/icone-192.png', badge: 'icones/icone-192.png',
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(liste => {
    for (const c of liste) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});

// Réseau d'abord (pour avoir la dernière version), cache si pas de connexion.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(rep => {
        const copie = rep.clone();
        caches.open(CACHE).then(c => c.put(e.request, copie));
        return rep;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
