/**
 * Notifikasi push PWA + Web Push API.
 *
 * - Izin memakai Notifications API (`requestPushPermission()`).
 * - Notifikasi lokal dikirim lewat service worker (`registration.showNotification`)
 *   supaya tetap muncul di bagian atas layar HP / layar kunci walau tab sedang
 *   diminimize atau layar dikunci (Chrome/Android, Edge, Safari iOS 16.4+ PWA).
 *   Bila service worker belum siap (mode dev), dipakai `new Notification`.
 * - Web Push sungguhan (aplikasi ditutup total) memakai langganan `PushManager`
 *   dengan kunci publik VAPID. Langganan disimpan di localStorage dan, bila
 *   `VITE_PUSH_ENDPOINT` diisi, dikirim ke server pengirim push.
 * - Handler `push` dan `notificationclick` ada di `public/sw-push.js`, yang
 *   diimpor oleh service worker hasil build (vite-plugin-pwa).
 */
import { notificationPermission } from './planReminder';

const SETTINGS_KEY = 'kasir.settings.v1';
const SUBSCRIPTION_KEY = 'kasir.pushSubscription.v1';

export type PushPermission = NotificationPermission | 'unsupported';

export type PushSubscriptionState = {
  supported: boolean;
  permission: PushPermission;
  subscribed: boolean;
  endpoint: string;
  vapidConfigured: boolean;
};

export function pushPermission(): PushPermission {
  return notificationPermission();
}

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

/** Notifikasi push hanya dikirim bila switch di Pengaturan aktif. */
export function pushEnabledInSettings(): boolean {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return false;
    return Boolean((JSON.parse(raw) as { pushEnabled?: boolean }).pushEnabled);
  } catch {
    return false;
  }
}

/** Kunci publik VAPID: dari Pengaturan lebih dulu, lalu env `VITE_VAPID_PUBLIC_KEY`. */
export function configuredVapidKey(): string {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const saved = raw ? String((JSON.parse(raw) as { pushVapidPublicKey?: string }).pushVapidPublicKey ?? '') : '';
    if (saved.trim()) return saved.trim();
  } catch {
    /* abaikan pengaturan rusak */
  }
  return String(import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim();
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const normalized = padded.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

function saveSubscription(subscription: PushSubscription): void {
  try {
    const payload = {
      endpoint: subscription.endpoint,
      keys: subscription.toJSON().keys ?? {},
      createdAt: new Date().toISOString(),
    };
    localStorage.setItem(SUBSCRIPTION_KEY, JSON.stringify(payload));
    const endpoint = String(import.meta.env.VITE_PUSH_ENDPOINT ?? '').trim();
    if (/^https?:\/\//i.test(endpoint)) {
      void fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      }).catch(() => undefined);
    }
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

function readSavedSubscriptionEndpoint(): string {
  try {
    const raw = localStorage.getItem(SUBSCRIPTION_KEY);
    if (!raw) return '';
    return String((JSON.parse(raw) as { endpoint?: string }).endpoint ?? '');
  } catch {
    return '';
  }
}

/**
 * Service worker siap dipakai? `navigator.serviceWorker.ready` tidak pernah
 * selesai di mode dev (SW tidak didaftarkan), jadi tunggu maksimal 2,5 detik.
 */
async function serviceWorkerRegistration(timeoutMs = 2500): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  const timeout = new Promise<null>((resolve) => {
    window.setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } catch {
    return null;
  }
}

/** Buat/perbarui langganan Web Push (butuh kunci publik VAPID + service worker). */
async function ensurePushSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const vapid = configuredVapidKey();
  if (!vapid) return null;
  const registration = await serviceWorkerRegistration();
  if (!registration?.pushManager) return null;
  try {
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      saveSubscription(existing);
      return existing;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapid) as BufferSource,
    });
    saveSubscription(subscription);
    return subscription;
  } catch {
    return null;
  }
}

/** Minta izin notifikasi (harus dipanggil dari klik pengguna) lalu langganan Web Push. */
export async function requestPushPermission(): Promise<PushPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      return 'denied';
    }
  }
  if (permission === 'granted') await ensurePushSubscription();
  return permission;
}

/** Matikan langganan Web Push (dipakai saat switch push dimatikan). */
export async function disablePushSubscription(): Promise<void> {
  try {
    localStorage.removeItem(SUBSCRIPTION_KEY);
  } catch {
    /* abaikan */
  }
  if (!pushSupported()) return;
  const registration = await serviceWorkerRegistration(1200);
  try {
    const existing = await registration?.pushManager?.getSubscription();
    if (existing) await existing.unsubscribe();
  } catch {
    /* abaikan */
  }
}

/** Status langganan Web Push untuk ditampilkan di Pengaturan. */
export async function pushSubscriptionState(): Promise<PushSubscriptionState> {
  const permission = pushPermission();
  const supported = pushSupported();
  const vapidConfigured = Boolean(configuredVapidKey());
  let subscribed = false;
  let endpoint = readSavedSubscriptionEndpoint();
  if (supported && permission === 'granted') {
    const registration = await serviceWorkerRegistration(1200);
    try {
      const existing = await registration?.pushManager?.getSubscription();
      if (existing) {
        subscribed = true;
        endpoint = existing.endpoint;
      }
    } catch {
      /* abaikan */
    }
  }
  return { supported, permission, subscribed, endpoint, vapidConfigured };
}

function iconUrl(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}icons/icon-192.png`;
}

export type PushOptions = {
  tag?: string;
  url?: string;
  icon?: string;
  force?: boolean;
  motion?: string;
  /** Tahan notifikasi di layar sampai diketuk (cocok untuk layar kunci). */
  requireInteraction?: boolean;
  silent?: boolean;
  vibrate?: number[];
};

export async function sendPush(
  title: string,
  body: string,
  options: PushOptions = {},
): Promise<boolean> {
  if (!options.force && !pushEnabledInSettings()) return false;
  if (notificationPermission() !== 'granted') return false;

  const icon = options.icon ?? iconUrl();
  const url = options.url ?? `${window.location.origin}${window.location.pathname}`;
  const data = { title, body, tag: options.tag, url, icon };
  // `vibrate` dan `renotify` didukung Chrome/Android, tetapi belum ada di tipe DOM TS.
  const notificationOptions = {
    body,
    tag: options.tag,
    icon,
    badge: icon,
    data,
    requireInteraction: options.requireInteraction ?? false,
    silent: options.silent ?? false,
    vibrate: options.vibrate ?? [180, 90, 180],
    renotify: Boolean(options.tag && !options.silent),
    timestamp: Date.now(),
  } as NotificationOptions;

  const registration = await serviceWorkerRegistration();
  if (registration) {
    try {
      // `tag` yang sama tidak boleh langsung menimpa tanpa bunyi/goyangan.
      await registration.showNotification(title, notificationOptions);
      return true;
    } catch {
      /* jatuh ke Notification biasa */
    }
  }

  try {
    new Notification(title, notificationOptions);
    return true;
  } catch {
    return false;
  }
}
