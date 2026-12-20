/**
 * Ringkasan kebutuhan restok per supplier untuk laporan stok.
 * Produk dengan stok <= ambang restok dikelompokkan berdasarkan supplier,
 * lengkap dengan jumlah yang perlu dibeli dan perkiraan biaya belanja.
 */
import type { Product, Supplier } from '../types';

/** Ambang stok menipis, sama dengan laporan "Perlu Restok". */
export const RESTOCK_THRESHOLD = 10;
/** Target stok setelah restok per produk. */
export const RESTOCK_TARGET = 20;

export type SupplierRestockItem = {
  productId: string;
  name: string;
  stock: number;
  target: number;
  /** Jumlah yang perlu dibeli untuk mencapai target. */
  qty: number;
  unit: string;
  /** Harga modal per unit. */
  cost: number;
  estimatedCost: number;
};

export type SupplierRestockGroup = {
  key: string;
  supplierId: string;
  supplierName: string;
  phone: string;
  items: SupplierRestockItem[];
  totalQty: number;
  estimatedCost: number;
};

export function buildSupplierRestock(products: Product[], suppliers: Supplier[]): SupplierRestockGroup[] {
  const supplierById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  const groups = new Map<string, SupplierRestockGroup>();

  products
    .filter(
      (product) =>
        product.active &&
        !product.digital &&
        !product.bundleItems?.length &&
        product.stock <= RESTOCK_THRESHOLD,
    )
    .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name, 'id'))
    .forEach((product) => {
      const supplier = product.supplierId ? supplierById.get(product.supplierId) : undefined;
      const key = supplier?.id ?? '__tanpa_supplier__';
      const qty = Math.max(1, Math.ceil(RESTOCK_TARGET - product.stock));
      const cost = Math.max(0, Math.round(product.cost || 0));
      const item: SupplierRestockItem = {
        productId: product.id,
        name: product.name,
        stock: product.stock,
        target: Math.max(RESTOCK_TARGET, product.stock),
        qty,
        unit: product.unit?.trim() || 'unit',
        cost,
        estimatedCost: qty * cost,
      };
      const current = groups.get(key) ?? {
        key,
        supplierId: supplier?.id ?? '',
        supplierName: supplier?.name || 'Tanpa supplier',
        phone: supplier?.phone || '',
        items: [],
        totalQty: 0,
        estimatedCost: 0,
      };
      current.items.push(item);
      current.totalQty += qty;
      current.estimatedCost += item.estimatedCost;
      groups.set(key, current);
    });

  return [...groups.values()].sort((a, b) => {
    if (!a.supplierId && b.supplierId) return 1;
    if (a.supplierId && !b.supplierId) return -1;
    return b.estimatedCost - a.estimatedCost || a.supplierName.localeCompare(b.supplierName, 'id');
  });
}
