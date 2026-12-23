/**
 * Analitik laporan: rentang periode, statistik mingguan, kategori transaksi,
 * dan proyeksi laba dengan regresi linear lokal (tanpa API key / AI cloud).
 */
import type { Product, Transaction } from '../types';
import { transactionProfit } from './finance';
import { todayKey } from './format';

export type PeriodValue = '1m' | '3m' | '6m' | 'custom';

const DAY = 86_400_000;
const PERIOD_DAYS: Record<Exclude<PeriodValue, 'custom'>, number> = { '1m': 30, '3m': 90, '6m': 180 };

export function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

export function keyOf(date: Date): string {
  return todayKey(date.toISOString());
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function shortDate(key: string): string {
  return parseKey(key).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function monthShort(date: Date): string {
  return date.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
}

export type DateRange = { from: string; to: string; days: number; label: string };

/** Rentang bergulir ke belakang dari hari ini, atau rentang kustom pilihan kasir. */
export function periodRange(
  period: PeriodValue,
  customFrom: string,
  customTo: string,
  now = new Date(),
): DateRange {
  if (period === 'custom') {
    const first = parseKey(customFrom || keyOf(now));
    const second = parseKey(customTo || keyOf(now));
    const start = first <= second ? first : second;
    const end = first <= second ? second : first;
    const days = Math.round((end.getTime() - start.getTime()) / DAY) + 1;
    return {
      from: keyOf(start),
      to: keyOf(end),
      days: Math.max(1, days),
      label: `${shortDate(keyOf(start))} – ${shortDate(keyOf(end))}`,
    };
  }
  const end = parseKey(keyOf(now));
  const start = addDays(end, -(PERIOD_DAYS[period] - 1));
  return {
    from: keyOf(start),
    to: keyOf(end),
    days: PERIOD_DAYS[period],
    label: `${PERIOD_DAYS[period]} hari terakhir`,
  };
}

export function inRange(tx: Transaction, range: DateRange): boolean {
  const key = todayKey(tx.createdAt);
  return key >= range.from && key <= range.to;
}

export type WeeklyRow = {
  from: string;
  to: string;
  label: string;
  count: number;
  revenue: number;
  profit: number;
  avgTicket: number;
};

/**
 * Pecah rentang menjadi minggu-minggu kalender Senin–Minggu. Minggu pertama
 * dan terakhir bisa lebih pendek mengikuti batas rentang, jadi semua grafik
 * mingguan memakai batas minggu yang sama.
 */
export function weeklyStats(transactions: Transaction[], range: DateRange): WeeklyRow[] {
  const rangeStart = parseKey(range.from);
  const end = parseKey(range.to);
  const rows: WeeklyRow[] = [];
  let cursor = startOfWeek(rangeStart);
  while (cursor <= end) {
    const bucketEnd = addDays(cursor, 6);
    const last = bucketEnd > end ? end : bucketEnd;
    const from = keyOf(cursor < rangeStart ? rangeStart : cursor);
    const to = keyOf(last);
    const list = transactions.filter((tx) => {
      const key = todayKey(tx.createdAt);
      return key >= from && key <= to;
    });
    const revenue = list.reduce((sum, tx) => sum + tx.total, 0);
    rows.push({
      from,
      to,
      label: `${shortDate(from)} – ${shortDate(to)}`,
      count: list.length,
      revenue,
      profit: list.reduce((sum, tx) => sum + transactionProfit(tx), 0),
      avgTicket: list.length ? revenue / list.length : 0,
    });
    cursor = addDays(last, 1);
  }
  return rows;
}

export type SeriesDayRow = {
  key: string;
  label: string;
  count: number;
  revenue: number;
  profit: number;
};

/** Omzet & laba kotor per hari dalam satu rentang tanggal. */
export function dailySeries(transactions: Transaction[], range: DateRange): SeriesDayRow[] {
  const rows: SeriesDayRow[] = [];
  const end = parseKey(range.to);
  let cursor = parseKey(range.from);
  while (cursor <= end) {
    const key = keyOf(cursor);
    const list = transactions.filter((tx) => todayKey(tx.createdAt) === key);
    rows.push({
      key,
      label: shortDate(key),
      count: list.length,
      revenue: list.reduce((sum, tx) => sum + tx.total, 0),
      profit: list.reduce((sum, tx) => sum + transactionProfit(tx), 0),
    });
    cursor = addDays(cursor, 1);
  }
  return rows;
}

export type DailyRow = {
  key: string;
  weekday: string;
  date: string;
  isToday: boolean;
  count: number;
  revenue: number;
  profit: number;
  avgTicket: number;
};

/** Senin sebagai awal minggu. */
export function startOfWeek(now = new Date()): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const offset = (today.getDay() + 6) % 7;
  return addDays(today, -offset);
}

export function dailyStats(transactions: Transaction[], weekStart: Date): DailyRow[] {
  const today = todayKey();
  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart, index);
    const key = keyOf(date);
    const list = transactions.filter((tx) => todayKey(tx.createdAt) === key);
    const revenue = list.reduce((sum, tx) => sum + tx.total, 0);
    return {
      key,
      weekday: date.toLocaleDateString('id-ID', { weekday: 'short' }),
      date: date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
      isToday: key === today,
      count: list.length,
      revenue,
      profit: list.reduce((sum, tx) => sum + transactionProfit(tx), 0),
      avgTicket: list.length ? revenue / list.length : 0,
    };
  });
}

export type MonthStat = {
  key: string;
  label: string;
  revenue: number;
  profit: number;
  count: number;
  avgPerDay: number;
  bestDay?: { key: string; revenue: number };
};

/** Ringkasan satu bulan kalender; offset 0 = bulan berjalan. */
export function monthStat(transactions: Transaction[], offset = 0, now = new Date()): MonthStat {
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const next = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  const list = transactions.filter((tx) => {
    const at = new Date(tx.createdAt).getTime();
    return at >= start.getTime() && at < next.getTime();
  });
  const revenue = list.reduce((sum, tx) => sum + tx.total, 0);
  const byDay = new Map<string, number>();
  list.forEach((tx) => {
    const key = todayKey(tx.createdAt);
    byDay.set(key, (byDay.get(key) ?? 0) + tx.total);
  });
  const best = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const elapsed = offset === 0 ? now.getDate() : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  return {
    key: keyOf(start),
    label: start.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }),
    revenue,
    profit: list.reduce((sum, tx) => sum + transactionProfit(tx), 0),
    count: list.length,
    avgPerDay: revenue / Math.max(1, elapsed),
    bestDay: best ? { key: best[0], revenue: best[1] } : undefined,
  };
}

/** Pendapatan beberapa bulan terakhir, urut lama → baru. */
export function monthlySeries(transactions: Transaction[], months = 6, now = new Date()): MonthStat[] {
  return Array.from({ length: months }, (_, index) => monthStat(transactions, index - (months - 1), now));
}

export type CategoryRow = { category: string; qty: number; revenue: number; share: number };

/** Omzet per kategori produk pada rentang tertentu. */
export function categoryStats(
  transactions: Transaction[],
  products: Product[],
  range: DateRange,
): CategoryRow[] {
  const categoryOf = new Map(products.map((product) => [product.id, product.category]));
  const map = new Map<string, { qty: number; revenue: number }>();
  transactions.filter((tx) => inRange(tx, range)).forEach((tx) => {
    tx.items.forEach((item) => {
      const category = categoryOf.get(item.productId) || 'Lainnya';
      const current = map.get(category) ?? { qty: 0, revenue: 0 };
      current.qty += item.qty;
      current.revenue += item.qty * item.price;
      map.set(category, current);
    });
  });
  const total = [...map.values()].reduce((sum, row) => sum + row.revenue, 0) || 1;
  return [...map.entries()].map(([category, row]) => ({
    category,
    qty: row.qty,
    revenue: row.revenue,
    share: (row.revenue / total) * 100,
  }));
}

export type ForecastPoint = {
  label: string;
  actual: number | null;
  predicted: number | null;
  /** Bulan belum penuh di rentang (termasuk bulan berjalan). */
  partial: boolean;
  /** Jumlah hari bulan itu yang tercakup data. */
  coveredDays: number;
  daysInMonth: number;
};

export type Forecast = {
  points: ForecastPoint[];
  slope: number;
  nextProfit: number;
  nextLabel: string;
  /** Kecocokan tren (R²); null bila data belum cukup (<3 bulan) atau laba datar. */
  confidence: number | null;
  avgProfit: number;
  totalProfit: number;
  months: number;
  growthPercent: number | null;
  /** Laba aktual bulan berjalan s.d. hari ini (0 bila bulan berjalan di luar rentang). */
  currentProfit: number;
  /** Perkiraan laba akhir bulan berjalan dari laju harian; null bila bulan berjalan tidak masuk rentang. */
  currentProjected: number | null;
  /** Hari yang sudah berjalan di bulan ini. */
  currentDays: number;
  /** Jumlah hari bulan berjalan. */
  currentDaysTotal: number;
};

/** Selisih hari kalender (aman terhadap perbedaan zona waktu & DST). */
function dayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
}

/**
 * Proyeksi laba bulan berikutnya dari laba bulanan pada rentang data.
 * Memakai regresi linear sederhana (kemiringan + intersep) dan R² sebagai
 * gambaran seberapa cocok trennya — seluruhnya lokal, tanpa API.
 *
 * Data live: bulan berjalan dihitung s.d. hari ini, lalu disetarakan ke
 * sebulan penuh memakai laju harian supaya tren dan proyeksi tetap sebanding
 * dengan bulan-bulan yang sudah lengkap.
 */
export function profitForecast(
  transactions: Transaction[],
  range: DateRange,
  now = new Date(),
): Forecast {
  const today = parseKey(keyOf(now));
  const rawStart = parseKey(range.from);
  const rawEnd = parseKey(range.to);
  // Data hanya ada sampai hari ini.
  const startDate = rawStart > today ? today : rawStart;
  const endDate = rawEnd > today ? today : rawEnd;

  type Bucket = {
    label: string;
    actual: number;
    /** Laba setara sebulan penuh untuk regresi. */
    estimate: number;
    coveredDays: number;
    daysInMonth: number;
    isCurrent: boolean;
  };
  const buckets: Bucket[] = [];
  if (startDate <= endDate) {
    let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
    while (cursor <= endDate) {
      const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      const monthEnd = addDays(next, -1);
      const segStart = cursor < startDate ? startDate : cursor;
      const segEnd = monthEnd > endDate ? endDate : monthEnd;
      const fromKey = keyOf(segStart);
      const toKey = keyOf(segEnd);
      const list = transactions.filter((tx) => {
        const key = todayKey(tx.createdAt);
        return key >= fromKey && key <= toKey;
      });
      const actual = list.reduce((sum, tx) => sum + transactionProfit(tx), 0);
      const daysInMonth = new Date(next.getFullYear(), next.getMonth(), 0).getDate();
      const coveredDays = Math.max(1, Math.round(dayNumber(segEnd) - dayNumber(segStart)) + 1);
      buckets.push({
        label: monthShort(cursor),
        actual,
        estimate: (actual / coveredDays) * daysInMonth,
        coveredDays,
        daysInMonth,
        isCurrent: cursor.getFullYear() === today.getFullYear() && cursor.getMonth() === today.getMonth(),
      });
      cursor = next;
    }
  }

  const n = buckets.length;
  if (n === 0) {
    const nextDate = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return {
      points: [],
      slope: 0,
      nextProfit: 0,
      nextLabel: monthShort(nextDate),
      confidence: null,
      avgProfit: 0,
      totalProfit: 0,
      months: 0,
      growthPercent: null,
      currentProfit: 0,
      currentProjected: null,
      currentDays: 0,
      currentDaysTotal: new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate(),
    };
  }

  const meanX = (n - 1) / 2;
  const meanY = buckets.reduce((sum, bucket) => sum + bucket.estimate, 0) / n;
  let numerator = 0;
  let denominator = 0;
  buckets.forEach((bucket, index) => {
    numerator += (index - meanX) * (bucket.estimate - meanY);
    denominator += (index - meanX) ** 2;
  });
  const slope = denominator ? numerator / denominator : 0;
  const intercept = meanY - slope * meanX;

  let ssTotal = 0;
  let ssResidual = 0;
  buckets.forEach((bucket, index) => {
    const fitted = intercept + slope * index;
    ssTotal += (bucket.estimate - meanY) ** 2;
    ssResidual += (bucket.estimate - fitted) ** 2;
  });
  // R² baru bermakna dengan minimal 3 titik dan laba yang bervariasi.
  const confidence =
    n >= 3 && ssTotal > 0 ? Math.max(0, Math.min(1, 1 - ssResidual / ssTotal)) : null;

  const points: ForecastPoint[] = buckets.map((bucket, index) => {
    const fraction = bucket.coveredDays / bucket.daysInMonth;
    return {
      label: bucket.label,
      actual: Math.round(bucket.actual),
      // Prediksi dibandingkan pada periode yang sama: bulan yang belum penuh
      // memakai porsi tren sesuai hari yang sudah berjalan.
      predicted: Math.round((intercept + slope * index) * fraction),
      partial: bucket.coveredDays < bucket.daysInMonth,
      coveredDays: bucket.coveredDays,
      daysInMonth: bucket.daysInMonth,
    };
  });
  const lastDate = new Date(endDate.getFullYear(), endDate.getMonth() + 1, 1);
  const nextDate = new Date(lastDate.getFullYear(), lastDate.getMonth() + 1, 1);
  points.push({
    label: monthShort(lastDate),
    actual: null,
    predicted: Math.round(intercept + slope * n),
    partial: false,
    coveredDays: 0,
    daysInMonth: new Date(lastDate.getFullYear(), lastDate.getMonth() + 1, 0).getDate(),
  });
  points.push({
    label: monthShort(nextDate),
    actual: null,
    predicted: Math.round(intercept + slope * (n + 1)),
    partial: false,
    coveredDays: 0,
    daysInMonth: new Date(nextDate.getFullYear(), nextDate.getMonth() + 1, 0).getDate(),
  });

  const totalProfit = buckets.reduce((sum, bucket) => sum + bucket.actual, 0);
  const avgProfit = meanY;
  const lastEstimate = buckets[n - 1]?.estimate ?? 0;
  const previousEstimate = buckets[n - 2]?.estimate ?? 0;
  const currentBucket = buckets.find((bucket) => bucket.isCurrent);

  return {
    points,
    slope,
    nextProfit: Math.round(intercept + slope * n),
    nextLabel: monthShort(lastDate),
    confidence,
    avgProfit,
    totalProfit,
    months: n,
    growthPercent:
      n >= 2 && previousEstimate !== 0
        ? ((lastEstimate - previousEstimate) / Math.abs(previousEstimate)) * 100
        : null,
    currentProfit: currentBucket ? Math.round(currentBucket.actual) : 0,
    currentProjected: currentBucket ? Math.round(currentBucket.estimate) : null,
    currentDays: currentBucket ? currentBucket.coveredDays : 0,
    currentDaysTotal: currentBucket
      ? currentBucket.daysInMonth
      : new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate(),
  };
}
