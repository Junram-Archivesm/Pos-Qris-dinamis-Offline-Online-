/**
 * Akses backend lokal Kasir Pro (server.mjs). Saat offline, semua data tetap
 * dibaca/ditulis ke localStorage; fungsi di sini hanya dipakai ketika server
 * bisa dihubungi.
 */

export type BackendStatus = 'checking' | 'online' | 'offline';

export type BackendSnapshot = {
  revision: number;
  updatedAt: number;
  hasState: boolean;
  state: {
    app?: string;
    version?: number;
    savedAt?: string;
    data?: Record<string, unknown>;
  } | null;
};

export type ServerSummary = {
  days: number;
  generatedAt: number;
  transactions: number;
  revenue: number;
  profit: number;
  average: number;
  method: { qris: number; cash: number };
  topProducts: { name: string; qty: number; revenue: number }[];
};

export type ServerAnalytics = {
  days: number;
  generatedAt: number;
  computeMs: number;
  cached: boolean;
  source: 'sinkron' | 'cadangan' | 'kosong';
  totals: {
    transactions: number;
    revenue: number;
    profit: number;
    itemsSold: number;
    average: number;
  };
  allTime: { transactions: number; revenue: number; profit: number };
  method: { qris: number; cash: number };
  daily: { date: string; revenue: number; profit: number; count: number }[];
  topProducts: { name: string; qty: number; revenue: number }[];
  lowStock: {
    threshold: number;
    count: number;
    items: { id: string; name: string; sku: string; stock: number }[];
  };
  monthly: {
    current: { month: string; revenue: number; profit: number };
    previous: { month: string; revenue: number; profit: number };
    deltaPercent: number | null;
  };
  bestDay: { date: string; revenue: number; profit: number; count: number } | null;
  worstDay: { date: string; revenue: number; profit: number; count: number } | null;
};

const LAST_SYNC_KEY = 'kasir.backendLastSync.v1';
const AUTO_KEY = 'kasir.backendAuto.v1';

/** Kunci localStorage yang ikut dicadangkan ke server. */
export const BACKUP_KEYS = {
  products: 'kasir.products.v1',
  transactions: 'kasir.transactions.v1',
  settings: 'kasir.settings.v1',
  finance: 'kasir.finance.v1',
  financeCategories: 'kasir.financeCategories.v1',
  notes: 'kasir.notes.v1',
  ratings: 'kasir.ratings.v1',
  feedbacks: 'kasir.feedbacks.v1',
  stampCards: 'kasir.stampCards.v1',
  members: 'kasir.members.v1',
} as const;

export function collectLocalData(): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  Object.entries(BACKUP_KEYS).forEach(([name, key]) => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) data[name] = JSON.parse(raw);
    } catch {
      /* lewati data yang rusak */
    }
  });
  return data;
}

export function restoreLocalData(data: Record<string, unknown>): number {
  let restored = 0;
  Object.entries(BACKUP_KEYS).forEach(([name, key]) => {
    if (!(name in data)) return;
    try {
      localStorage.setItem(key, JSON.stringify(data[name]));
      restored += 1;
    } catch {
      /* localStorage penuh atau diblokir */
    }
  });
  return restored;
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 4000): Promise<T | null> {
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

export async function checkBackend(): Promise<boolean> {
  const result = await request<{ ok?: boolean }>('/api/health', undefined, 2500);
  return Boolean(result?.ok);
}

export function readBackendSnapshot(): Promise<BackendSnapshot | null> {
  return request<BackendSnapshot>('/api/state');
}

export function pushBackendSnapshot(data: Record<string, unknown>): Promise<{ revision?: number } | null> {
  return request<{ revision?: number }>('/api/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
  });
}

export function fetchServerSummary(days = 30): Promise<ServerSummary | null> {
  return request<ServerSummary>(`/api/reports/summary?days=${days}`);
}

/**
 * Laporan agregat yang dihitung sekali di server lalu di-cache sampai data
 * berubah, sehingga perangkat tidak perlu memindai semua transaksi berulang.
 */
export function fetchServerAnalytics(days = 30, fresh = false): Promise<ServerAnalytics | null> {
  return request<ServerAnalytics>(`/api/analytics?days=${days}${fresh ? '&fresh=1' : ''}`);
}

export function getLastSync(): number | null {
  try {
    const raw = localStorage.getItem(LAST_SYNC_KEY);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export function setLastSync(at: number): void {
  try {
    localStorage.setItem(LAST_SYNC_KEY, String(at));
  } catch {
    /* ignore */
  }
}

export function isAutoBackupEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAutoBackup(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
}
