/* Service worker: l'app si apre anche senza rete. Cambia VERSION a ogni aggiornamento dei file. */
var VERSION = 'default-v11';
var SHELL = ['./', 'index.html', 'config.js', 'seed.js', 'firebase-env.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', function(e){
  e.waitUntil(caches.open(VERSION).then(function(c){ return c.addAll(SHELL); }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k !== VERSION; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
  var req = e.request;
  if(req.method !== 'GET') return;
  var url = new URL(req.url);
  // Firestore/Auth: mai in cache dal service worker (ci pensa Firebase).
  if(/googleapis\.com$/.test(url.hostname) && !/fonts\./.test(url.hostname)) return;
  if(url.hostname === 'identitytoolkit.googleapis.com' || url.hostname === 'securetoken.googleapis.com') return;
  // File dell'app: prima la rete, se manca la rete la copia salvata.
  if(url.origin === location.origin){
    e.respondWith(fetch(req).then(function(r){
      var copy = r.clone(); caches.open(VERSION).then(function(c){ c.put(req, copy); }); return r;
    }).catch(function(){ return caches.match(req).then(function(m){ return m || caches.match('index.html'); }); }));
    return;
  }
  // Librerie e font esterni: copia salvata subito, aggiornata in background.
  e.respondWith(caches.match(req).then(function(m){
    var net = fetch(req).then(function(r){ var copy = r.clone(); caches.open(VERSION).then(function(c){ c.put(req, copy); }); return r; }).catch(function(){ return m; });
    return m || net;
  }));
});
