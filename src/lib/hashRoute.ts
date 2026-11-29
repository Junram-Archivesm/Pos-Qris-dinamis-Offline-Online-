/**
 * Routing ringan lewat hash: `#dapur`, `#pelanggan`, `#menu`, `#laporan`
 * membuka tampilan khusus, hash lain kembali ke aplikasi kasir.
 * Hash didengarkan lewat `hashchange`, jadi tautan bisa dibuka langsung
 * maupun diklik dari halaman yang sedang berjalan tanpa memuat ulang.
 */
import { useEffect, useState } from 'react';

export type HashView = 'app' | 'dapur' | 'pelanggan' | 'menu' | 'laporan';

const VIEWS: HashView[] = ['dapur', 'pelanggan', 'menu', 'laporan'];

export function parseHash(hash = window.location.hash): HashView {
  const clean = hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!clean || clean.startsWith('pair=')) return 'app';
  const view = clean.split(/[?&/]/)[0];
  return (VIEWS as string[]).includes(view) ? (view as HashView) : 'app';
}

/** Ikuti perubahan hash (klik tautan, tombol back/forward, atau URL langsung). */
export function useHashView(): HashView {
  const [view, setView] = useState<HashView>(() => parseHash());

  useEffect(() => {
    const onChange = () => setView(parseHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  return view;
}

export function viewUrl(view: HashView): string {
  return `${window.location.origin}${window.location.pathname}#${view}`;
}
