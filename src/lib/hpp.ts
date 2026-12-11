/**
 * Kalkulator HPP: harga pokok produksi dari resep bahan.
 *
 * HPP = jumlah (jumlah bahan × harga satuan × faktor susut) ÷ jumlah porsi.
 * Hasilnya bisa disimpan sebagai modal produk supaya laporan untung/rugi dan
 * margin memakai angka yang benar.
 */
import type { Product, RecipeItem } from '../types';
import { uid } from './format';

export function newRecipeItem(): RecipeItem {
  return { id: uid('rcp'), name: '', qty: 0, unit: 'kg', unitCost: 0, wastePercent: 0 };
}

/** Biaya satu bahan, termasuk susut (waste). */
export function recipeItemCost(item: RecipeItem): number {
  const qty = Number.isFinite(item.qty) ? Math.max(0, item.qty) : 0;
  const unitCost = Number.isFinite(item.unitCost) ? Math.max(0, item.unitCost) : 0;
  const waste = Number.isFinite(item.wastePercent ?? 0) ? Math.max(0, Math.min(90, item.wastePercent ?? 0)) : 0;
  return qty * unitCost * (1 + waste / 100);
}

export function recipeTotal(recipe: RecipeItem[] | undefined): number {
  return Math.round((recipe ?? []).reduce((sum, item) => sum + recipeItemCost(item), 0));
}

/** HPP per porsi. */
export function recipeUnitCost(recipe: RecipeItem[] | undefined, portions: number): number {
  const total = recipeTotal(recipe);
  const yieldCount = Math.max(1, Math.round(Number(portions) || 1));
  return Math.round(total / yieldCount);
}

/** Margin kotor (%) dari harga jual dan HPP. */
export function marginPercent(price: number, cost: number): number {
  if (price <= 0) return 0;
  return Math.round(((price - cost) / price) * 100);
}

/** Harga jual yang disarankan untuk target margin tertentu (mis. 60%). */
export function suggestedPrice(cost: number, targetMargin: number): number {
  const target = Math.max(0, Math.min(95, Number(targetMargin) || 0));
  if (cost <= 0 || target >= 100) return 0;
  return Math.round(cost / (1 - target / 100));
}

/** Ambil resep yang tersimpan di produk, atau satu baris kosong. */
export function loadRecipe(product: Product | null): { recipe: RecipeItem[]; portions: number } {
  const recipe = product?.recipe?.length ? product.recipe.map((item) => ({ ...item })) : [newRecipeItem()];
  return { recipe, portions: Math.max(1, Math.round(Number(product?.recipeYield) || 1)) };
}
