/**
 * Rekap shift kasir.
 *
 * Shift aktif dicatat sejak kasir dibuka. Saat "Tutup Kasir" selesai, ringkasan
 * shift (omzet, metode bayar, laba, uang dihitung, selisih) disimpan sebagai
 * riwayat dan shift baru dimulai. Semua data ada di localStorage perangkat.
 */
import { useEffect, useState } from 'react';
import type { FinanceEntry, Transaction } from '../types';
import { transactionProfit } from './finance';
import { todayKey } from './format';

export type ActiveShift = {
  startedAt: number;
  cashier: string;
  /** Modal kembalian di laci saat Buka Kasir — acuan rekonsiliasi tutup shift. */
  openingCash: number;
};

export type ShiftRecord = {
  id: string;
  startedAt: number;
  endedAt: number;
  cashier: string;
  transactions: number;
  revenue: number;
  cash: number;
  qris: number;
  transfer: number;
  change: number;
  profit: number;
  expense: number;
  /** Modal kembalian di laci saat shift dibuka. */
  openingCash?: number;
  /** Tunai yang seharusnya ada di laci: modal awal + transaksi tunai. */
  expectedCash?: number;
  countedCash: number;
  difference: number;
  /** Bukti foto uang laci (data URL) — opsional, diambil saat tutup kasir. */
  drawerPhoto?: string;
};

const ACTIVE_KEY = 'kasir.shiftActive.v1';
const HISTORY_KEY = 'kasir.shiftHistory.v1';
const MAX_HISTORY = 100;
/** Shift lebih tua dari ini dianggap sudah lewat; shift baru dibuat. */
const MAX_SHIFT_MS = 16 * 60 * 60 * 1000;
const SHIFT_EVENT = 'kasir:shift';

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
  window.dispatchEvent(new CustomEvent(SHIFT_EVENT));
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `shift-${Date.now()}`;
}

export function readActiveShift(): ActiveShift | null {
  const value = readJson<Partial<ActiveShift> | null>(ACTIVE_KEY, null);
  if (!value || !Number.isFinite(value.startedAt)) return null;
  if (typeof value.openingCash !== 'number' || !Number.isFinite(value.openingCash)) return null;
  if (Date.now() - (value.startedAt as number) >= MAX_SHIFT_MS) return null;
  return {
    startedAt: value.startedAt as number,
    cashier: value.cashier || '',
    openingCash: Math.max(0, Math.round(value.openingCash)),
  };
}

/**
 * Buka kasir / mulai shift baru dengan modal kembalian di laci. Saldo ini
 * dipakai sebagai acuan rekonsiliasi saat Tutup Kasir.
 */
export function openShift(input: { cashier: string; openingCash: number }): ActiveShift {
  const next: ActiveShift = {
    startedAt: Date.now(),
    cashier: input.cashier || 'Kasir',
    openingCash: Math.max(0, Math.round(input.openingCash || 0)),
  };
  writeJson(ACTIVE_KEY, next);
  return next;
}

/** Ambil shift aktif terbaru bila masih berlaku; tidak membuat shift tanpa modal awal. */
export function ensureActiveShift(cashier: string): ActiveShift | null {
  const current = readActiveShift();
  if (!current) return null;
  if (current.cashier !== cashier && cashier) {
    const updated = { ...current, cashier };
    writeJson(ACTIVE_KEY, updated);
    return updated;
  }
  return current;
}

export function readShiftHistory(): ShiftRecord[] {
  const list = readJson<unknown>(HISTORY_KEY, []);
  if (!Array.isArray(list)) return [];
  const num = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return list
    .filter((item): item is Partial<ShiftRecord> => Boolean(item) && typeof item === 'object')
    .map((item) => {
      const startedAt = num(item.startedAt);
      const endedAt = num(item.endedAt);
      const record: ShiftRecord = {
        id: typeof item.id === 'string' && item.id ? item.id : newId(),
        startedAt,
        endedAt,
        cashier: typeof item.cashier === 'string' ? item.cashier : '',
        transactions: num(item.transactions),
        revenue: num(item.revenue),
        cash: num(item.cash),
        qris: num(item.qris),
        transfer: num(item.transfer),
        change: num(item.change),
        profit: num(item.profit),
        expense: num(item.expense),
        countedCash: num(item.countedCash),
        difference: num(item.difference),
      };
      if (typeof item.openingCash === 'number' && Number.isFinite(item.openingCash)) {
        record.openingCash = item.openingCash;
      }
      if (typeof item.expectedCash === 'number' && Number.isFinite(item.expectedCash)) {
        record.expectedCash = item.expectedCash;
      }
      if (typeof item.drawerPhoto === 'string' && item.drawerPhoto.startsWith('data:image/')) {
        record.drawerPhoto = item.drawerPhoto;
      }
      return record;
    })
    .filter((item) => item.startedAt > 0);
}

export type ShiftSummary = {
  transactions: number;
  revenue: number;
  cash: number;
  qris: number;
  transfer: number;
  change: number;
  profit: number;
  expense: number;
};

/** Ringkasan transaksi dan pengeluaran dalam rentang shift. */
export function summarizeShift(
  transactions: Transaction[],
  financeEntries: FinanceEntry[],
  from: number,
  to = Date.now(),
): ShiftSummary {
  const inRange = (iso: string | undefined) => {
    if (!iso) return false;
    const at = new Date(iso).getTime();
    return at >= from && at <= to;
  };
  // Pengeluaran manual mengikuti waktu catatannya (createdAt) supaya masuk ke shift
  // yang sedang berjalan. Bila createdAt tidak ada, pakai tanggal catatannya per hari
  // kalender (tanggal disimpan pada jam 12 siang, bukan jam transaksi).
  const fromDay = todayKey(new Date(from).toISOString());
  const toDay = todayKey(new Date(to).toISOString());
  const inDayRange = (iso: string | undefined) => {
    if (!iso) return false;
    const day = todayKey(iso);
    return day >= fromDay && day <= toDay;
  };
  // Omzet, laba, dan jumlah transaksi mengikuti waktu uang masuk (paidAt):
  // pelunasan piutang masuk ke shift saat dibayar, bukan saat pesanan dibuat,
  // dan pesanan belum lunas tidak dihitung sebagai penjualan shift.
  const paidList = transactions.filter((tx) => tx.paymentStatus !== 'unpaid' && inRange(tx.paidAt || tx.createdAt));
  const methodTotal = (method: string) =>
    paidList.reduce((sum, tx) => {
      if (tx.payments?.length) {
        return (
          sum +
          tx.payments
            .filter((part) => part.method === method)
            .reduce((partSum, part) => partSum + part.amount, 0)
        );
      }
      return tx.method === method ? sum + tx.total : sum;
    }, 0);
  const expense = financeEntries
    .filter((entry) => (entry.createdAt ? inRange(entry.createdAt) : inDayRange(entry.date)))
    .filter((entry) => entry.type === 'expense')
    .reduce((sum, entry) => sum + entry.amount, 0);
  return {
    transactions: paidList.length,
    revenue: paidList.reduce((sum, tx) => sum + tx.total, 0),
    cash: methodTotal('cash'),
    qris: methodTotal('qris'),
    transfer: methodTotal('transfer'),
    change: paidList.reduce((sum, tx) => sum + (tx.change ?? 0), 0),
    profit: paidList.reduce((sum, tx) => sum + transactionProfit(tx), 0),
    expense,
  };
}

/**
 * Tutup shift aktif: simpan ringkasannya ke riwayat, lalu mulai shift baru.
 * Dipanggil saat kasir menekan "Balance Tunai".
 */
export function closeActiveShift(input: {
  transactions: Transaction[];
  financeEntries: FinanceEntry[];
  countedCash: number;
  cashier: string;
  /** Foto uang laci (data URL) yang disimpan sebagai bukti shift. */
  drawerPhoto?: string;
  /** Batas akhir rentang shift; default waktu sekarang. */
  at?: number;
}): ShiftRecord | null {
  const active = readActiveShift();
  if (!active) return null;
  const endedAt = input.at ?? Date.now();
  const summary = summarizeShift(input.transactions, input.financeEntries, active.startedAt, endedAt);
  const openingCash = Math.max(0, Math.round(active.openingCash || 0));
  // Acuan rekonsiliasi: modal kembalian awal + seluruh transaksi tunai shift.
  const expectedCash = openingCash + summary.cash;
  const countedCash = Math.max(0, Math.round(input.countedCash));
  const record: ShiftRecord = {
    id: newId(),
    startedAt: active.startedAt,
    endedAt,
    cashier: input.cashier || active.cashier,
    ...summary,
    openingCash,
    expectedCash,
    countedCash,
    difference: countedCash - expectedCash,
    drawerPhoto: input.drawerPhoto || undefined,
  };
  writeJson(HISTORY_KEY, [record, ...readShiftHistory()].slice(0, MAX_HISTORY));
  // Shift ditutup: kasir berikutnya wajib Buka Kasir lagi dengan modal awal.
  writeJson(ACTIVE_KEY, null);
  return record;
}

export function useShiftState(): { active: ActiveShift | null; history: ShiftRecord[] } {
  const [state, setState] = useState(() => ({ active: readActiveShift(), history: readShiftHistory() }));
  useEffect(() => {
    const sync = () => setState({ active: readActiveShift(), history: readShiftHistory() });
    window.addEventListener(SHIFT_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SHIFT_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return state;
}

/** Label jam:menit dari cap waktu, mis. "08.15". */
export function clockOf(at: number): string {
  return new Date(at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace(':', '.');
}

/** Lama shift dalam jam dan menit, mis. "3j 20m". */
export function durationOf(from: number, to = Date.now()): string {
  const minutes = Math.max(0, Math.round((to - from) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${rest}m`;
  return `${hours}j ${rest}m`;
}

/** Tanggal singkat untuk riwayat, mis. "14 Des 2026". */
export function dateOf(at: number): string {
  return new Date(at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function isToday(at: number): boolean {
  if (!Number.isFinite(at)) return false;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return false;
  return todayKey(date.toISOString()) === todayKey();
}
