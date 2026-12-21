import { useEffect, useState } from 'react';
import { isFullscreenActive } from '../lib/fullscreen';

/**
 * Indikator baterai dan jaringan di pojok kanan atas saat layar penuh aktif.
 * Bilah status peramban ikut tersembunyi di mode layar penuh, jadi dua info
 * ini ditampilkan ulang oleh aplikasi. Hanya baca, tidak mengubah apa pun.
 */

type BatteryState = { level: number; charging: boolean } | null;

type BatteryManagerLike = EventTarget & {
  level: number;
  charging: boolean;
};

type NetworkState = { online: boolean; label: string };

type ConnectionLike = {
  type?: string;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

function connectionOf(): ConnectionLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: ConnectionLike }).connection;
}

function readNetwork(): NetworkState {
  if (typeof navigator === 'undefined') return { online: true, label: 'Online' };
  const online = navigator.onLine;
  if (!online) return { online: false, label: 'Offline' };
  const connection = connectionOf();
  const type = (connection?.type ?? '').toLowerCase();
  const effective = (connection?.effectiveType ?? '').toLowerCase();
  if (type === 'wifi') return { online: true, label: 'WiFi' };
  if (type === 'ethernet') return { online: true, label: 'Kabel' };
  if (type === 'cellular') {
    return { online: true, label: effective ? `Seluler ${effective.toUpperCase()}` : 'Seluler' };
  }
  if (effective) return { online: true, label: effective.toUpperCase() };
  return { online: true, label: 'Online' };
}

function useFullscreenActive(): boolean {
  const [active, setActive] = useState(() => isFullscreenActive());
  useEffect(() => {
    const update = () => setActive(isFullscreenActive());
    update();
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
    };
  }, []);
  return active;
}

function useBattery(): BatteryState {
  const [battery, setBattery] = useState<BatteryState>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') return;
    let manager: BatteryManagerLike | null = null;
    let cancelled = false;
    const update = () => {
      if (!cancelled && manager) {
        setBattery({ level: manager.level, charging: manager.charging });
      }
    };
    nav
      .getBattery()
      .then((item) => {
        if (cancelled) return;
        manager = item;
        update();
        item.addEventListener('levelchange', update);
        item.addEventListener('chargingchange', update);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (manager) {
        manager.removeEventListener('levelchange', update);
        manager.removeEventListener('chargingchange', update);
      }
    };
  }, []);
  return battery;
}

function BatteryGlyph({ level, charging }: { level: number | null; charging: boolean }) {
  const ratio = level == null ? 0 : Math.max(0, Math.min(1, level));
  const fillWidth = Math.max(1.5, 13 * ratio);
  const tone =
    level == null || charging ? 'ok' : level <= 0.15 ? 'low' : level <= 0.3 ? 'warn' : 'ok';
  return (
    <svg
      width="22"
      height="13"
      viewBox="0 0 24 14"
      aria-hidden="true"
      className={`fs-batt-${tone}`}
      fill="none"
    >
      <rect x="1" y="1.5" width="19" height="11" rx="3" stroke="currentColor" strokeWidth="1.6" />
      <rect x="21.4" y="4.8" width="1.8" height="4.4" rx="0.9" fill="currentColor" />
      {level != null && <rect x="3" y="3.5" width={fillWidth} height="7" rx="1.5" fill="currentColor" />}
      {charging && <path d="M12.8 2.6 9 7.8h2.9L11 11.8l4.2-5.6h-3z" fill="currentColor" />}
    </svg>
  );
}

function NetworkGlyph({ online }: { online: boolean }) {
  return (
    <svg
      width="15"
      height="13"
      viewBox="0 0 24 20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      {online ? (
        <>
          <path d="M2 7.5a15 15 0 0 1 20 0" />
          <path d="M5.5 11a10 10 0 0 1 13 0" />
          <path d="M9 14.5a5 5 0 0 1 6 0" />
          <circle cx="12" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
        </>
      ) : (
        <>
          <path d="M2 7.5a15 15 0 0 1 8-3.8" />
          <path d="M14 4a15 15 0 0 1 8 3.5" />
          <path d="M5.5 11a10 10 0 0 1 4-2.4" />
          <path d="M14.5 8.8a10 10 0 0 1 4 2.2" />
          <path d="M9 14.5a5 5 0 0 1 6 0" />
          <circle cx="12" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
          <path d="M3 3l18 14" />
        </>
      )}
    </svg>
  );
}

export function FullscreenStatus({ enabled }: { enabled: boolean }) {
  const active = useFullscreenActive();
  const battery = useBattery();
  const [network, setNetwork] = useState<NetworkState>(() => readNetwork());

  useEffect(() => {
    const update = () => setNetwork(readNetwork());
    const connection = connectionOf();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    connection?.addEventListener?.('change', update);
    update();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      connection?.removeEventListener?.('change', update);
    };
  }, []);

  if (!enabled || !active) return null;

  const percent = battery ? Math.round(battery.level * 100) : null;
  const charging = Boolean(battery?.charging);
  const low = percent != null && !charging && percent <= 20;
  const batteryLabel = battery
    ? `${percent}%${charging ? ' (diisi daya)' : ''}`
    : 'tidak tersedia di peramban ini';
  const networkLabel = network.online ? `Online (${network.label})` : 'Offline';

  return (
    <div
      className="fs-status"
      role="status"
      aria-label={`Indikator layar penuh. Baterai ${batteryLabel}. Jaringan ${networkLabel}.`}
    >
      <span className={`fs-status-chip fs-status-battery${low ? ' is-low' : ''}`}>
        <BatteryGlyph level={battery?.level ?? null} charging={charging} />
        <span>{percent != null ? `${percent}%` : '—'}</span>
      </span>
      <span className={`fs-status-chip fs-status-network${network.online ? '' : ' is-offline'}`}>
        <NetworkGlyph online={network.online} />
        <span>{network.label}</span>
      </span>
    </div>
  );
}
