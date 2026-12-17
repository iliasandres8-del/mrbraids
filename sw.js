// Service worker de la página de clientes: permite instalarla como app y muestra un aviso si no hay internet.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(function () {
    return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mr. Braids</title><body style="font-family:system-ui;padding:32px;text-align:center"><h1>Sin internet</h1><p>Conéctate y vuelve a abrir Mr. Braids para reservar.</p></body>', { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }));
});
