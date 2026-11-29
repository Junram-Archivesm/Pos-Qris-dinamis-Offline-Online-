import type { Product } from '../types';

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
