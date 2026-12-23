/**
 * Logika fitur analisis (prediksi bahan, deteksi kecurangan, jam ramai,
 * peta panas toko, dan kasir suara).
 *
 * Semua perhitungan memakai data lokal perangkat (transaksi, produk, log,
 * riwayat shift) sehingga tetap jalan saat offline.
 */
import type { Product, Transaction } from '../types';
import type { ActivityEntry } from './activityLog';
import { rupiah } from './format';
import { availableStock, isUnlimitedStock } from './catalog';

const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Ide Jenius 1 — Prediksi bahan besok
// ---------------------------------------------------------------------------

export type IngredientForecast = {
  name: string;
  unit: string;
  average: number;
  forecast: number;
};

export type ProductRunout = {
  id: string;
  name: string;
  emoji: string;
  stock: number;
  average: number;
  daysLeft: number;
};

export type ForecastResult = {
  ingredients: IngredientForecast[];
  products: ProductRunout[];
};

/**
 * Perkiraan kebutuhan bahan untuk besok: rata-rata pemakaian 14 hari terakhir
 * (dari resep produk yang terjual) ditambah 15% cadangan. Produk tanpa resep
 * dihitung dari rata-rata penjualan dan sisa stoknya.
 */
export function ingredientForecast(
  transactions: Transaction[],
  products: Product[],
  now = Date.now(),
): ForecastResult {
  const from = now - 14 * DAY;
  const productMap = new Map(products.map((product) => [product.id, product]));
  const usage = new Map<string, { name: string; unit: string; total: number }>();
  const sold = new Map<string, number>();

  transactions.forEach((tx) => {
    const at = new Date(tx.createdAt).getTime();
    if (!Number.isFinite(at) || at < from || at > now) return;
    tx.items.forEach((item) => {
      sold.set(item.productId, (sold.get(item.productId) ?? 0) + item.qty);
      const product = productMap.get(item.productId);
      if (!product?.recipe?.length) return;
      const yieldCount = Math.max(1, Number(product.recipeYield) || 1);
      product.recipe.forEach((ingredient) => {
        const key = `${ingredient.name.trim().toLowerCase()}|${ingredient.unit}`;
        const current = usage.get(key) ?? {
          name: ingredient.name.trim(),
          unit: ingredient.unit,
          total: 0,
        };
        current.total += (ingredient.qty * item.qty) / yieldCount;
        usage.set(key, current);
      });
    });
  });

  const ingredients: IngredientForecast[] = [...usage.values()]
    .map((entry) => {
      const average = entry.total / 14;
      const raw = average * 1.15;
      const forecast = entry.unit === 'pcs' ? Math.ceil(raw) : Math.round(raw * 100) / 100;
      return { name: entry.name, unit: entry.unit, average: Math.round(average * 100) / 100, forecast };
    })
    .filter((entry) => entry.forecast > 0)
    .sort((a, b) => b.forecast - a.forecast)
    .slice(0, 10);

  // Produk digital (stok tanpa batas) tidak bisa "habis", jadi tidak ikut prediksi.
  // Produk bundling memakai stok komponen yang tersedia, bukan stok paketnya.
  const runout: ProductRunout[] = products
    .filter((product) => product.active && !isUnlimitedStock(product))
    .map((product) => {
      const average = (sold.get(product.id) ?? 0) / 14;
      const stock = availableStock(product, products);
      return {
        id: product.id,
        name: product.name,
        emoji: product.emoji,
        stock: Number.isFinite(stock) ? stock : 0,
        average,
        daysLeft: average > 0 ? (Number.isFinite(stock) ? stock : 0) / average : Number.POSITIVE_INFINITY,
      };
    })
    .filter((entry) => entry.average > 0 && Number.isFinite(entry.daysLeft))
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 6);

  return { ingredients, products: runout };
}

// ---------------------------------------------------------------------------
// Ide Jenius 4 — Deteksi kecurangan halus
// ---------------------------------------------------------------------------

export type FraudSignal = {
  id: string;
  tone: 'warn' | 'info';
  title: string;
  detail: string;
};

/**
 * Pola tidak wajar dari data lokal: diskon sangat besar, diskon berulang oleh
 * kasir yang sama, piutang besar, dan penghapusan data di Log Aktivitas.
 */
export function fraudSignals(
  transactions: Transaction[],
  log: ActivityEntry[],
  now = Date.now(),
): FraudSignal[] {
  const signals: FraudSignal[] = [];
  const bigDiscount = transactions.filter(
    (tx) => tx.subtotal > 0 && tx.discount / tx.subtotal >= 0.3,
  );
  if (bigDiscount.length) {
    const latest = bigDiscount[0];
    const percent = Math.round((latest.discount / latest.subtotal) * 100);
    signals.push({
      id: 'big-discount',
      tone: 'warn',
      title: `${bigDiscount.length} transaksi diskon di atas 30%`,
      detail: `Terbaru ${latest.orderNo} oleh ${latest.cashier || 'Kasir'}: diskon ${percent}% (${rupiah(latest.discount)}). Periksa apakah diskon memang disetujui pemilik.`,
    });
  }

  const byCashier = new Map<string, number>();
  bigDiscount.forEach((tx) => {
    const name = tx.cashier || 'Kasir';
    byCashier.set(name, (byCashier.get(name) ?? 0) + 1);
  });
  const repeat = [...byCashier.entries()].sort((a, b) => b[1] - a[1])[0];
  if (repeat && repeat[1] >= 3) {
    signals.push({
      id: 'repeat-discount',
      tone: 'warn',
      title: `${repeat[0]} sering memberi diskon besar`,
      detail: `${repeat[1]} transaksi dengan diskon 30% atau lebih tercatat atas nama kasir ini.`,
    });
  }

  const largeUnpaid = transactions.filter(
    (tx) => tx.paymentStatus === 'unpaid' && tx.total >= 300_000,
  );
  if (largeUnpaid.length) {
    signals.push({
      id: 'large-unpaid',
      tone: 'info',
      title: `${largeUnpaid.length} piutang besar belum lunas`,
      detail: `Nilai di atas ${rupiah(300_000)} per pesanan, mis. ${largeUnpaid[0].orderNo} sebesar ${rupiah(largeUnpaid[0].total)}. Pastikan pelanggan dan tenggat pelunasan jelas.`,
    });
  }

  const weekAgo = now - 7 * DAY;
  const destructive = log.filter(
    (entry) => entry.at >= weekAgo && /hapus|reset|kosongkan|pulihkan/i.test(entry.action),
  );
  if (destructive.length >= 2) {
    signals.push({
      id: 'delete-activity',
      tone: 'warn',
      title: `${destructive.length} aksi hapus data dalam 7 hari`,
      detail: `Contoh: ${destructive[0].action} — ${destructive[0].detail || 'tanpa detail'} oleh ${destructive[0].actor}. Batasi hak hapus data untuk kasir.`,
    });
  }

  return signals.slice(0, 6);
}

// ---------------------------------------------------------------------------
// Ide Gila 2 — Prediksi ramai pengunjung per jam
// ---------------------------------------------------------------------------

/** Rata-rata transaksi per jam (bukan total mentah) agar sebanding antar hari. */
export type BusyHour = { hour: number; count: number; revenue: number };

export type BusyResult = {
  /** Jam ramai yang dipakai grafik: rata-rata hari yang sama, atau umum bila belum ada data. */
  hours: BusyHour[];
  /** Jam ramai umum: rata-rata 30 hari terakhir (tanpa hari ini). */
  peak: BusyHour | null;
  /** Prediksi jam ramai untuk hari ini dari hari yang sama di 4 minggu sebelumnya. */
  weekdayPeak: BusyHour | null;
  weekdayName: string;
  staffNeeded: number;
  total: number;
  basis: 'weekday' | 'general';
  weekdayDays: number;
  todayCount: number;
  todayRevenue: number;
  /** Jumlah transaksi hari ini per jam (indeks 0–23). */
  todayHours: number[];
  currentHour: number;
  /** Transaksi masuk dalam 60 menit terakhir. */
  liveCount: number;
  updatedAt: number;
};

const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const HOUR = 3_600_000;

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function emptyHours(): BusyHour[] {
  return Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0, revenue: 0 }));
}

function pickPeak(hours: BusyHour[]): BusyHour | null {
  const active = hours.filter((entry) => entry.count > 0);
  return active.length
    ? active.reduce((best, entry) => (entry.count > best.count ? entry : best))
    : null;
}

function averageHours(totals: BusyHour[], days: number): BusyHour[] {
  if (days <= 0) return emptyHours();
  return totals.map((entry) => ({
    hour: entry.hour,
    count: entry.count / days,
    revenue: entry.revenue / days,
  }));
}

/**
 * Prediksi jam ramai yang konsisten dengan data live:
 * - basis hari ini = rata-rata per jam dari hari yang sama pada 4 minggu
 *   sebelumnya (tanpa hari ini yang masih berjalan);
 * - basis umum = rata-rata per hari buka pada 30 hari terakhir (tanpa hari ini);
 * - angka hari ini (per jam dan 60 menit terakhir) dihitung langsung dari
 *   transaksi berjalan, dan semuanya dihitung ulang setiap `now` berubah.
 */
export function busyHours(transactions: Transaction[], now = Date.now()): BusyResult {
  const nowDate = new Date(now);
  const todayStart = startOfLocalDay(nowDate);
  const weekday = nowDate.getDay();
  const currentHour = nowDate.getHours();
  const windowStart = startOfLocalDay(
    new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 30),
  );
  const weekdayStart = startOfLocalDay(
    new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 28),
  );

  const generalTotals = emptyHours();
  const weekdayTotals = emptyHours();
  const generalDays = new Set<string>();
  const weekdayDays = new Set<string>();
  const todayHours = Array.from({ length: 24 }, () => ({ count: 0, revenue: 0 }));
  let total = 0;
  let liveCount = 0;

  transactions.forEach((tx) => {
    const time = new Date(tx.createdAt).getTime();
    if (!Number.isFinite(time) || time > now) return;
    const amount = Number.isFinite(tx.total) ? tx.total : 0;
    const at = new Date(time);
    const hour = at.getHours();

    if (time >= todayStart) {
      total += 1;
      todayHours[hour].count += 1;
      todayHours[hour].revenue += amount;
      if (now - time <= HOUR) liveCount += 1;
      return;
    }

    if (time >= windowStart) {
      total += 1;
      generalTotals[hour].count += 1;
      generalTotals[hour].revenue += amount;
      generalDays.add(localDayKey(at));
    }

    if (time >= weekdayStart && at.getDay() === weekday) {
      weekdayTotals[hour].count += 1;
      weekdayTotals[hour].revenue += amount;
      weekdayDays.add(localDayKey(at));
    }
  });

  const generalHours = averageHours(generalTotals, generalDays.size);
  const weekdayHours = averageHours(weekdayTotals, weekdayDays.size);
  const peak = pickPeak(generalHours);
  const weekdayPeak = pickPeak(weekdayHours);
  const basis: BusyResult['basis'] = weekdayDays.size > 0 ? 'weekday' : 'general';
  const focus = weekdayPeak ?? peak;
  const staffNeeded = focus ? (focus.count >= 8 ? 3 : focus.count >= 4 ? 2 : 1) : 1;
  const todayCount = todayHours.reduce((sum, entry) => sum + entry.count, 0);
  const todayRevenue = todayHours.reduce((sum, entry) => sum + entry.revenue, 0);

  return {
    hours: basis === 'weekday' ? weekdayHours : generalHours,
    peak,
    weekdayPeak,
    weekdayName: WEEKDAYS[weekday],
    staffNeeded,
    total,
    basis,
    weekdayDays: weekdayDays.size,
    todayCount,
    todayRevenue,
    todayHours: todayHours.map((entry) => entry.count),
    currentHour,
    liveCount,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Ide Gila 5 — Peta panas toko (produk & pasangan belanja)
// ---------------------------------------------------------------------------

export type HeatItem = { id: string; name: string; emoji: string; qty: number; revenue: number };
export type PairItem = { key: string; a: string; b: string; count: number };

export function basketHeat(transactions: Transaction[], products: Product[]): {
  heat: HeatItem[];
  pairs: PairItem[];
  hasData: boolean;
} {
  const productMap = new Map(products.map((product) => [product.id, product]));
  const heatMap = new Map<string, HeatItem>();
  const pairMap = new Map<string, PairItem>();

  transactions.forEach((tx) => {
    const seen = new Map<string, { name: string; qty: number }>();
    tx.items.forEach((item) => {
      const product = productMap.get(item.productId);
      const emoji = product?.emoji ?? item.emoji ?? '🛍️';
      const current = heatMap.get(item.productId) ?? {
        id: item.productId,
        name: product?.name ?? item.name,
        emoji,
        qty: 0,
        revenue: 0,
      };
      current.qty += item.qty;
      current.revenue += item.qty * item.price;
      heatMap.set(item.productId, current);
      const inTx = seen.get(item.productId);
      if (inTx) inTx.qty += item.qty;
      else seen.set(item.productId, { name: product?.name ?? item.name, qty: item.qty });
    });
    const entries = [...seen.entries()];
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const [idA, a] = entries[i];
        const [idB, b] = entries[j];
        const [first, second] = idA < idB ? [a, b] : [b, a];
        const key = `${first.name} + ${second.name}`;
        const current = pairMap.get(key) ?? { key, a: first.name, b: second.name, count: 0 };
        current.count += 1;
        pairMap.set(key, current);
      }
    }
  });

  return {
    heat: [...heatMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 8),
    pairs: [...pairMap.values()].sort((a, b) => b.count - a.count).slice(0, 6),
    hasData: transactions.length > 0,
  };
}

// ---------------------------------------------------------------------------
// Ide Gila 1 — Kasir suara
// ---------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
};

export type VoiceMatch = { productId: string; name: string; qty: number };
export type VoiceOrder = { matches: VoiceMatch[]; unmatched: string[] };

/**
 * Ubah kalimat seperti "dua kopi susu dan satu roti bakar" menjadi daftar
 * produk + jumlah. Produk dicocokkan dari nama yang paling banyak katanya sama.
 */
export function parseOrderSpeech(text: string, products: Product[]): VoiceOrder {
  const matches: VoiceMatch[] = [];
  const unmatched: string[] = [];
  const segments = text
    .toLowerCase()
    .split(/\s*(?:,|;|\bdan\b|\bsama\b|\bplus\b|\btambah\b)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  segments.forEach((segment) => {
    const words = segment.split(/\s+/);
    let qty = 1;
    if (words.length > 1) {
      const first = words[0];
      if (/^\d+$/.test(first)) {
        qty = Math.max(1, Math.min(99, Number(first)));
        words.shift();
      } else if (NUMBER_WORDS[first]) {
        qty = NUMBER_WORDS[first];
        words.shift();
      }
    }
    const phrase = words.join(' ').trim();
    if (!phrase) return;
    const phraseTokens = phrase.split(/\s+/).filter((word) => word.length >= 3);
    let best: { product: Product; score: number } | null = null;
    products
      .filter((product) => product.active)
      .forEach((product) => {
        const nameLower = product.name.toLowerCase();
        const nameTokens = nameLower.split(/\s+/).filter((word) => word.length >= 3);
        let score = 0;
        if (nameLower === phrase || phrase.includes(nameLower) || nameLower.includes(phrase)) score = 100;
        else {
          const shared = nameTokens.filter((word) => phraseTokens.includes(word));
          if (shared.length && shared.length >= Math.ceil(nameTokens.length / 2)) score = shared.length * 10;
        }
        if (score > 0 && (!best || score > best.score)) best = { product, score };
      });
    if (best) {
      const found = best as { product: Product; score: number };
      const existing = matches.find((item) => item.productId === found.product.id);
      if (existing) existing.qty += qty;
      else matches.push({ productId: found.product.id, name: found.product.name, qty });
    } else {
      unmatched.push(segment);
    }
  });
  return { matches, unmatched };
}

/** Tanggal singkat untuk judul kartu, mis. "16 Des". */
export function shortDate(at: number): string {
  return new Date(at).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
}
