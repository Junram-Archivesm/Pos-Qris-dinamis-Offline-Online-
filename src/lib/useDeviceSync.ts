/**
 * Menjaga data toko tetap sama di semua perangkat yang terpairing.
 * Aktif hanya saat ada sesi pairing (room token) dan server lokal terjangkau;
 * tanpa server, aplikasi tetap memakai localStorage seperti biasa.
 */
import { useEffect, useState } from 'react';
import { getRoomToken, subscribeRoomToken } from './lan';
import { notifyAppliedData } from './storage';
import {
  SYNC_KEYS,
  fetchSyncState,
  getDeviceId,
  hasJoinedBefore,
  markJoined,
  markSyncMeta,
  pushSync,
  readSyncMeta,
  setSyncStatus,
  subscribeSync,
  type SyncEntry,
} from './sync';

const POLL_MS = 1200;

const KEY_BY_NAME = SYNC_KEYS as Record<string, string>;

/**
 * Daftar yang isinya terus bertambah. Saat pairing pertama, isi lokal dan server
 * digabung agar tidak ada riwayat yang hilang. Katalog (produk, keranjang,
 * pengaturan) mengikuti server supaya produk yang sudah dihapus tidak muncul lagi.
 */
const MERGE_NAMES = new Set([
  'transactions',
  'finance',
  'notes',
  'ratings',
  'feedbacks',
  'stampCards',
  'members',
]);

function readLocal(): Record<string, string> {
  const map: Record<string, string> = {};
  Object.entries(SYNC_KEYS).forEach(([name, key]) => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) map[name] = raw;
    } catch {
      /* storage diblokir */
    }
  });
  return map;
}

function parseSafe(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function itemId(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const id = (item as { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

/**
 * Saat perangkat baru pertama kali pairing, gabungkan daftar dari kedua sisi
 * (id yang sama: versi server menang) supaya transaksi/produk lokal tidak hilang.
 */
function mergeList(localValue: unknown, serverValue: unknown): unknown {
  if (!Array.isArray(localValue) || !Array.isArray(serverValue)) return serverValue;
  const byId = new Map<string, unknown>();
  const loose: unknown[] = [];
  [...localValue, ...serverValue].forEach((item) => {
    const id = itemId(item);
    if (id) byId.set(id, item);
    else loose.push(item);
  });
  return [...byId.values(), ...loose];
}

export function useDeviceSync(): void {
  const [room, setRoom] = useState<string | null>(() => getRoomToken());

  useEffect(() => subscribeRoomToken(() => setRoom(getRoomToken())), []);

  useEffect(() => {
    if (!room) {
      setSyncStatus('off');
      return;
    }

    const deviceId = getDeviceId();
    let cancelled = false;
    let lastKnown = readLocal();
    let pollTimer = 0;

    const applyEntries = (entries: Record<string, SyncEntry>) => {
      const names = Object.keys(entries);
      if (names.length === 0) return;
      names.forEach((name) => {
        const key = KEY_BY_NAME[name];
        if (!key) return;
        try {
          localStorage.setItem(key, JSON.stringify(entries[name].value));
          lastKnown[name] = localStorage.getItem(key) ?? lastKnown[name];
        } catch {
          /* localStorage penuh */
        }
      });
      notifyAppliedData();
    };

    const flush = () => {
      const current = readLocal();
      const now = Date.now();
      const changed: Record<string, { value: unknown; at: number }> = {};
      Object.entries(current).forEach(([name, raw]) => {
        if (lastKnown[name] === raw) return;
        const value = parseSafe(raw);
        if (value === undefined) return;
        changed[name] = { value, at: now };
        lastKnown[name] = raw;
      });
      const names = Object.keys(changed);
      if (names.length === 0) return;
      void pushSync(deviceId, changed).then((ok) => {
        if (cancelled) return;
        if (ok) {
          markSyncMeta(changed);
          setSyncStatus('live');
        } else {
          // Coba lagi pada putaran berikutnya.
          names.forEach((name) => delete lastKnown[name]);
          setSyncStatus('offline');
        }
      });
    };

    void (async () => {
      setSyncStatus('connecting');
      const state = await fetchSyncState();
      if (cancelled) return;

      if (!state) {
        setSyncStatus('offline');
        return;
      }

      if (state.revision === 0) {
        // Server belum punya data: perangkat ini yang mengisi pertama kali.
        lastKnown = {};
      } else {
        const firstJoin = !hasJoinedBefore();
        const meta = readSyncMeta();
        const now = Date.now();
        const entries: Record<string, SyncEntry> = {};
        const pushBack: Record<string, { value: unknown; at: number }> = {};

        Object.entries(state.keys ?? {}).forEach(([name, entry]) => {
          if (!KEY_BY_NAME[name]) return;
          if (!entry || entry.deviceId === deviceId) return;

          if (firstJoin && MERGE_NAMES.has(name) && lastKnown[name] !== undefined) {
            const merged = mergeList(parseSafe(lastKnown[name]), entry.value);
            entries[name] = { ...entry, value: merged };
            if (JSON.stringify(merged) !== JSON.stringify(entry.value)) {
              pushBack[name] = { value: merged, at: now };
            }
            return;
          }

          if ((Number(entry.at) || 0) > (meta[name] ?? 0)) entries[name] = entry;
        });

        if (Object.keys(entries).length > 0) {
          applyEntries(entries);
          markSyncMeta(entries);
        }
        if (Object.keys(pushBack).length > 0) {
          const ok = await pushSync(deviceId, pushBack);
          if (ok) markSyncMeta(pushBack);
        }
        if (firstJoin) markJoined();
      }

      if (cancelled) return;
      setSyncStatus('live');
      flush();
      pollTimer = window.setInterval(flush, POLL_MS);
    })();

    const unsubscribe = subscribeSync(deviceId, {
      onReady: () => {
        if (!cancelled) setSyncStatus('live');
      },
      onState: (payload) => {
        if (cancelled) return;
        const meta = readSyncMeta();
        const entries: Record<string, SyncEntry> = {};
        Object.entries(payload.keys ?? {}).forEach(([name, entry]) => {
          if (!KEY_BY_NAME[name]) return;
          if (!entry || entry.deviceId === deviceId) return;
          if ((Number(entry.at) || 0) <= (meta[name] ?? 0)) return;
          entries[name] = entry;
        });
        if (Object.keys(entries).length > 0) {
          applyEntries(entries);
          markSyncMeta(entries);
        }
        setSyncStatus('live');
      },
      onError: () => {
        if (!cancelled) setSyncStatus('offline');
      },
    });

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      unsubscribe();
      setSyncStatus('off');
    };
  }, [room]);
}
