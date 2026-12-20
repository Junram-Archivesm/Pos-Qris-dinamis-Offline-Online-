/**
 * Mode layar penuh (full screen).
 *
 * Peramban ponsel menampilkan kembali bilah URL saat halaman digulir ke atas.
 * Dengan masuk mode layar penuh lewat Fullscreen API, bilah URL dan bilah
 * status disembunyikan secara menyeluruh sehingga tidak muncul lagi saat
 * halaman digulir. Aplikasi yang sudah dipasang (standalone) tidak perlu ini
 * karena memang tidak punya bilah URL.
 */

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const navigatorStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    navigatorStandalone === true
  );
}

/** Peramban menyediakan Fullscreen API (tidak semua, mis. Safari iPhone). */
export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const element = document.documentElement as FullscreenElement;
  return (
    typeof element.requestFullscreen === 'function' ||
    typeof element.webkitRequestFullscreen === 'function'
  );
}

/** Layar sedang penuh, atau aplikasi sudah tampil standalone tanpa bilah URL. */
export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(document.fullscreenElement || doc.webkitFullscreenElement) || isStandaloneDisplay();
}

/** Permintaan yang sedang berjalan, agar klik ganda tidak memicu dua requestFullscreen. */
let pendingFullscreen: Promise<boolean> | null = null;

/**
 * Minta layar penuh dari gestur pengguna (klik/sentuh). Mengembalikan true
 * bila permintaan diterima peramban; tidak melempar error bila ditolak.
 */
export function enterFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  if (isFullscreenActive()) return Promise.resolve(true);
  if (pendingFullscreen) return pendingFullscreen;
  const element = document.documentElement as FullscreenElement;
  const request = (async () => {
    try {
      if (typeof element.requestFullscreen === 'function') {
        await element.requestFullscreen({ navigationUI: 'hide' });
        return true;
      }
      if (typeof element.webkitRequestFullscreen === 'function') {
        await Promise.resolve(element.webkitRequestFullscreen());
        return true;
      }
    } catch {
      /* peramban menolak layar penuh; biarkan tampilan biasa */
    }
    return false;
  })();
  pendingFullscreen = request;
  void request.finally(() => {
    if (pendingFullscreen === request) pendingFullscreen = null;
  });
  return request;
}

/** Keluar dari layar penuh (tidak melakukan apa pun bila sedang tidak penuh). */
export async function exitFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as FullscreenDocument;
  if (!document.fullscreenElement && !doc.webkitFullscreenElement) return;
  try {
    if (typeof document.exitFullscreen === 'function') {
      await document.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await Promise.resolve(doc.webkitExitFullscreen());
    }
  } catch {
    /* abaikan bila peramban menolak keluar */
  }
}
