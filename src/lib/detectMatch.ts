import type { Product } from '../types';
import type { Detection } from './teachableModel';

export type DetectionCandidate = Detection & {
  /** Produk yang cocok dengan label objek (jika ada). */
  product?: Product;
  /** Skor kecocokan label → produk, 0–100. */
  matchScore: number;
};

export function normalizeLabel(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value: string): string[] {
  return normalizeLabel(value).split(' ').filter((token) => token.length > 1);
}

function scoreLabel(label: string, product: Product): number {
  const target = normalizeLabel(label);
  if (!target) return 0;
  const names = [normalizeLabel(product.name), ...(product.detectLabels ?? []).map(normalizeLabel)].filter(
    Boolean,
  );
  if (names.includes(target)) return 100;

  for (const name of names) {
    if (target.includes(name) && name.length >= 3) return 92;
    if (name.includes(target) && target.length >= 3) return 88;
  }

  const labelTokens = tokens(label);
  if (!labelTokens.length) return 0;
  const productTokens = new Set([...tokens(product.name), ...(product.detectLabels ?? []).flatMap(tokens)]);
  const overlap = labelTokens.filter((token) => productTokens.has(token)).length;
  const ratio = overlap / labelTokens.length;
  if (ratio >= 0.6) return Math.round(55 + ratio * 30);
  return 0;
}

/**
 * Menghubungkan label model (mis. "kopi susu") ke produk toko.
 * Urutan prioritas: label deteksi eksplisit produk, nama produk, lalu irisan kata.
 */
export function matchDetections(detections: Detection[], products: Product[]): DetectionCandidate[] {
  return detections.map((detection) => {
    let best: Product | undefined;
    let bestScore = 0;
    for (const product of products) {
      if (!product.active) continue;
      const score = scoreLabel(detection.label, product);
      if (score > bestScore) {
        bestScore = score;
        best = product;
      }
    }
    return { ...detection, product: bestScore >= 70 ? best : undefined, matchScore: bestScore };
  });
}
