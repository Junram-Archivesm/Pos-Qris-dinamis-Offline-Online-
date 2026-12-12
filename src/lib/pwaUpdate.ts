/**
 * Pembaruan service worker otomatis.
 *
 * Service worker baru langsung aktif (`skipWaiting` + `clientsClaim` di
 * vite.config.ts). Setelah service worker baru mengambil alih halaman, halaman
 * dimuat ulang sekali supaya bundel JS terbaru yang dipakai, bukan bundel lama
 * dari cache.
 */
const RELOAD_GUARD_KEY = 'kasir.swReloadAt';
const RELOAD_GUARD_MS = 30_000;
const CHECK_INTERVAL_MS = 30 * 60 * 1000;

function reloadedRecently(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) ?? 0);
    return Date.now() - last < RELOAD_GUARD_MS;
  } catch {
    return false;
  }
}

function markReloaded(): void {
  try {
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    /* mode privat: abaikan */
  }
}

export function setupAutoUpdate(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  let hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Pemasangan pertama: halaman ini sudah memakai bundel terbaru.
    if (!hadController) {
      hadController = true;
      return;
    }
    if (reloading || reloadedRecently()) return;
    reloading = true;
    markReloaded();
    window.location.reload();
  });

  const checkForUpdate = async (): Promise<void> => {
    // Tanpa service worker aktif belum ada cache lama yang perlu diganti.
    if (!navigator.serviceWorker.controller) return;
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    } catch {
      /* offline atau service worker belum siap */
    }
  };

  window.addEventListener('load', () => {
    void checkForUpdate();
  });
  // Tab yang lama dibuka dicek lagi saat kembali terlihat.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate();
  });
  window.setInterval(() => {
    void checkForUpdate();
  }, CHECK_INTERVAL_MS);
}
