import { useEffect, useRef, useState } from 'react';
import { useBattery } from '../lib/battery';

/** Ambang peringatan charger: 20% muncul peringatan, 10% aplikasi terkunci. */
const WARN_LEVEL = 0.2;
const LOCK_LEVEL = 0.1;

function BatteryChargeIcon({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="7" width="16" height="10" rx="2.5" />
      <path d="M21 10.5v3" />
      <path d="M13.2 4.5 8.8 11h3.1l-1 4.5 4.6-6.8h-3.2z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Peringatan baterai lemah di atas semua layar:
 * - ≤20% dan tidak diisi daya: peringatan agar segera memasang charger.
 * - ≤10% dan tidak diisi daya: peringatan tegas dan seluruh aplikasi dikunci
 *   sampai perangkat terdeteksi terisi daya (charger tersambung).
 */
export function BatteryAlert() {
  const battery = useBattery();
  const [warnDismissed, setWarnDismissed] = useState(false);
  const lockRef = useRef<HTMLDivElement>(null);

  const percent = battery ? Math.round(battery.level * 100) : null;
  const charging = Boolean(battery?.charging);
  const critical = percent != null && !charging && battery!.level <= LOCK_LEVEL;
  const warn = percent != null && !charging && !critical && battery!.level <= WARN_LEVEL;

  // Peringatan 20% muncul lagi setelah daya tersambung atau baterai naik di atas 20%.
  useEffect(() => {
    if (charging || (battery && battery.level > WARN_LEVEL)) setWarnDismissed(false);
  }, [charging, battery]);

  // Saat terkunci, fokus pindah ke layar kunci dan pintasan papan ketik ditahan.
  useEffect(() => {
    if (!critical) return;
    lockRef.current?.focus();
    const blockKeys = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', blockKeys, true);
    window.addEventListener('keyup', blockKeys, true);
    return () => {
      window.removeEventListener('keydown', blockKeys, true);
      window.removeEventListener('keyup', blockKeys, true);
    };
  }, [critical]);

  if (critical) {
    return (
      <div
        className="batt-lock"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="batt-lock-title"
        aria-describedby="batt-lock-desc"
        ref={lockRef}
        tabIndex={-1}
      >
        <div className="batt-lock-card">
          <div className="batt-lock-icon">
            <BatteryChargeIcon size={44} />
          </div>
          <div className="batt-lock-badge">BATERAI KRITIS</div>
          <h2 id="batt-lock-title" className="batt-lock-title">
            Baterai {percent}% — pasang charger sekarang!
          </h2>
          <p id="batt-lock-desc" className="batt-lock-desc">
            Aplikasi dikunci sampai perangkat terisi daya. Sambungkan charger ke perangkat ini. Layar akan
            terbuka otomatis setelah daya masuk.
          </p>
          <div className="batt-lock-status" role="status">
            <span className="batt-lock-dot" aria-hidden="true" />
            Menunggu charger tersambung…
          </div>
        </div>
      </div>
    );
  }

  if (!warn || warnDismissed) return null;

  return (
    <div className="batt-alert" role="alertdialog" aria-modal="true" aria-labelledby="batt-alert-title">
      <div className="batt-alert-card">
        <div className="batt-alert-icon">
          <BatteryChargeIcon size={32} />
        </div>
        <div className="batt-alert-body">
          <h2 id="batt-alert-title" className="batt-alert-title">
            Baterai lemah ({percent}%)
          </h2>
          <p className="batt-alert-desc">
            Segera sambungkan charger. Jika baterai sampai 10%, aplikasi akan dikunci sampai perangkat terisi
            daya.
          </p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => setWarnDismissed(true)}>
          Mengerti
        </button>
      </div>
    </div>
  );
}
