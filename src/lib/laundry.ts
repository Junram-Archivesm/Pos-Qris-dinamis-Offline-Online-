/**
 * Mode laundry: alur status cucian dan template pesan WhatsApp saat cucian
 * siap diambil. Alur ini terpisah dari antrean penyiapan dapur biasa.
 */
import type { LaundryStatus, StoreSettings, Transaction } from '../types';
import { formatDateTime, rupiah } from './format';

export type { LaundryStatus };

export const LAUNDRY_STATUS_LABEL: Record<LaundryStatus, string> = {
  received: 'Diterima',
  washing: 'Dicuci',
  drying: 'Dikeringkan',
  ironing: 'Disetrika',
  ready: 'Siap diambil',
  done: 'Sudah diambil',
};

/** Keterangan singkat tiap tahap cucian. */
export const LAUNDRY_STATUS_HINT: Record<LaundryStatus, string> = {
  received: 'Cucian sudah diterima & ditimbang',
  washing: 'Sedang dicuci',
  drying: 'Sedang dikeringkan',
  ironing: 'Sedang disetrika / dilipat',
  ready: 'Bersih & siap diambil pelanggan',
  done: 'Sudah diambil pelanggan',
};

export const LAUNDRY_STATUS_ORDER: LaundryStatus[] = [
  'received',
  'washing',
  'drying',
  'ironing',
  'ready',
  'done',
];

/** Tahap berikutnya dalam alur laundry. */
export function nextLaundryStatus(status: LaundryStatus): LaundryStatus | null {
  const index = LAUNDRY_STATUS_ORDER.indexOf(status);
  return index >= 0 && index < LAUNDRY_STATUS_ORDER.length - 1
    ? LAUNDRY_STATUS_ORDER[index + 1]
    : null;
}

/** Tahap sebelumnya dalam alur laundry. */
export function prevLaundryStatus(status: LaundryStatus): LaundryStatus | null {
  const index = LAUNDRY_STATUS_ORDER.indexOf(status);
  return index > 0 ? LAUNDRY_STATUS_ORDER[index - 1] : null;
}

export const DEFAULT_LAUNDRY_WA_TEMPLATE = [
  'Halo {nama}, cucian Anda di {toko} sudah selesai dan siap diambil. 🧺',
  '',
  'No. pesanan: {nomor}',
  'Total: {total}',
  '',
  'Silakan ambil di {toko}. Terima kasih!',
].join('\n');

export function laundryStatusOf(tx: Transaction): LaundryStatus | undefined {
  return tx.laundryStatus;
}

/** Transaksi yang masuk alur laundry (bukan antrean penyiapan biasa). */
export function isLaundryOrder(tx: Transaction): boolean {
  return Boolean(tx.laundryStatus);
}

/** Isi pesan WhatsApp siap kirim dengan data transaksi & toko. */
export function laundryWhatsAppMessage(
  tx: Transaction,
  settings: Pick<StoreSettings, 'name' | 'laundryWaTemplate'>,
): string {
  const name = tx.customer.trim() || 'Kak';
  const store = settings.name.trim() || 'toko kami';
  const template = settings.laundryWaTemplate?.trim() || DEFAULT_LAUNDRY_WA_TEMPLATE;
  const number = tx.queueNo?.trim() || tx.orderNo;
  const status = tx.laundryStatus ? LAUNDRY_STATUS_LABEL[tx.laundryStatus] : '-';
  // Pakai fungsi pengganti agar karakter khusus seperti "$&" pada nama toko/pelanggan
  // tidak ditafsirkan sebagai pola penggantian string.
  return template
    .replace(/\{\{\s*nama\s*\}\}|\{\s*nama\s*\}|\[nama\]/gi, () => name)
    .replace(/\{\{\s*nomor\s*\}\}|\{\s*nomor\s*\}|\[nomor\]/gi, () => number)
    .replace(/\{\{\s*toko\s*\}\}|\{\s*toko\s*\}|\[toko\]/gi, () => store)
    .replace(/\{\{\s*total\s*\}\}|\{\s*total\s*\}|\[total\]/gi, () => rupiah(tx.total))
    .replace(/\{\{\s*status\s*\}\}|\{\s*status\s*\}|\[status\]/gi, () => status)
    .replace(/\{\{\s*tanggal\s*\}\}|\{\s*tanggal\s*\}|\[tanggal\]/gi, () => formatDateTime(tx.createdAt));
}
