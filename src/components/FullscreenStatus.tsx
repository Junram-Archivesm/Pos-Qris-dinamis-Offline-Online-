import { useEffect, useState, type CSSProperties } from 'react';
import { isFullscreenActive } from '../lib/fullscreen';
import { useBattery } from '../lib/battery';
import { formatSpeedMbps, useConnectionSpeed } from '../lib/networkSpeed';

/**
 * Indikator baterai dan jaringan di pojok kanan atas saat layar penuh aktif.
 * Bilah status peramban ikut tersembunyi di mode layar penuh, jadi dua info
 * ini ditampilkan ulang oleh aplikasi. Hanya baca, tidak mengubah apa pun.
 */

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

function BatteryGlyph({ level, charging }: { level: number | null; charging: boolean }) {
  const ratio = level == null ? 0 : Math.max(0, Math.min(1, level));
  const fillScale = Math.max(0.02, ratio);
  const tone =
    level == null || charging ? 'ok' : level <= 0.15 ? 'low' : level <= 0.3 ? 'warn' : 'ok';
  return (
    <svg
      width="22"
      height="13"
      viewBox="0 0 24 14"
      aria-hidden="true"
      className={`fs-batt-glyph fs-batt-${tone}${charging ? ' is-charging' : ''}`}
      fill="none"
    >
      <rect x="1" y="1.5" width="19" height="11" rx="3" stroke="currentColor" strokeWidth="1.6" />
      <rect x="21.4" y="4.8" width="1.8" height="4.4" rx="0.9" fill="currentColor" />
      {level != null && (
        <rect
          className="fs-batt-fill"
          x="3"
          y="3.5"
          width="13"
          height="7"
          rx="1.5"
          fill="currentColor"
          style={{ '--batt-fill': fillScale } as CSSProperties}
        />
      )}
      {level != null && (
        <rect className="fs-batt-shine" x="4" y="4.4" width="10.5" height="1.5" rx="0.75" fill="#ffffff" />
      )}
      {charging && (
        <path className="fs-batt-bolt" d="M12.8 2.6 9 7.8h2.9L11 11.8l4.2-5.6h-3z" fill="currentColor" />
      )}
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
      className={`fs-net-glyph${online ? ' is-online' : ' is-offline'}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      {online ? (
        <>
          <path className="fs-net-arc fs-net-arc-1" d="M2 7.5a15 15 0 0 1 20 0" />
          <path className="fs-net-arc fs-net-arc-2" d="M5.5 11a10 10 0 0 1 13 0" />
          <path className="fs-net-arc fs-net-arc-3" d="M9 14.5a5 5 0 0 1 6 0" />
          <circle className="fs-net-dot" cx="12" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
        </>
      ) : (
        <>
          <path className="fs-net-arc" d="M2 7.5a15 15 0 0 1 8-3.8" />
          <path className="fs-net-arc" d="M14 4a15 15 0 0 1 8 3.5" />
          <path className="fs-net-arc" d="M5.5 11a10 10 0 0 1 4-2.4" />
          <path className="fs-net-arc" d="M14.5 8.8a10 10 0 0 1 4 2.2" />
          <path className="fs-net-arc" d="M9 14.5a5 5 0 0 1 6 0" />
          <circle className="fs-net-dot" cx="12" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
          <path className="fs-net-slash" d="M3 3l18 14" />
        </>
      )}
    </svg>
  );
}

export function FullscreenStatus({
  enabled,
  showSpeed = false,
  animated = true,
}: {
  enabled: boolean;
  showSpeed?: boolean;
  animated?: boolean;
}) {
  const active = useFullscreenActive();
  const battery = useBattery();
  const speedMbps = useConnectionSpeed(enabled && active && showSpeed);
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
  const speedLabel = network.online && showSpeed ? formatSpeedMbps(speedMbps) : null;
  const networkParts = speedLabel ? `${networkLabel} · ${speedLabel}` : networkLabel;

  return (
    <div
      className={`fs-status${animated ? ' animated' : ''}`}
      role="status"
      aria-label={`Indikator layar penuh. Baterai ${batteryLabel}. Jaringan ${networkParts}.`}
    >
      <span
        className={`fs-status-chip fs-status-battery${low ? ' is-low' : ''}${
          charging ? ' is-charging' : ''
        }`}
      >
        <BatteryGlyph level={battery?.level ?? null} charging={charging} />
        <span className="fs-value-pop" key={`batt-${percent ?? 'na'}`}>
          {percent != null ? `${percent}%` : '—'}
        </span>
      </span>
      <span className={`fs-status-chip fs-status-network${network.online ? '' : ' is-offline'}`}>
        <NetworkGlyph online={network.online} />
        <span>
          <span className="fs-value-pop" key={`net-${network.label}`}>
            {network.label}
          </span>
          {speedLabel ? (
            <span className="fs-speed fs-value-pop" key={`speed-${speedLabel}`}>
              {' '}
              · {speedLabel}
            </span>
          ) : null}
        </span>
      </span>
    </div>
  );
}
