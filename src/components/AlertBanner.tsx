import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { sweetAlert } from '../lib/sweet';
import { notifyLight } from '../lib/notyf';

/**
 * Pita peringatan lengket (sticky) di paling atas halaman.
 *
 * - Saat internet terputus: pita merah tetap menempel selama kondisi offline,
 *   dengan teks "Koneksi internet terputus — Mode Offline aktif." dan popup
 *   SweetAlert2 sekali saat koneksi baru saja putus.
 * - Saat internet kembali: pita hijau tampil ±4,5 detik lalu menutup sendiri,
 *   disertai toast Notyf.
 *
 * Tinggi pita ditulis ke variabel CSS `--alert-banner-h` agar topbar dan
 * sidebar yang juga sticky ikut bergeser dan tidak tertutup pita.
 */
export function AlertBanner() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [showOnline, setShowOnline] = useState(false);
  const bannerRef = useRef<HTMLDivElement>(null);
  const wasOffline = useRef(typeof navigator === 'undefined' ? false : !navigator.onLine);

  useEffect(() => {
    let hideTimer = 0;

    function handleOffline() {
      if (wasOffline.current) return;
      wasOffline.current = true;
      setShowOnline(false);
      setOnline(false);
      void sweetAlert(
        'Koneksi internet terputus',
        'Mode Offline aktif. Semua transaksi tetap tersimpan di perangkat ini dan siap disinkronkan saat internet kembali.',
        'warning',
      );
    }

    function handleOnline() {
      const wasDown = wasOffline.current;
      wasOffline.current = false;
      setOnline(true);
      if (!wasDown) return;
      setShowOnline(true);
      notifyLight('Koneksi internet kembali — Mode Online aktif.', 'success');
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setShowOnline(false), 4500);
    }

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.clearTimeout(hideTimer);
    };
  }, []);

  const offline = !online;
  const visible = offline || showOnline;

  useEffect(() => {
    const root = document.documentElement;
    if (!visible) {
      root.classList.remove('has-alert-banner');
      root.style.removeProperty('--alert-banner-h');
      return;
    }
    root.classList.add('has-alert-banner');
    const node = bannerRef.current;
    if (!node) return;
    const updateHeight = () => {
      root.style.setProperty('--alert-banner-h', `${node.offsetHeight}px`);
    };
    updateHeight();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateHeight);
      observer.observe(node);
    }
    window.addEventListener('resize', updateHeight);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateHeight);
      root.classList.remove('has-alert-banner');
      root.style.removeProperty('--alert-banner-h');
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      ref={bannerRef}
      className={`alert-banner ${offline ? 'alert-banner-offline' : 'alert-banner-online'}`}
      role={offline ? 'alert' : 'status'}
      aria-live={offline ? 'assertive' : 'polite'}
    >
      <span className="alert-banner-icon" aria-hidden="true">
        <Icon name={offline ? 'alert' : 'check'} size={17} />
      </span>
      <span className="alert-banner-text">
        <strong>{offline ? 'Koneksi internet terputus' : 'Koneksi internet kembali'}</strong>
        <span>
          {' — '}
          {offline
            ? 'Mode Offline aktif. Transaksi tetap tersimpan di perangkat.'
            : 'Mode Online aktif.'}
        </span>
      </span>
      {online && (
        <button
          type="button"
          className="alert-banner-close"
          onClick={() => setShowOnline(false)}
          aria-label="Tutup pemberitahuan koneksi"
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}
