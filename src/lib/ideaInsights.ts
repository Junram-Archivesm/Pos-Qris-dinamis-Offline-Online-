/**
 * Logika fitur "Ide Fitur" (Ide Jenius & Ide Gila).
 *
 * Semua perhitungan memakai data lokal perangkat (transaksi, produk, log,
 * riwayat shift) sehingga tetap jalan saat offline.
 */
import type { LoyaltyTier, Product, Transaction } from '../types';
import type { ActivityEntry } from './activityLog';
import { productCost } from './catalog';
import { marginPercent, recipeUnitCost, suggestedPrice } from './hpp';
import { rupiah, todayKey } from './format';
import { transactionProfit } from './finance';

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

  const runout: ProductRunout[] = products
    .filter((product) => product.active)
    .map((product) => {
      const average = (sold.get(product.id) ?? 0) / 14;
      return {
        id: product.id,
        name: product.name,
        emoji: product.emoji,
        stock: product.stock,
        average,
        daysLeft: average > 0 ? product.stock / average : Number.POSITIVE_INFINITY,
      };
    })
    .filter((entry) => entry.average > 0)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 6);

  return { ingredients, products: runout };
}

// ---------------------------------------------------------------------------
// Ide Jenius 2 — Batas harga modal otomatis
// ---------------------------------------------------------------------------

export type PricingRow = {
  id: string;
  name: string;
  emoji: string;
  price: number;
  hpp: number;
  margin: number;
  minPrice: number;
  below: boolean;
  hasRecipe: boolean;
};

/** Harga minimum tiap produk agar margin tidak turun di bawah target. */
export function pricingGuard(products: Product[], targetMargin: number): PricingRow[] {
  return products
    .filter((product) => product.active)
    .map((product) => {
      const hasRecipe = Boolean(product.recipe?.length);
      const hpp = hasRecipe
        ? recipeUnitCost(product.recipe, product.recipeYield ?? 1)
        : product.cost;
      const minPrice = suggestedPrice(hpp, targetMargin);
      return {
        id: product.id,
        name: product.name,
        emoji: product.emoji,
        price: product.price,
        hpp,
        margin: marginPercent(product.price, hpp),
        minPrice,
        below: hpp > 0 && product.price < minPrice,
        hasRecipe,
      };
    })
    .sort((a, b) => Number(b.below) - Number(a.below) || a.margin - b.margin);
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

export type BusyHour = { hour: number; count: number; revenue: number };

export type BusyResult = {
  hours: BusyHour[];
  peak: BusyHour | null;
  weekdayPeak: BusyHour | null;
  weekdayName: string;
  staffNeeded: number;
  total: number;
};

const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function busyHours(transactions: Transaction[], now = Date.now()): BusyResult {
  const hours: BusyHour[] = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0, revenue: 0 }));
  const weekdayHours: BusyHour[] = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0, revenue: 0 }));
  const weekday = new Date(now).getDay();
  let total = 0;
  transactions.forEach((tx) => {
    const at = new Date(tx.createdAt);
    const time = at.getTime();
    if (!Number.isFinite(time) || now - time > 30 * DAY || time > now) return;
    total += 1;
    const hour = at.getHours();
    hours[hour].count += 1;
    hours[hour].revenue += tx.total;
    if (at.getDay() === weekday && now - time <= 28 * DAY) {
      weekdayHours[hour].count += 1;
      weekdayHours[hour].revenue += tx.total;
    }
  });
  const activeHours = hours.filter((entry) => entry.count > 0);
  const peak = activeHours.length
    ? activeHours.reduce((best, entry) => (entry.count > best.count ? entry : best))
    : null;
  const weekdayActive = weekdayHours.filter((entry) => entry.count > 0);
  const weekdayPeak = weekdayActive.length
    ? weekdayActive.reduce((best, entry) => (entry.count > best.count ? entry : best))
    : null;
  const focus = weekdayPeak ?? peak;
  const staffNeeded = focus ? (focus.count >= 8 ? 3 : focus.count >= 4 ? 2 : 1) : 1;
  return {
    hours,
    peak,
    weekdayPeak,
    weekdayName: WEEKDAYS[weekday],
    staffNeeded,
    total,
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
// Ide Gila 4 — AI negosiasi harga
// ---------------------------------------------------------------------------

const TIER_ALLOWANCE: Record<LoyaltyTier, number> = {
  Bronze: 0.05,
  Silver: 0.1,
  Gold: 0.15,
};

export type NegotiationOffer = {
  tier: LoyaltyTier;
  allowance: number;
  safeMax: number;
  offer: number;
  price: number;
  profit: number;
  margin: number;
};

/**
 * Saran diskon aman: sebesar apa diskon boleh diberikan tanpa membuat laba
 * turun di bawah 15% dari harga setelah diskon, dibatasi jatah tier member.
 */
export function negotiationOffer(input: {
  subtotal: number;
  costTotal: number;
  tier: LoyaltyTier;
}): NegotiationOffer | null {
  const subtotal = Math.max(0, input.subtotal);
  if (subtotal <= 0) return null;
  const costTotal = Math.max(0, Math.min(input.costTotal, subtotal));
  const allowance = TIER_ALLOWANCE[input.tier] ?? TIER_ALLOWANCE.Bronze;
  const safeRaw = subtotal - costTotal / 0.85;
  const safeMax = Math.max(0, Math.floor(safeRaw / 500) * 500);
  const cap = Math.floor((subtotal * allowance) / 500) * 500;
  const offer = Math.max(0, Math.min(safeMax, cap));
  const price = subtotal - offer;
  const profit = price - costTotal;
  return {
    tier: input.tier,
    allowance,
    safeMax,
    offer,
    price,
    profit,
    margin: price > 0 ? Math.round((profit / price) * 100) : 0,
  };
}

// ---------------------------------------------------------------------------
// Ide Gila 8 — Kartu pemain
// ---------------------------------------------------------------------------

const LEVELS = [
  { min: 0, title: 'Kasir Baru' },
  { min: 120, title: 'Kasir Andalan' },
  { min: 350, title: 'Kasir Cepat' },
  { min: 800, title: 'Kasir Bintang' },
  { min: 1600, title: 'Legenda Kasir' },
];

export type PlayerBadge = { icon: string; label: string };

export type PlayerCard = {
  cashier: string;
  transactions: number;
  revenue: number;
  points: number;
  level: string;
  levelIndex: number;
  nextAt: number | null;
  progress: number;
  badges: PlayerBadge[];
  board: { cashier: string; revenue: number; count: number; points: number }[];
};

function pointsOf(count: number, revenue: number): number {
  return count * 10 + Math.floor(revenue / 50000);
}

export function playerCard(
  transactions: Transaction[],
  cashier: string,
  ratings: { stars: number; createdAt: string }[] = [],
  now = Date.now(),
): PlayerCard {
  const name = cashier.trim() || 'Kasir';
  const mine = transactions.filter((tx) => (tx.cashier || 'Kasir') === name);
  const revenue = mine.reduce((sum, tx) => sum + tx.total, 0);
  const points = pointsOf(mine.length, revenue);
  let levelIndex = 0;
  LEVELS.forEach((level, index) => {
    if (points >= level.min) levelIndex = index;
  });
  const nextAt = LEVELS[levelIndex + 1]?.min ?? null;
  const currentMin = LEVELS[levelIndex].min;
  const progress =
    nextAt === null ? 100 : Math.min(100, Math.round(((points - currentMin) / (nextAt - currentMin)) * 100));

  const recentRatings = ratings.filter((rating) => now - new Date(rating.createdAt).getTime() <= 30 * DAY);
  const avgRating = recentRatings.length
    ? recentRatings.reduce((sum, rating) => sum + rating.stars, 0) / recentRatings.length
    : 0;
  const hasDiscount = mine.some((tx) => tx.discount > 0);
  const unpaid = mine.some((tx) => tx.paymentStatus === 'unpaid');
  const badges: PlayerBadge[] = [];
  if (mine.length >= 10) badges.push({ icon: '🔥', label: 'Rajin Melayani' });
  if (mine.length >= 25) badges.push({ icon: '⚡', label: 'Kilat' });
  if (revenue >= 500_000) badges.push({ icon: '👑', label: 'Raja Omzet' });
  if (revenue >= 2_000_000) badges.push({ icon: '💎', label: 'Juragan' });
  if (mine.length > 0 && !hasDiscount) badges.push({ icon: '🛡️', label: 'Disiplin Harga' });
  if (mine.length > 0 && !unpaid) badges.push({ icon: '✅', label: 'Semua Lunas' });
  if (avgRating >= 4.5) badges.push({ icon: '😊', label: 'Pelanggan Puas' });
  if (!badges.length) badges.push({ icon: '🌱', label: 'Mulai Tumbuh' });

  const boardMap = new Map<string, { cashier: string; revenue: number; count: number }>();
  transactions.forEach((tx) => {
    const key = tx.cashier || 'Kasir';
    const current = boardMap.get(key) ?? { cashier: key, revenue: 0, count: 0 };
    current.revenue += tx.total;
    current.count += 1;
    boardMap.set(key, current);
  });
  if (!boardMap.has(name)) boardMap.set(name, { cashier: name, revenue: 0, count: 0 });
  const board = [...boardMap.values()]
    .map((entry) => ({ ...entry, points: pointsOf(entry.count, entry.revenue) }))
    .sort((a, b) => b.points - a.points);

  return {
    cashier: name,
    transactions: mine.length,
    revenue,
    points,
    level: LEVELS[levelIndex].title,
    levelIndex,
    nextAt,
    progress,
    badges,
    board,
  };
}

// ---------------------------------------------------------------------------
// Ide Jenius 8 — Ekspor jurnal harian CSV
// ---------------------------------------------------------------------------

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function journalCsv(
  transactions: Transaction[],
  financeEntries: { type: 'income' | 'expense'; amount: number; date: string }[],
  days = 14,
  now = Date.now(),
): { csv: string; rows: { date: string; revenue: number; count: number; profit: number; income: number; expense: number }[] } {
  const rows: { date: string; revenue: number; count: number; profit: number; income: number; expense: number }[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const key = todayKey(new Date(now - offset * DAY).toISOString());
    const list = transactions.filter((tx) => todayKey(tx.createdAt) === key);
    const entries = financeEntries.filter((entry) => entry.date === key);
    rows.push({
      date: key,
      revenue: list.reduce((sum, tx) => sum + tx.total, 0),
      count: list.length,
      profit: list.reduce((sum, tx) => sum + transactionProfit(tx), 0),
      income: entries.filter((entry) => entry.type === 'income').reduce((sum, entry) => sum + entry.amount, 0),
      expense: entries.filter((entry) => entry.type === 'expense').reduce((sum, entry) => sum + entry.amount, 0),
    });
  }
  const header = ['Tanggal', 'Omzet', 'Transaksi', 'Laba Kotor', 'Pemasukan Lain', 'Pengeluaran', 'Laba Bersih'];
  const lines = [header.join(';')];
  rows.forEach((row) => {
    lines.push(
      [
        row.date,
        row.revenue,
        row.count,
        row.profit,
        row.income,
        row.expense,
        row.profit + row.income - row.expense,
      ]
        .map(csvCell)
        .join(';'),
    );
  });
  return { csv: `\uFEFF${lines.join('\r\n')}`, rows };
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

/** Ringkasan modal produk untuk tampilan negosiasi (tidak dipakai bila cart kosong). */
export function productCostOf(product: Product, products: Product[]): number {
  return productCost(product, products);
}

/** Tanggal singkat untuk judul kartu, mis. "16 Des". */
export function shortDate(at: number): string {
  return new Date(at).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
}
