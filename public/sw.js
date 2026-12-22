// Só cuida das notificações. Não guarda nada em cache, para o app nunca ficar numa versão velha.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  const { titulo, corpo, tag } = e.data.json();
  e.waitUntil(
    self.registration.showNotification(titulo, {
      body: corpo,
      tag,
      icon: "/icone-192.png",
      vibrate: [200, 100, 200],
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      const painel = janelas.find((j) => new URL(j.url).pathname.startsWith("/painel"));
      return painel ? painel.focus() : self.clients.openWindow("/painel");
    }),
  );
});
