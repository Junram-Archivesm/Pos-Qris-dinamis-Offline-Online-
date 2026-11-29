import type { Product, Rating, Transaction } from '../types';
import { rupiah } from './format';

export type RecommendationTone = 'up' | 'warn' | 'info';

export type Recommendation = {
  id: string;
  title: string;
  detail: string;
  tone: RecommendationTone;
};

const DAY = 24 * 60 * 60 * 1000;

function withinDays(iso: string, days: number, now: number): boolean {
  return now - new Date(iso).getTime() <= days * DAY;
}

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00`;
}

/**
 * Rekomendasi penjualan berbasis aturan dari data lokal (tanpa API, tanpa API key).
 * Cukup untuk kasir harian: restok, dorong produk, stok mati, jam ramai, dan kualitas layanan.
 */
export function buildRecommendations({
  transactions,
  products,
  ratings,
  now = Date.now(),
}: {
  transactions: Transaction[];
  products: Product[];
  ratings: Rating[];
  now?: number;
}): Recommendation[] {
  const perProduct = new Map<string, { name: string; qty: number; margin: number; revenue: number }>();
  const hourCounts = new Map<number, number>();
  let count7 = 0;

  transactions.forEach((tx) => {
    const soldAt = new Date(tx.createdAt);
    if (withinDays(tx.createdAt, 30, now)) {
      tx.items.forEach((item) => {
        const current = perProduct.get(item.productId) ?? {
          name: item.name,
          qty: 0,
          margin: 0,
          revenue: 0,
        };
        current.qty += item.qty;
        current.margin += item.qty * (item.price - (item.cost ?? 0));
        current.revenue += item.qty * item.price;
        perProduct.set(item.productId, current);
      });
    }
    if (withinDays(tx.createdAt, 7, now)) {
      count7 += 1;
      const hour = soldAt.getHours();
      hourCounts.set(hour, (hourCounts.get(hour) ?? 0) + 1);
    }
  });

  const warn: Recommendation[] = [];
  const up: Recommendation[] = [];
  const info: Recommendation[] = [];

  // 1. Produk laris yang stoknya menipis.
  products
    .filter((product) => product.active && product.stock > 0 && product.stock <= 5)
    .map((product) => ({ product, sold: perProduct.get(product.id)?.qty ?? 0 }))
    .filter((entry) => entry.sold >= 3)
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 2)
    .forEach(({ product, sold }) => {
      warn.push({
        id: `restock-${product.id}`,
        tone: 'warn',
        title: `Restok ${product.name}`,
        detail: `Terjual ${sold} unit dalam 30 hari, sisa stok ${product.stock}. Siapkan restok agar tidak kehilangan pembeli.`,
      });
    });

  // 2. Produk yang sudah habis tapi masih dicari.
  products
    .filter((product) => product.active && product.stock === 0 && (perProduct.get(product.id)?.qty ?? 0) > 0)
    .slice(0, 1)
    .forEach((product) => {
      warn.push({
        id: `stockout-${product.id}`,
        tone: 'warn',
        title: `${product.name} sedang habis`,
        detail: `Permintaannya masih ada (${perProduct.get(product.id)?.qty} unit terjual 30 hari). Segera isi stok atau sembunyikan dari kasir.`,
      });
    });

  // 3. Marjin tinggi tapi jarang terjual.
  const candidates = products
    .filter((product) => product.active && product.stock > 0 && product.price - product.cost > 0)
    .map((product) => ({ product, sold: perProduct.get(product.id)?.qty ?? 0, margin: product.price - product.cost }));
  if (candidates.length) {
    const averageMargin = candidates.reduce((sum, entry) => sum + entry.margin, 0) / candidates.length;
    const hidden = candidates
      .filter((entry) => entry.sold <= 1 && entry.margin >= averageMargin)
      .sort((a, b) => b.margin - a.margin)[0];
    if (hidden) {
      up.push({
        id: `promote-${hidden.product.id}`,
        tone: 'up',
        title: `Dorong ${hidden.product.name}`,
        detail: `Marjin ${rupiah(hidden.margin)}/unit di atas rata-rata, tapi baru terjual ${hidden.sold} unit. Taruh di urutan atas kasir atau buat paket hemat.`,
      });
    }

    const topSeller = candidates.sort((a, b) => b.sold - a.sold)[0];
    const pair = candidates
      .filter((entry) => entry.product.id !== topSeller.product.id && entry.sold <= 2 && entry.product.stock > 2)
      .sort((a, b) => b.margin - a.margin)[0];
    if (topSeller.sold >= 5 && pair) {
      up.push({
        id: `bundle-${topSeller.product.id}-${pair.product.id}`,
        tone: 'up',
        title: `Bundling ${topSeller.product.name} + ${pair.product.name}`,
        detail: `${topSeller.product.name} paling laku (${topSeller.sold} unit/30 hari), ${pair.product.name} masih sepi. Paket bersama bisa menaikkan keranjang tanpa diskon besar.`,
      });
    }
  }

  // 4. Stok mati / modal tertahan.
  const dead = products.filter(
    (product) => product.active && product.stock > 0 && !perProduct.has(product.id),
  );
  if (dead.length) {
    const tied = dead.reduce((sum, product) => sum + product.stock * product.cost, 0);
    info.push({
      id: 'dead-stock',
      tone: 'info',
      title: `${dead.length} produk belum terjual 30 hari`,
      detail: `Modal tertahan sekitar ${rupiah(tied)}. Pertimbangkan promo, bundling, atau kurangi jumlah stok berikutnya.`,
    });
  }

  // 5. Jam ramai untuk penjadwalan staf.
  const busiest = [...hourCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (busiest && busiest[1] >= 3) {
    info.push({
      id: 'peak-hour',
      tone: 'info',
      title: `Jam ramai sekitar ${hourLabel(busiest[0])}`,
      detail: `${busiest[1]} dari ${count7} transaksi sepekan terakhir terjadi di jam ini. Siapkan kasir dan stok bahan sebelum jam tersebut.`,
    });
  }

  // 6. Kualitas layanan dari rating pelanggan.
  if (ratings.length >= 3) {
    const average = ratings.reduce((sum, rating) => sum + rating.stars, 0) / ratings.length;
    if (average < 4) {
      warn.push({
        id: 'rating-low',
        tone: 'warn',
        title: `Rating pelayanan ${average.toFixed(1)}/5`,
        detail: 'Cek keluhan pelanggan di kartu Saran & Masukan, lalu perbaiki antrian atau kecepatan penyajian.',
      });
    } else {
      up.push({
        id: 'rating-good',
        tone: 'up',
        title: `Rating pelayanan ${average.toFixed(1)}/5`,
        detail: 'Pelanggan puas. Ajak mereka memberi ulasan atau tawarkan program loyalitas sederhana.',
      });
    }
  }

  // 7. Toko sedang sepi.
  const lastSale = transactions.length
    ? Math.max(...transactions.map((tx) => new Date(tx.createdAt).getTime()))
    : 0;
  if (lastSale && now - lastSale > 2 * DAY) {
    info.push({
      id: 'quiet',
      tone: 'info',
      title: 'Belum ada transaksi 2 hari terakhir',
      detail: 'Coba promo waktu terbatas, broadcast ke pelanggan lama, atau perbarui banner menu agar toko kembali dilihat.',
    });
  }

  return [...warn, ...up, ...info].slice(0, 5);
}
