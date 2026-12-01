/**
 * Deteksi alamat Wi-Fi (LAN) untuk perangkat lain.
 *
 * Pola ini mengikuti pendekatan Localhost QR: alamat loopback tidak bisa dibuka
 * HP, jadi hostname diganti IP LAN. Sumber alamat dicoba berurutan:
 * server lokal (`/api/info`) → IP manual yang disimpan → deteksi WebRTC.
 * Bila semuanya gagal, alamat asli dipakai apa adanya.
 */
import type { LanInfo } from './lan';

const IP_KEY = 'kasir.lanIp.v1';

/** Rentang IPv4 privat yang biasanya dipakai Wi-Fi rumah/kantor. */
const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

export type LanOriginSource = 'api' | 'manual' | 'detect' | 'host';

export const LAN_SOURCE_LABEL: Record<LanOriginSource, string> = {
  api: 'dari server lokal',
  manual: 'IP manual',
  detect: 'deteksi otomatis',
  host: 'alamat perangkat ini',
};

export function isLoopbackHost(host = window.location.hostname): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '0.0.0.0';
}

export function isValidLanIp(value: string): boolean {
  const ip = value.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return false;
  return ip.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255);
}

/** IP manual disimpan di perangkat ini saja, tidak pernah dikirim ke mana pun. */
export function getLanIpOverride(): string {
  try {
    return (localStorage.getItem(IP_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function setLanIpOverride(ip: string): void {
  try {
    if (ip.trim()) localStorage.setItem(IP_KEY, ip.trim());
    else localStorage.removeItem(IP_KEY);
  } catch {
    /* localStorage bisa diblokir */
  }
}

/** Ganti hostname dengan IP LAN, port/protokol tetap seperti halaman ini. */
export function buildLanOrigin(ip: string): string {
  const { protocol, port } = window.location;
  return `${protocol}//${ip.trim()}${port ? `:${port}` : ''}`;
}

/**
 * Deteksi IP LAN lewat WebRTC (tanpa server & tanpa izin khusus).
 * Browser modern menyamarkan kandidat host sebagai `xxx.local`, jadi hasil
 * `null` itu normal — di kasus itu pengguna mengisi IP manual.
 */
export async function detectLanIp(timeoutMs = 1600): Promise<string | null> {
  if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') return null;
  return new Promise<string | null>((resolve) => {
    let settled = false;
    let pc: RTCPeerConnection | null = null;
    const finish = (ip: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        pc?.close();
      } catch {
        /* abaikan */
      }
      resolve(ip);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    try {
      pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel('kasir-lan');
      pc.onicecandidate = (event) => {
        const text = event.candidate?.candidate ?? '';
        const candidates = text.match(/(?:\d{1,3}\.){3}\d{1,3}/g) ?? [];
        const found = candidates.find((ip) => PRIVATE_IPV4.test(ip) && isValidLanIp(ip));
        if (found) finish(found);
      };
      void pc
        .createOffer()
        .then((offer) => pc?.setLocalDescription(offer))
        .catch(() => finish(null));
    } catch {
      finish(null);
    }
  });
}

/**
 * Alamat yang bisa dibuka HP/tablet: IP LAN bila halaman dibuka lewat
 * localhost/127.0.0.1 — urutannya server lokal, IP manual, lalu WebRTC.
 */
export async function resolveLanOrigin(
  info: LanInfo | null,
): Promise<{ origin: string; source: LanOriginSource; detected: string | null }> {
  if (!isLoopbackHost()) {
    return { origin: window.location.origin, source: 'host', detected: null };
  }

  const fromServer = info?.lanUrls?.[0];
  if (fromServer) return { origin: fromServer, source: 'api', detected: null };

  const manual = getLanIpOverride();
  if (isValidLanIp(manual)) {
    return { origin: buildLanOrigin(manual), source: 'manual', detected: manual };
  }

  const detected = await detectLanIp();
  if (detected) return { origin: buildLanOrigin(detected), source: 'detect', detected };

  return { origin: window.location.origin, source: 'host', detected: null };
}
