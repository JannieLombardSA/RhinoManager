'use strict';
/**
 * Rhino Manager: the service worker. It keeps one thing only, a page that says the PC
 * running Rhino Manager cannot be reached, and shows it when a page cannot load. No rhino
 * record is ever kept on the device.
 */
const CACHE = 'rhino-manager-offline-1';
const OFFLINE = 'offline.html';

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.add(OFFLINE)));
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches
            .keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    if (event.request.mode !== 'navigate') {
        return;
    }
    event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});
