import type { PaymentMethod } from '../types';

/** Label metode pembayaran yang dipakai di struk, laporan, dan mirror. */
export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

export function paymentLabel(method: PaymentMethod): string {
  return PAYMENT_LABEL[method] ?? 'Tunai';
}

/** Kelas badge metode pembayaran (tunai hijau, QRIS biru, transfer ungu). */
export function paymentBadge(method: PaymentMethod): string {
  return method === 'qris' ? 'badge-qris' : method === 'transfer' ? 'badge-transfer' : 'badge-green';
}
