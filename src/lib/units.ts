/**
 * Satuan & berat produk (opsional).
 *
 * Produk bisa punya satuan (pcs, kg, gram, liter, …). Bila ditandai "dijual
 * berdasarkan berat", jumlah di keranjang boleh pecahan (mis. 0,25 kg) dan
 * struk menuliskan jumlah beserta satuannya.
 */
import type { CartItem } from '../types';
import { rupiah } from './format';

export const UNIT_OPTIONS = ['pcs', 'kg', 'gram', 'ons', 'liter', 'ml', 'pack', 'box', 'meter'];

/** Jumlah tanpa nol berlebih: 0,25 → "0,25"; 2 → "2". */
export function formatQty(qty: number): string {
  const value = Math.round((Number(qty) || 0) * 1000) / 1000;
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(value);
}

/** Harga satuan dengan satuannya: "Rp 120.000 /kg". */
export function formatUnitPrice(price: number, unit?: string): string {
  return unit ? `${rupiah(price)} /${unit}` : rupiah(price);
}

/** Teks jumlah untuk keranjang & struk: "0,25 kg" atau "2×". */
export function formatLineQty(item: Pick<CartItem, 'qty' | 'unit' | 'soldByWeight'>): string {
  return item.soldByWeight ? `${formatQty(item.qty)} ${item.unit || 'kg'}` : `${formatQty(item.qty)}×`;
}

/** Baca jumlah pecahan dari input (koma atau titik), maksimal 3 desimal. */
export function parseQty(raw: string): number {
  const text = String(raw ?? '').replace(',', '.').replace(/[^0-9.]/g, '');
  const value = Number(text);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value * 1000) / 1000);
}

/** Langkah tombol +/- untuk baris berat (0,05 kg) atau biasa (1). */
export function qtyStep(item: Pick<CartItem, 'unit' | 'soldByWeight'>): number {
  if (!item.soldByWeight) return 1;
  return item.unit === 'gram' || item.unit === 'ml' ? 50 : 0.05;
}
