/**
 * Log aktivitas kasir.
 *
 * Setiap aktivitas penting (login, transaksi, ubah produk, stok, pengaturan)
 * disimpan di localStorage bersama waktu, pengguna, IP publik, dan perangkat.
 * IP diambil dari layanan publik dan di-cache 10 menit supaya tidak memanggil
 * jaringan di setiap aktivitas. Saat offline, entri tetap tercatat dengan IP
 * terakhir yang diketahui.
 */
import { useEffect, useState } from 'react';

export type ActivityTone = 'info' | 'success' | 'warn';

export type ActivityEntry = {
  id: string;
  at: number;
  actor: string;
  action: string;
  detail: string;
  ip: string;
  device: string;
  tone: ActivityTone;
};

const LOG_KEY = 'kasir.activityLog.v1';
const IP_KEY = 'kasir.ipCache.v1';
const MAX_ENTRIES = 500;
const IP_TTL = 10 * 60 * 1000;
const ACTIVITY_EVENT = 'kasir:activity';
/** IP tidak diketahui: belum pernah online atau jaringan memblokir layanan IP. */
export const UNKNOWN_IP = 'tidak diketahui';

type IpCache = { ip: string; at: number };
type IpPayload = { ip?: unknown };

let currentIp = '';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function readActivityLog(): ActivityEntry[] {
  const list = readJson<unknown>(LOG_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is Partial<ActivityEntry> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : newId(),
      at: typeof item.at === 'number' && Number.isFinite(item.at) ? item.at : 0,
      actor: typeof item.actor === 'string' ? item.actor : 'Kasir',
      action: typeof item.action === 'string' ? item.action : 'Aktivitas',
      detail: typeof item.detail === 'string' ? item.detail : '',
      ip: typeof item.ip === 'string' ? item.ip : UNKNOWN_IP,
      device: typeof item.device === 'string' ? item.device : 'Perangkat tidak dikenal',
      tone: item.tone === 'success' || item.tone === 'warn' ? item.tone : 'info',
    }));
}

function writeActivityLog(entries: ActivityEntry[]): void {
  writeJson(LOG_KEY, entries.slice(0, MAX_ENTRIES));
  window.dispatchEvent(new CustomEvent(ACTIVITY_EVENT));
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Nama perangkat dari user agent, mis. "Android · Chrome". */
export function describeDevice(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (!ua) return 'Perangkat tidak dikenal';
  const platform = /android/i.test(ua)
    ? 'Android'
    : /iphone|ipad|ipod/i.test(ua)
      ? 'iOS'
      : /windows/i.test(ua)
        ? 'Windows'
        : /mac os x/i.test(ua)
          ? 'macOS'
          : /linux/i.test(ua)
            ? 'Linux'
            : 'Perangkat lain';
  const browser = /edg\//i.test(ua)
    ? 'Edge'
    : /opr\/|opera/i.test(ua)
      ? 'Opera'
      : /chrome|crios/i.test(ua)
        ? 'Chrome'
        : /firefox|fxios/i.test(ua)
          ? 'Firefox'
          : /safari/i.test(ua)
            ? 'Safari'
            : 'Browser lain';
  const mobile = /mobile|android|iphone/i.test(ua) ? 'Ponsel' : 'Komputer';
  return `${mobile} · ${platform} · ${browser}`;
}

function readIpCache(): IpCache | null {
  const cached = readJson<IpCache | null>(IP_KEY, null);
  return cached && typeof cached.ip === 'string' && cached.ip && Number.isFinite(cached.at) ? cached : null;
}

async function fetchJson(url: string): Promise<IpPayload | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as IpPayload;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** IP publik perangkat ini. Hasilnya di-cache; `force` memaksa permintaan baru. */
export async function getClientIp(force = false): Promise<string> {
  const cached = readIpCache();
  if (!force && cached && Date.now() - cached.at < IP_TTL) {
    currentIp = cached.ip;
    return cached.ip;
  }
  for (const url of ['https://api.ipify.org?format=json', 'https://api64.ipify.org?format=json']) {
    const payload = await fetchJson(url);
    const ip = typeof payload?.ip === 'string' ? payload.ip.trim() : '';
    if (ip) {
      currentIp = ip;
      writeJson(IP_KEY, { ip, at: Date.now() } satisfies IpCache);
      return ip;
    }
  }
  // Gagal menghubungi layanan IP: pakai cache lama bila ada.
  if (cached?.ip) {
    currentIp = cached.ip;
    return cached.ip;
  }
  return UNKNOWN_IP;
}

/** IP yang terakhir diketahui tanpa menunggu jaringan. */
export function currentClientIp(): string {
  if (!currentIp) currentIp = readIpCache()?.ip ?? '';
  return currentIp || UNKNOWN_IP;
}

export function getLastIpSeenAt(): number | null {
  const at = readIpCache()?.at;
  return typeof at === 'number' && Number.isFinite(at) ? at : null;
}

type RecordInput = {
  action: string;
  detail?: string;
  tone?: ActivityTone;
  actor?: string;
};

/** Catat satu aktivitas. IP diisi dari cache; bila kosong, diambil menyusul. */
export function recordActivity({ action, detail = '', tone = 'info', actor = 'Kasir' }: RecordInput): void {
  const entry: ActivityEntry = {
    id: newId(),
    at: Date.now(),
    actor: actor.trim() || 'Kasir',
    action,
    detail,
    ip: currentClientIp(),
    device: describeDevice(),
    tone,
  };
  writeActivityLog([entry, ...readActivityLog()]);

  if (entry.ip === UNKNOWN_IP) {
    void getClientIp().then((ip) => {
      if (!ip || ip === UNKNOWN_IP) return;
      const list = readActivityLog().map((item) => (item.id === entry.id ? { ...item, ip } : item));
      writeActivityLog(list);
    });
  }
}

export function clearActivityLog(): void {
  writeActivityLog([]);
}

function subscribeActivity(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === LOG_KEY) listener();
  };
  window.addEventListener(ACTIVITY_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(ACTIVITY_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Daftar log reaktif untuk halaman Log Aktivitas. */
export function useActivityLog(): ActivityEntry[] {
  const [entries, setEntries] = useState<ActivityEntry[]>(() => readActivityLog());
  useEffect(() => subscribeActivity(() => setEntries(readActivityLog())), []);
  return entries;
}
