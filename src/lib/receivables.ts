/**
 * Piutang: transaksi yang disimpan lewat tombol "Bayar Nanti" belum punya
 * pembayaran. Statusnya bisa dilihat, dibayar, dan dihitung terpisah dari
 * transaksi lunas tanpa mengubah data transaksi lama.
 */
import type { PaymentMethod, Transaction } from '../types';
import { paymentLabel as methodLabel } from './payment';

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
