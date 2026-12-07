/**
 * Notifikasi push PWA.
 *
 * Notifikasi dikirim lewat service worker (`registration.showNotification`)
 * supaya tetap muncul saat tab di belakang layar atau aplikasi diinstal — jalur
 * yang didukung Chrome/Android. Bila service worker belum siap (mode dev),
 * dipakai `new Notification` sebagai cadangan. Izin hanya diminta dari aksi
 * pengguna di Pengaturan.
 */
import { notificationPermission } from './planReminder';

const SETTINGS_KEY = 'kasir.settings.v1';

export type PushPermission = NotificationPermission | 'unsupported';

export function pushPermission(): PushPermission {
  return notificationPermission();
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

/** Minta izin notifikasi; harus dipanggil dari klik pengguna. */
export async function requestPushPermission(): Promise<PushPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

/**
 * Service worker siap dipakai? `navigator.serviceWorker.ready` tidak pernah
 * selesai di mode dev (SW tidak didaftarkan), jadi tunggu maksimal 2,5 detik.
 */
async function serviceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  const timeout = new Promise<null>((resolve) => {
    window.setTimeout(() => resolve(null), 2500);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } catch {
    return null;
  }
}

function iconUrl(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}icons/icon-192.png`;
}

export async function sendPush(
  title: string,
  body: string,
  options: { tag?: string; url?: string; icon?: string; force?: boolean; motion?: string } = {},
): Promise<boolean> {
  if (!options.force && !pushEnabledInSettings()) return false;
  if (notificationPermission() !== 'granted') return false;

  const icon = options.icon ?? iconUrl();
  const url = options.url ?? `${window.location.origin}${window.location.pathname}`;
  const data = { title, body, tag: options.tag, url, icon };

  const registration = await serviceWorkerRegistration();
  if (registration) {
    try {
      await registration.showNotification(title, {
        body,
        tag: options.tag,
        icon,
        badge: icon,
        data,
      });
      return true;
    } catch {
      /* jatuh ke Notification biasa */
    }
  }

  try {
    new Notification(title, { body, tag: options.tag, icon, data });
    return true;
  } catch {
    return false;
  }
}
