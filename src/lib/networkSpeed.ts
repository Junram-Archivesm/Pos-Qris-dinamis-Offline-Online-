import { useEffect, useState } from 'react';

type ConnectionLike = EventTarget & {
  downlink?: number;
  effectiveType?: string;
  type?: string;
};

function connectionOf(): ConnectionLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: ConnectionLike }).connection;
}

/**
 * Ukur kecepatan unduh dengan mengambil sebagian berkas aplikasi yang sama.
 * Dipakai hanya bila peramban tidak menyediakan `navigator.connection.downlink`.
 */
async function measureDownloadMbps(): Promise<number | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  let url = script?.src || '/icons/icon-512.png';
  try {
    const parsed = new URL(url, window.location.href);
    parsed.searchParams.set('speed', String(Date.now()));
    url = parsed.toString();
  } catch {
    /* pakai URL apa adanya */
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const started = performance.now();
    const response = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Range: 'bytes=0-262143' },
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    const seconds = (performance.now() - started) / 1000;
    if (!blob.size || seconds <= 0) return null;
    return (blob.size * 8) / seconds / 1_000_000;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Perkiraan kecepatan koneksi dalam Mbps. Memakai perkiraan bawaan peramban
 * (Network Information API) bila ada, atau mengukur unduhan singkat bila tidak.
 */
export function useConnectionSpeed(enabled: boolean): number | null {
  const [mbps, setMbps] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      setMbps(null);
      return;
    }
    const connection = connectionOf();
    const readDownlink = (): number | null => {
      const value = connection?.downlink;
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
      return value;
    };

    if (connection && readDownlink() != null) {
      const update = () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setMbps(null);
          return;
        }
        setMbps(readDownlink());
      };
      update();
      connection.addEventListener('change', update);
      window.addEventListener('online', update);
      window.addEventListener('offline', update);
      return () => {
        connection.removeEventListener('change', update);
        window.removeEventListener('online', update);
        window.removeEventListener('offline', update);
      };
    }

    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      if (!navigator.onLine) {
        setMbps(null);
        return;
      }
      void measureDownloadMbps().then((value) => {
        if (!cancelled) setMbps(value);
      });
    };
    run();
    const timer = window.setInterval(run, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', run);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', run);
    };
  }, [enabled]);

  return mbps;
}

/** Contoh: 0,8 Mbps · 12 Mbps · 145 Mbps */
export function formatSpeedMbps(mbps: number | null): string | null {
  if (mbps == null || !Number.isFinite(mbps) || mbps <= 0) return null;
  if (mbps >= 10) return `${Math.round(mbps)} Mbps`;
  return `${mbps.toFixed(1).replace('.', ',')} Mbps`;
}
