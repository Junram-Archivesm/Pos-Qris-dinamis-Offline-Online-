/**
 * Label & aturan antrean pesanan: jenis pesanan, status dapur, nomor antrean,
 * dan penyaring pesanan hari ini.
 */
import type { OrderStatus, OrderType, Transaction } from '../types';
import { todayKey } from './format';

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  'dine-in': 'Makan di tempat',
  'take-away': 'Bawa pulang',
  online: 'Pesanan online',
};

/** Pesanan dari marketplace: jenis pesanan online dan nama platform terisi. */
export function isMarketplaceOrder(
  tx: Pick<Transaction, 'orderType' | 'platformName'>,
): boolean {
  return tx.orderType === 'online' && Boolean((tx.platformName ?? '').trim());
}

/** Nama marketplace pesanan (kosong bila bukan pesanan marketplace). */
export function marketplaceNameOf(tx: Pick<Transaction, 'orderType' | 'platformName'>): string {
  return tx.orderType === 'online' ? (tx.platformName ?? '').trim() : '';
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  queued: 'Antrean',
  working: 'Sedang dikerjakan',
  ready: 'Siap diambil kasir',
  done: 'Sudah diambil',
};

export const ORDER_STATUS_ORDER: OrderStatus[] = ['queued', 'working', 'ready', 'done'];

/** Kasir hanya boleh menyerahkan pesanan yang sudah matang (ditandai dapur). */
export const CASHIER_PICKUP_FROM: OrderStatus = 'ready';

/** Status awal untuk tampilan dapur. */
export const DEFAULT_ORDER_STATUS: OrderStatus = 'queued';

/** Awalan nomor antrean per jenis pesanan: makan di tempat A, bawa pulang TW, online OL. */
export function queuePrefix(orderType: OrderType): string {
  if (orderType === 'take-away') return 'TW';
  if (orderType === 'online') return 'OL';
  return 'A';
}

/** Nomor antrean harian berurutan per jenis pesanan, mis. A-007, TW-001, OL-001. */
export function nextQueueNumber(
  transactions: Transaction[],
  orderType: OrderType = 'dine-in',
  now = new Date(),
): string {
  const key = todayKey(now.toISOString());
  const prefix = queuePrefix(orderType);
  const today = transactions.filter(
    (tx) =>
      todayKey(tx.createdAt) === key && (tx.queueNo ?? '').toUpperCase().startsWith(`${prefix}-`),
  );
  const highest = today.reduce((max, tx) => {
    const digits = Number((tx.queueNo ?? '').replace(/\D/g, ''));
    return Number.isFinite(digits) ? Math.max(max, digits) : max;
  }, 0);
  return `${prefix}-${String(Math.max(highest, today.length) + 1).padStart(3, '0')}`;
}

/** Ubah "A-007" menjadi "A 0 0 7" agar suara membaca tiap angka dengan jelas. */
export function queueSpeechNo(queueNo: string): string {
  return queueNo
    .replace(/-/g, ' ')
    .replace(/[0-9]/g, (digit) => ` ${digit} `)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Transaksi lama (sebelum fitur antrean ada) tidak punya status. Anggap sudah
 * selesai supaya tidak menumpuk di antrean dapur.
 */
export function orderStatusOf(tx: Transaction): OrderStatus {
  return tx.orderStatus ?? 'done';
}

/** Keranjang yang seluruh itemnya produk digital (tanpa item fisik). */
export function isDigitalOnlyCart(items: { digital?: boolean }[]): boolean {
  return items.length > 0 && items.every((item) => Boolean(item.digital));
}

/** Pesanan yang seluruh itemnya produk digital (tanpa proses dapur). */
export function isDigitalOnlyOrder(tx: Transaction): boolean {
  return isDigitalOnlyCart(tx.items);
}

/** Pesanan yang masuk layar dapur & antrean: ada item fisik dan bukan pesanan laundry/rental. */
export function isKitchenOrder(tx: Transaction): boolean {
  return !isDigitalOnlyOrder(tx) && !tx.laundryStatus && !tx.rental;
}

/** Pesanan aktif untuk layar dapur/antrean: hari ini dan belum diambil. */
export function activeOrders(transactions: Transaction[]): Transaction[] {
  const key = todayKey();
  return transactions.filter((tx) => todayKey(tx.createdAt) === key);
}

export function isToday(iso: string): boolean {
  return todayKey(iso) === todayKey();
}

export function orderSummary(tx: Transaction): string {
  const count = tx.items.reduce((sum, item) => sum + item.qty, 0);
  return `${count} item • ${tx.customer || 'Pelanggan umum'}`;
}
