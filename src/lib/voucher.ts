/**
 * Voucher diskon: kode unik, QR berbagi, dan hitungan potongan harga.
 *
 * Kasir membuat voucher (persen atau rupiah), membagikan kode/QR-nya, lalu
 * voucher dipakai di layar kasir untuk memotong tagihan. Data disimpan di
 * perangkat, jadi tetap berfungsi saat offline.
 */
import type { DiscountType, Voucher } from '../types';
import { rupiah, todayKey } from './format';

/** Huruf/angka tanpa karakter ambigu (tanpa 0/O/1/I). */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const VOUCHER_CODE_LENGTH = 6;
const CODE_PREFIX = 'VCH-';

export type VoucherInput = {
  /** Kode pilihan kasir; kosong = dibuat otomatis. */
  code?: string;
  discountType: DiscountType;
  value: number;
  minSpend?: number;
  expiresAt: string;
  maxUses?: number;
};

export function newVoucherCode(): string {
  let code = '';
  for (let i = 0; i < VOUCHER_CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return `${CODE_PREFIX}${code}`;
}

export function normalizeVoucherCode(raw: string): string {
  const value = raw.trim().toUpperCase();
  const match = value.match(/VCH-?([A-Z0-9]{6})/);
  return match ? `${CODE_PREFIX}${match[1]}` : value;
}

export function isVoucherCode(value: string): boolean {
  return /^VCH-[A-Z0-9]{6}$/.test(value);
}

/** Membaca kode voucher dari QR: tautan `#voucher=CODE`, URL penuh, atau kode mentah. */
export function readVoucherCode(raw: string): string | null {
  if (!raw) return null;
  const text = raw.trim();
  const hashMatch = text.match(/#voucher=([^&\s]+)/i);
  const candidate = hashMatch ? decodeURIComponent(hashMatch[1]) : text;
  const code = normalizeVoucherCode(candidate);
  return isVoucherCode(code) ? code : null;
}

export function voucherUrl(code: string): string {
  const path = window.location.pathname.replace(/\/+$/, '');
  return `${window.location.origin}${path}/#voucher=${code}`;
}

export type VoucherStatus = 'active' | 'reserved' | 'expired' | 'used';

export function voucherStatus(voucher: Voucher, today = todayKey()): VoucherStatus {
  if (voucher.expiresAt && voucher.expiresAt < today) return 'expired';
  if (voucher.maxUses > 0 && voucher.uses >= voucher.maxUses) return 'used';
  /* Sudah dipindai di kasir dan menunggu pembayaran: kunci selama itu. */
  if (voucher.reservedAt) return 'reserved';
  return 'active';
}

/** Potongan harga voucher untuk subtotal tertentu (0 bila minimal belanja belum tercapai). */
export function voucherDiscountFor(voucher: Voucher, subtotal: number): number {
  if (subtotal <= 0) return 0;
  if (voucher.minSpend > 0 && subtotal < voucher.minSpend) return 0;
  const raw =
    voucher.discountType === 'percent' ? (subtotal * voucher.value) / 100 : voucher.value;
  return Math.min(subtotal, Math.max(0, Math.round(raw)));
}

/** Label singkat potongan: "-25%" atau "-Rp 10.000". */
export function voucherLabel(voucher: Voucher): string {
  return voucher.discountType === 'percent' ? `-${voucher.value}%` : `-${rupiah(voucher.value)}`;
}

export function voucherStatusLabel(voucher: Voucher): string {
  const status = voucherStatus(voucher);
  if (status === 'expired') return 'Kadaluarsa';
  if (status === 'used') return 'Habis dipakai';
  if (status === 'reserved') return 'Terpakai • menunggu pembayaran';
  return voucher.maxUses > 0 ? `${voucher.uses}/${voucher.maxUses} dipakai` : 'Aktif';
}
