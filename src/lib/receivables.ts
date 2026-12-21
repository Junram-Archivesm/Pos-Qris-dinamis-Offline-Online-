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

/**
 * Data lama: piutang yang dilunasi sebelum pembaruan tidak punya
 * `settledReceivableAt`. Transaksi biasa mencatat `paidAt` hampir bersamaan
 * dengan `createdAt`, sedangkan pelunasan piutang terjadi setelahnya, jadi
 * `paidAt` yang jelas lebih lambat dari `createdAt` dipakai sebagai penanda.
 */
const LEGACY_SETTLE_GAP_MS = 2000;

/** Waktu piutang dilunasi, termasuk fallback untuk data lama. */
export function settledReceivableAt(tx: Transaction): string | undefined {
  if (tx.paymentStatus !== 'paid') return undefined;
  if (tx.settledReceivableAt) return tx.settledReceivableAt;
  if (!tx.paidAt) return undefined;
  const paidTime = new Date(tx.paidAt).getTime();
  const createdTime = new Date(tx.createdAt).getTime();
  if (!Number.isFinite(paidTime) || !Number.isFinite(createdTime)) return undefined;
  return paidTime - createdTime > LEGACY_SETTLE_GAP_MS ? tx.paidAt : undefined;
}

/** Piutang lunas dari data lama yang belum punya `settledReceivableAt`. */
export function needsSettledReceivableMigration(tx: Transaction): boolean {
  return !tx.settledReceivableAt && Boolean(settledReceivableAt(tx));
}

/** Isi `settledReceivableAt` untuk piutang lunas dari data lama. */
export function migrateSettledReceivables(transactions: Transaction[]): Transaction[] {
  if (!transactions.some(needsSettledReceivableMigration)) return transactions;
  return transactions.map((tx) =>
    needsSettledReceivableMigration(tx) ? { ...tx, settledReceivableAt: tx.paidAt } : tx,
  );
}

/** Riwayat piutang yang sudah dilunasi, terbaru lebih dulu. */
export function settledList(transactions: Transaction[], limit = 8): Transaction[] {
  return transactions
    .map((tx) => ({ tx, at: settledReceivableAt(tx) }))
    .filter((entry): entry is { tx: Transaction; at: string } => Boolean(entry.at))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
    .map((entry) => entry.tx);
}

export function paymentLabel(method: PaymentMethod): string {
  return methodLabel(method);
}

export type ReceivableWaTemplateId = 'reminder' | 'friendly' | 'due';

/** Template pesan tagih piutang via WhatsApp. */
export const RECEIVABLE_WA_TEMPLATES: { id: ReceivableWaTemplateId; label: string }[] = [
  { id: 'reminder', label: 'Pengingat piutang' },
  { id: 'friendly', label: 'Pengingat ramah' },
  { id: 'due', label: 'Jatuh tempo' },
];

type ReceivableWaSource = Pick<Transaction, 'customer' | 'orderNo' | 'createdAt' | 'total'>;

/** Pesan pengingat piutang yang dibuka di chat WhatsApp pelanggan. */
export function receivableWhatsAppMessage(
  tx: ReceivableWaSource,
  settings: StoreSettings,
  templateId: ReceivableWaTemplateId = 'reminder',
): string {
  const name = tx.customer.trim() || 'Kak';
  const store = settings.name.trim() || 'toko kami';
  const info = settings.phone.trim() ? ` Info pembayaran: WhatsApp ${settings.phone.trim()}.` : '';
  const order = `Pesanan ${tx.orderNo} (${formatDateTime(tx.createdAt)}) sebesar ${rupiah(tx.total)}`;
  if (templateId === 'friendly') {
    return [
      `Halo ${name}, semoga harimu menyenangkan dari ${store}.`,
      `Kami ingin mengingatkan ${order} masih tercatat sebagai piutang.`,
      `Silakan lakukan pembayaran saat berkunjung atau balas pesan ini.${info}`,
      'Terima kasih sudah berbelanja.',
    ].join('\n');
  }
  if (templateId === 'due') {
    return [
      `Halo ${name}, ini pesan jatuh tempo dari ${store}.`,
      `${order} sudah jatuh tempo dan belum dilunasi.`,
      `Mohon segera lakukan pembayaran.${info}`,
      'Terima kasih atas kerja samanya.',
    ].join('\n');
  }
  return [
    `Halo ${name}, ini pengingat dari ${store}.`,
    `${order} masih tercatat sebagai piutang.`,
    `Silakan lakukan pembayaran saat berkunjung atau balas pesan ini untuk konfirmasi.${info}`,
    'Terima kasih.',
  ].join('\n');
}
