import { useEffect, useRef } from 'react';

const MESSAGE =
  'selamat bekerja🔥, berapapun nanti hasilnya kita harus menerimanya dengan lapang dada, dan aku bangga sama kamu sudah berani memulainya terkadang bersifat monoton, tetep semangat, semoga Tuhanmu melancarkan rezekimu 🤝😊';

/** Notifikasi semangat setelah panduan ditutup: tampil 10 detik, bisa dilewati dengan klik area gelap. */
export function MotivationOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => closeRef.current(), 10000);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="overlay motivation-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Pesan semangat"
    >
      <div className="motivation-card" onClick={(event) => event.stopPropagation()}>
        <span className="motivation-glow" aria-hidden="true" />
        <p className="motivation-text">{MESSAGE}</p>
        <div className="motivation-bar" aria-hidden="true">
          <span />
        </div>
        <small className="motivation-hint">Klik area gelap untuk melewati • menutup otomatis dalam 10 detik</small>
      </div>
    </div>
  );
}
