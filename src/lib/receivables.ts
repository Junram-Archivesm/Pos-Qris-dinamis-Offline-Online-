/**
 * Piutang: transaksi yang disimpan lewat tombol "Bayar Nanti" belum punya
 * pembayaran. Statusnya bisa dilihat, dibayar, dan dihitung terpisah dari
 * transaksi lunas tanpa mengubah data transaksi lama.
 */
import type { PaymentMethod, StoreSettings, Transaction } from '../types';
import { paymentLabel as methodLabel } from './payment';
import { formatDateTime, rupiah } from './format';

export type ReceivableStatus = 'unpaid' | 'paid';

export function isUnpaid(tx: Transaction): boolean {
  return tx.paymentStatus === 'unpaid';
}

export function receivableStatus(tx: Transaction): ReceivableStatus {
  return isUnpaid(tx) ? 'unpaid' : 'paid';
}

export const RECEIVABLE_STATUS_LABEL: Record<ReceivableStatus, string> = {
  unpaid: 'Belum dibayar',
  paid: 'Lunas',
};

export function receivableList(transactions: Transaction[]): Transaction[] {
  return transactions
    .filter(isUnpaid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function receivableTotal(list: Transaction[]): number {
  return list.reduce((sum, tx) => sum + tx.total, 0);
}

/** Riwayat piutang yang sudah dilunasi, terbaru lebih dulu. */
export function settledList(transactions: Transaction[], limit = 8): Transaction[] {
  return transactions
    .filter((tx) => tx.paymentStatus === 'paid' && Boolean(tx.paidAt))
    .sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? ''))
    .slice(0, limit);
}

export function paymentLabel(method: PaymentMethod): string {
  return methodLabel(method);
}

/** Pesan pengingat piutang yang dibuka di chat WhatsApp pelanggan. */
export function receivableWhatsAppMessage(tx: Transaction, settings: StoreSettings): string {
  const name = tx.customer.trim() || 'Kak';
  const store = settings.name.trim() || 'toko kami';
  const lines = [
    `Halo ${name}, ini pengingat dari ${store}.`,
    `Pesanan ${tx.orderNo} (${formatDateTime(tx.createdAt)}) masih tercatat sebagai piutang dengan total ${rupiah(tx.total)}.`,
    'Silakan lakukan pembayaran saat berkunjung atau balas pesan ini untuk konfirmasi.',
  ];
  if (settings.phone.trim()) lines.push(`Info pembayaran: WhatsApp ${settings.phone.trim()}.`);
  lines.push('Terima kasih.');
  return lines.join('\n');
}
