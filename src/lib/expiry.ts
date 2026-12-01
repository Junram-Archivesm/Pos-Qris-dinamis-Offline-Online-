/**
 * Kadaluarsa produk (opsional per produk).
 *
 * Produk dengan tanggal kadaluarsa akan memunculkan pengingat saat mendekati
 * tanggalnya (bawaan 7 hari) dan ikut tampil pada ringkasan tutup toko.
 */
import type { Product } from '../types';
import { formatDateOnly, todayKey } from './format';

/** Batas hari dianggap "mendekati kadaluarsa". */
export const EXPIRY_ALERT_DAYS = 7;

const NOTIFIED_KEY = 'kasir.expiryNotified.v1';

export type ExpiryState = 'none' | 'expired' | 'soon' | 'fresh';

export function daysUntil(dateKey: string, today = todayKey()): number {
  if (!dateKey) return Number.POSITIVE_INFINITY;
  const start = new Date(`${today}T00:00:00`).getTime();
  const end = new Date(`${dateKey}T00:00:00`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return Number.POSITIVE_INFINITY;
  return Math.round((end - start) / 86_400_000);
}

export function expiryState(
  product: Product,
  alertDays = EXPIRY_ALERT_DAYS,
  today = todayKey(),
): ExpiryState {
  if (!product.expiryDate) return 'none';
  const days = daysUntil(product.expiryDate, today);
  if (days < 0) return 'expired';
  if (days <= alertDays) return 'soon';
  return 'fresh';
}

/** Produk yang sudah lewat atau mendekati kadaluarsa, terdekat lebih dulu. */
export function expiringProducts(products: Product[], alertDays = EXPIRY_ALERT_DAYS): Product[] {
  return products
    .filter((product) => Boolean(product.expiryDate))
    .filter((product) => {
      const state = expiryState(product, alertDays);
      return state === 'soon' || state === 'expired';
    })
    .sort((a, b) => (a.expiryDate ?? '').localeCompare(b.expiryDate ?? ''));
}

/** Keterangan singkat umur simpan, mis. "3 hari lagi" atau "2 hari lalu". */
export function expiryLabel(product: Product, today = todayKey()): string {
  if (!product.expiryDate) return '-';
  const days = daysUntil(product.expiryDate, today);
  if (days < 0) return `lewat ${Math.abs(days)} hari`;
  if (days === 0) return 'hari ini';
  if (days === 1) return 'besok';
  return `${days} hari lagi`;
}

/** Tanggal ringkas untuk tabel/ringkasan, mis. "29 Nov 2026". */
export function expiryShortDate(dateKey: string): string {
  if (!dateKey) return '-';
  const date = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function expiryMessage(product: Product, today = todayKey()): string {
  const date = product.expiryDate ? formatDateOnly(product.expiryDate) : '-';
  const days = daysUntil(product.expiryDate ?? '', today);
  const title = days < 0 ? 'sudah kadaluarsa' : 'sudah mendekati masa kadaluarsa';
  return `${product.name} • kadaluarsa ${date} • ${title} (${expiryLabel(product, today)})`;
}

/** Penanda agar pengingat yang sama tidak muncul berulang setiap menit. */
export function readExpiryNotified(): Record<string, string> {
  try {
    const raw = localStorage.getItem(NOTIFIED_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const out: Record<string, string> = {};
    Object.entries(parsed ?? {}).forEach(([id, day]) => {
      if (typeof day === 'string') out[id] = day;
    });
    return out;
  } catch {
    return {};
  }
}

export function markExpiryNotified(ids: string[], day = todayKey()): void {
  if (!ids.length) return;
  try {
    const current = readExpiryNotified();
    ids.forEach((id) => {
      current[id] = day;
    });
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify(current));
  } catch {
    /* localStorage bisa diblokir */
  }
}
