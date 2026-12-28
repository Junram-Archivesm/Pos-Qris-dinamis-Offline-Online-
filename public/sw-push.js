/*
 * Handler notifikasi untuk service worker PWA (diimpor lewat opsi importScripts
 * di vite-plugin-pwa). Berisi perilaku klik notifikasi, pesan push dari server
 * (Web Push API), dan permintaan tampil notifikasi dari halaman aplikasi.
 *
 * Notifikasi dari `push` tetap muncul di bagian atas layar HP dan layar kunci
 * meski tab diminimize atau browser ditutup, asalkan izin notifikasi diberikan
 * dan server pengirim push memakai langganan (endpoint) perangkat ini.
 */
function pushNotificationOptions(payload, defaults) {
  const options = Object.assign(
    {
      body: '',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      data: { url: self.registration.scope },
      requireInteraction: true,
      vibrate: [200, 100, 200],
      renotify: true,
      timestamp: Date.now(),
    },
    defaults || {},
    payload || {},
  );
  if (payload && payload.data) {
    options.data = Object.assign(
      { url: payload.url || self.registration.scope },
      payload.data,
    );
  } else {
    options.data = { url: (payload && payload.url) || self.registration.scope };
  }
  if (!options.tag) delete options.tag;
  if (Array.isArray(options.actions)) {
    options.actions = options.actions
      .filter(function (action) {
        return action && typeof action.action === 'string' && typeof action.title === 'string';
      })
      .slice(0, 2);
  } else {
    delete options.actions;
  }
  return options;
}

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const data = event.notification.data || {};
  const target = data.url || self.registration.scope;

  event.waitUntil(
    (async function () {
      let origin = self.location.origin;
      try {
        origin = new URL(target, self.location.origin).origin;
      } catch (e) {
        /* pakai origin service worker */
      }
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.indexOf(origin) !== 0) continue;
        await client.focus();
        try {
          await client.postMessage({ type: 'notification-click', url: target });
        } catch (e) {
          /* abaikan */
        }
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
    try {
      payload = { body: event.data ? event.data.text() : '' };
    } catch (e2) {
      payload = {};
    }
  }
  const title = (payload && payload.title) || 'Kasir Pro Gen Z';
  const options = pushNotificationOptions(payload, {});
  event.waitUntil(
    self.registration.showNotification(title, options).then(async function () {
      try {
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        clients.forEach(function (client) {
          client.postMessage({ type: 'push-received', title: title, body: options.body || '' });
        });
      } catch (e) {
        /* tidak ada jendela terbuka */
      }
    }),
  );
});

/* Halaman bisa meminta service worker menampilkan notifikasi yang sama. */
self.addEventListener('message', function (event) {
  const message = event.data || {};
  if (message.type !== 'SHOW_NOTIFICATION' || !message.payload) return;
  const payload = message.payload;
  const title = payload.title || 'Kasir Pro Gen Z';
  const options = pushNotificationOptions(payload, {
    requireInteraction: Boolean(payload.requireInteraction),
    renotify: Boolean(payload.tag),
  });
  event.waitUntil(self.registration.showNotification(title, options));
});

/* Langganan push lama diganti browser: minta halaman memperbarui langganan. */
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    (async function () {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      clients.forEach(function (client) {
        client.postMessage({
          type: 'push-subscription-change',
          oldEndpoint: event.oldSubscription ? event.oldSubscription.endpoint : '',
        });
      });
    })(),
  );
});
