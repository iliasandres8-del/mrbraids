// Service worker del panel: muestra las notificaciones de reservas nuevas.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { cuerpo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "💈 Nueva reserva", {
    body: d.cuerpo || "Abre el panel para verla.",
    icon: "icono-192.png",
    badge: "icono-192.png",
    tag: "reserva-" + Date.now(),
    data: { url: d.url || "/panel/#agenda", fecha: d.fecha || "" }
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = new URL(e.notification.data.url, self.location.origin);
  if (e.notification.data.fecha) url.searchParams.set("dia", e.notification.data.fecha);
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (ws) {
    for (var i = 0; i < ws.length; i++) if (ws[i].url.indexOf("/panel/") > -1 && "focus" in ws[i]) { ws[i].navigate(url.href); return ws[i].focus(); }
    return self.clients.openWindow(url.href);
  }));
});
