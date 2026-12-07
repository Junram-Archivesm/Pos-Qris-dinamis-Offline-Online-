/*
 * Handler tambahan untuk service worker PWA (diimpor lewat opsi importScripts
 * di vite-plugin-pwa). Berisi perilaku klik notifikasi dan dukungan pesan push
 * dari server di masa depan.
 */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const data = event.notification.data || {};
  const target = data.url || self.registration.scope;

  event.waitUntil(
    (async function () {
      let origin = self.location.origin;
      try {
        origin = new URL(target).origin;
      } catch (e) {
        /* pakai origin service worker */
      }
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.indexOf(origin) !== 0) continue;
        await client.focus();
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});

self.addEventListener('push', function (event) {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'Kasir Pro Gen Z';
  const icon = payload.icon || 'icons/icon-192.png';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || '',
      icon: icon,
      badge: icon,
      tag: payload.tag,
      data: { url: payload.url || self.registration.scope },
    }),
  );
});
