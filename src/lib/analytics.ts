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

export type ForecastPoint = { label: string; actual: number | null; predicted: number | null };

export type Forecast = {
  points: ForecastPoint[];
  slope: number;
  nextProfit: number;
  nextLabel: string;
  confidence: number;
  avgProfit: number;
  totalProfit: number;
  months: number;
  growthPercent: number | null;
};

/**
 * Proyeksi laba bulan berikutnya dari laba bulanan pada rentang data.
 * Memakai regresi linear sederhana (kemiringan + intersep) dan R² sebagai
 * gambaran seberapa cocok trennya — seluruhnya lokal, tanpa API.
 */
export function profitForecast(transactions: Transaction[], range: DateRange): Forecast {
  const startDate = parseKey(range.from);
  const endDate = parseKey(range.to);
  const buckets: { label: string; profit: number }[] = [];
  let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
  while (cursor <= endDate) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    const list = transactions.filter((tx) => {
      const key = todayKey(tx.createdAt);
      return key >= keyOf(cursor > startDate ? cursor : startDate) && key <= keyOf(addDays(next, -1) > endDate ? endDate : addDays(next, -1));
    });
    buckets.push({
      label: monthShort(cursor),
      profit: list.reduce((sum, tx) => sum + transactionProfit(tx), 0),
    });
    cursor = next;
  }

  const n = buckets.length;
  const meanX = n > 0 ? (n - 1) / 2 : 0;
  const meanY = n > 0 ? buckets.reduce((sum, bucket) => sum + bucket.profit, 0) / n : 0;
  let numerator = 0;
  let denominator = 0;
  buckets.forEach((bucket, index) => {
    numerator += (index - meanX) * (bucket.profit - meanY);
    denominator += (index - meanX) ** 2;
  });
  const slope = denominator ? numerator / denominator : 0;
  const intercept = meanY - slope * meanX;

  let ssTotal = 0;
  let ssResidual = 0;
  buckets.forEach((bucket, index) => {
    const fitted = intercept + slope * index;
    ssTotal += (bucket.profit - meanY) ** 2;
    ssResidual += (bucket.profit - fitted) ** 2;
  });
  const confidence = ssTotal > 0 ? Math.max(0, Math.min(1, 1 - ssResidual / ssTotal)) : 0;

  const points: ForecastPoint[] = buckets.map((bucket, index) => ({
    label: bucket.label,
    actual: bucket.profit,
    predicted: Math.round(intercept + slope * index),
  }));
  const nextDate = new Date(endDate.getFullYear(), endDate.getMonth() + 1, 1);
  points.push({ label: monthShort(nextDate), actual: null, predicted: Math.round(intercept + slope * n) });
  points.push({
    label: monthShort(new Date(endDate.getFullYear(), endDate.getMonth() + 2, 1)),
    actual: null,
    predicted: Math.round(intercept + slope * (n + 1)),
  });

  const totalProfit = buckets.reduce((sum, bucket) => sum + bucket.profit, 0);
  const last = buckets[n - 1]?.profit ?? 0;
  const previous = buckets[n - 2]?.profit ?? 0;

  return {
    points,
    slope,
    nextProfit: Math.round(intercept + slope * n),
    nextLabel: monthShort(nextDate),
    confidence,
    avgProfit: n ? totalProfit / n : 0,
    totalProfit,
    months: n,
    growthPercent: previous !== 0 ? ((last - previous) / Math.abs(previous)) * 100 : null,
  };
}
