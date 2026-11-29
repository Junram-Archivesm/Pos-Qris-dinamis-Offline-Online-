/**
 * Sinkronisasi data toko antar perangkat yang terpairing lewat server lokal.
 * Tanpa SQL: server menyimpan JSON, dan setiap kelompok data punya stempel waktu
 * sendiri sehingga perangkat yang mengubah produk tidak menimpa catatan yang
 * diubah perangkat lain. Perubahan dikirim lewat HTTP lalu dicerminkan live ke
 * perangkat lain memakai Server-Sent Events.
 */
import { BACKUP_KEYS } from './backend';

/** Kelompok data yang ikut dicerminkan antar perangkat. */
export const SYNC_KEYS = {
  ...BACKUP_KEYS,
  cart: 'kasir.cart.v1',
  discountType: 'kasir.discountType.v1',
  discountValue: 'kasir.discountValue.v1',
  customer: 'kasir.customer.v1',
} as const;

export type SyncEntry = { value: unknown; at: number; deviceId?: string; updatedAt?: number };
export type SyncState = { revision: number; updatedAt: number; keys: Record<string, SyncEntry> };
export type SyncStatus = 'off' | 'connecting' | 'live' | 'offline';

const DEVICE_KEY = 'kasir.deviceId.v1';
const META_KEY = 'kasir.syncMeta.v1';
const JOINED_KEY = 'kasir.syncJoined.v1';

export function getDeviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved) return saved;
    const id = `dev-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'perangkat';
  }
}

/** Waktu (stempel) terakhir tiap kelompok data yang sudah dikenal perangkat ini. */
export function readSyncMeta(): Record<string, number> {
  try {
    const raw = localStorage.getItem(META_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const meta: Record<string, number> = {};
    Object.entries(parsed ?? {}).forEach(([name, value]) => {
      const at = Number(value);
      if (Number.isFinite(at)) meta[name] = at;
    });
    return meta;
  } catch {
    return {};
  }
}

export function markSyncMeta(entries: Record<string, { at: number }>): void {
  try {
    const meta = readSyncMeta();
    Object.entries(entries).forEach(([name, entry]) => {
      meta[name] = Math.max(meta[name] ?? 0, Number(entry.at) || 0);
    });
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    /* ignore */
  }
}

export function hasJoinedBefore(): boolean {
  try {
    return Boolean(localStorage.getItem(JOINED_KEY));
  } catch {
    return false;
  }
}

export function markJoined(): void {
  try {
    localStorage.setItem(JOINED_KEY, new Date().toISOString());
  } catch {
    /* ignore */
  }
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 5000): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, { ...init, signal: controller.signal, cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function fetchSyncState(): Promise<SyncState | null> {
  return request<SyncState>('/api/sync');
}

export async function pushSync(
  deviceId: string,
  keys: Record<string, { value: unknown; at: number }>,
): Promise<boolean> {
  if (Object.keys(keys).length === 0) return true;
  const result = await request<{ ok?: boolean }>('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, keys }),
  });
  return Boolean(result?.ok);
}

/** Berlangganan perubahan dari perangkat lain (SSE, auto-reconnect). */
export function subscribeSync(
  deviceId: string,
  handlers: {
    onState: (state: { revision: number; updatedAt: number; from?: string; keys: Record<string, SyncEntry> }) => void;
    onReady?: () => void;
    onError?: () => void;
  },
): () => void {
  let source: EventSource;
  try {
    source = new EventSource(`/api/sync/events?device=${encodeURIComponent(deviceId)}`);
  } catch {
    handlers.onError?.();
    return () => undefined;
  }

  source.addEventListener('ready', () => handlers.onReady?.());
  source.addEventListener('state', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent<string>).data) as {
        revision?: number;
        updatedAt?: number;
        from?: string;
        keys?: Record<string, SyncEntry>;
      };
      if (!data?.keys) return;
      handlers.onState({
        revision: Number(data.revision) || 0,
        updatedAt: Number(data.updatedAt) || 0,
        from: data.from,
        keys: data.keys,
      });
    } catch {
      /* abaikan payload rusak */
    }
  });
  source.onerror = () => handlers.onError?.();

  return () => source.close();
}

/* ---------- Status sinkronisasi (dibaca panel Multi-Perangkat) ---------- */
let currentStatus: SyncStatus = 'off';
const statusListeners = new Set<(status: SyncStatus) => void>();

export function getSyncStatus(): SyncStatus {
  return currentStatus;
}

export function setSyncStatus(status: SyncStatus): void {
  if (currentStatus === status) return;
  currentStatus = status;
  statusListeners.forEach((listener) => listener(status));
}

export function subscribeSyncStatus(listener: (status: SyncStatus) => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}
