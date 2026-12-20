import type { Product, WholesaleTier } from '../types';

/** Discount amount in rupiah for a product (0 when no discount). */
export function productDiscount(product: Product): number {
  const value = Math.max(0, product.discountValue ?? 0);
  if (!value) return 0;
  const raw = product.discountType === 'amount' ? value : (product.price * value) / 100;
  return Math.min(product.price, Math.round(raw));
}

/** Selling price after the optional per-product discount. */
export function productPrice(product: Product): number {
  return Math.max(0, product.price - productDiscount(product));
}

export function productDiscountLabel(product: Product): string {
  const value = Math.max(0, product.discountValue ?? 0);
  if (!value) return '';
  return product.discountType === 'amount' ? `-Rp ${value.toLocaleString('id-ID')}` : `-${value}%`;
}

/** Daftar harga grosir yang valid, diurutkan dari minimal qty terkecil. */
export function wholesaleTiersOf(product: Product | undefined | null): WholesaleTier[] {
  if (!product?.wholesaleTiers?.length) return [];
  return product.wholesaleTiers
    .filter((tier) => tier.minQty > 0 && tier.price > 0)
    .slice()
    .sort((a, b) => a.minQty - b.minQty);
}

/** Tier grosir yang berlaku untuk jumlah item tertentu (minQty terbesar yang tercapai). */
export function wholesaleTierFor(
  product: Product | undefined | null,
  qty: number,
): WholesaleTier | undefined {
  let match: WholesaleTier | undefined;
  for (const tier of wholesaleTiersOf(product)) {
    if (qty >= tier.minQty) match = tier;
  }
  return match;
}

/**
 * Harga satuan efektif. Bila fitur grosir aktif dan jumlah item mencapai minimal
 * qty, harga grosir dipakai selama lebih murah dari harga jual setelah diskon.
 */
export function wholesaleUnitPrice(product: Product, qty: number, enabled: boolean): number {
  const base = productPrice(product);
  if (!enabled) return base;
  const tier = wholesaleTierFor(product, qty);
  if (!tier) return base;
  return Math.min(base, Math.max(0, Math.round(tier.price)));
}

/** Harga grosir terendah yang lebih murah dari harga jual (untuk label "mulai dari"). */
export function wholesaleMinPrice(product: Product | undefined | null): number | null {
  if (!product) return null;
  const base = productPrice(product);
  const cheaper = wholesaleTiersOf(product)
    .map((tier) => Math.max(0, Math.round(tier.price)))
    .filter((price) => price < base);
  return cheaper.length ? Math.min(...cheaper) : null;
}

/** Ringkasan singkat harga grosir, mis. "≥5 Rp 20.000 · ≥10 Rp 18.000". */
export function wholesaleSummary(product: Product | undefined | null): string {
  return wholesaleTiersOf(product)
    .map((tier) => `≥${tier.minQty} Rp ${tier.price.toLocaleString('id-ID')}`)
    .join(' · ');
}
