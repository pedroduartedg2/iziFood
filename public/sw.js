// Só cuida das notificações. Não guarda nada em cache, para o app nunca ficar numa versão velha.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  const { titulo, corpo, tag, url } = e.data.json();
  e.waitUntil(
    self.registration.showNotification(titulo, {
      body: corpo,
      tag,
      // O andamento de um pedido troca o aviso anterior, e mesmo assim precisa tocar.
      renotify: Boolean(url),
      data: { url },
      icon: "/icone-192.png",
      vibrate: [200, 100, 200],
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const destino = e.notification.data?.url ?? "/painel";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      const aberta = janelas.find((j) => new URL(j.url).pathname.startsWith(destino));
      return aberta ? aberta.focus() : self.clients.openWindow(destino);
    }),
  );
});
