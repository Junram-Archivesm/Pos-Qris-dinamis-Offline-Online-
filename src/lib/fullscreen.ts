/**
 * Mode layar penuh di ponsel.
 *
 * Peramban ponsel menampilkan kembali bilah URL saat halaman digulir ke atas.
 * Dengan masuk mode layar penuh, bilah URL dan bilah status disembunyikan
 * sehingga layar kasir tetap bersih. Aplikasi yang sudah dipasang (standalone)
 * tidak perlu ini karena memang tidak punya bilah URL.
 */

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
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

/** Minta layar penuh; aman dipanggil walau peramban menolak (mis. iOS Safari). */
export function enterFullscreen(): void {
  if (typeof document === 'undefined') return;
  if (isStandaloneDisplay() || document.fullscreenElement) return;
  const element = document.documentElement as FullscreenElement;
  try {
    if (typeof element.requestFullscreen === 'function') {
      const result = element.requestFullscreen({ navigationUI: 'hide' }) as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return;
    }
    if (typeof element.webkitRequestFullscreen === 'function') {
      const result = element.webkitRequestFullscreen() as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
  } catch {
    /* peramban menolak layar penuh; biarkan tampilan biasa */
  }
}
