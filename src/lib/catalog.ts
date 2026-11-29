/**
 * Aturan stok untuk produk biasa, produk digital, dan paket bundling.
 * Dipakai bersama oleh kasir, halaman produk, dan proses pembayaran supaya
 * angka stok yang terlihat sama dengan yang dipotong saat transaksi.
 */
import type { BundleItem, Product } from '../types';

export function isBundle(product: Product): boolean {
  return Array.isArray(product.bundleItems) && product.bundleItems.length > 0;
}

/** Produk digital tidak punya batas stok fisik. */
export function isUnlimitedStock(product: Product): boolean {
  return Boolean(product.digital);
}

function componentOf(products: Product[], item: BundleItem): Product | undefined {
  return products.find((product) => product.id === item.productId);
}

/** Berapa paket bundling yang masih bisa dijual berdasarkan stok komponennya. */
export function bundleStock(product: Product, products: Product[]): number {
  const items = product.bundleItems ?? [];
  if (items.length === 0) return product.stock;
  let lowest = Number.POSITIVE_INFINITY;
  for (const item of items) {
    const component = componentOf(products, item);
    if (!component) return 0;
    if (isUnlimitedStock(component)) continue;
    const perBundle = Math.max(1, Math.round(item.qty));
    lowest = Math.min(lowest, Math.floor(component.stock / perBundle));
  }
  // Semua komponen digital: tidak dibatasi stok fisik.
  return Number.isFinite(lowest) ? Math.max(0, lowest) : 999;
}

/** Stok yang bisa dipakai di kasir (bundling dihitung dari komponen, digital tanpa batas). */
export function availableStock(product: Product, products: Product[]): number {
  if (isUnlimitedStock(product)) return Number.POSITIVE_INFINITY;
  if (isBundle(product)) return bundleStock(product, products);
  return product.stock;
}

/** Harga modal satu paket = jumlah modal komponennya. */
export function bundleCost(product: Product, products: Product[]): number {
  return (product.bundleItems ?? []).reduce((sum, item) => {
    const component = componentOf(products, item);
    return sum + (component ? component.cost * Math.max(1, Math.round(item.qty)) : 0);
  }, 0);
}

/** Modal efektif produk: bundling memakai total modal komponen. */
export function productCost(product: Product, products: Product[]): number {
  return isBundle(product) ? bundleCost(product, products) : product.cost;
}

/** Ringkasan komponen untuk ditampilkan di kartu kasir/struk. */
export function bundleSummary(product: Product, products: Product[]): string {
  return (product.bundleItems ?? [])
    .map((item) => {
      const component = componentOf(products, item);
      return component ? `${component.name} ×${Math.max(1, Math.round(item.qty))}` : 'Produk terhapus';
    })
    .join(' + ');
}
