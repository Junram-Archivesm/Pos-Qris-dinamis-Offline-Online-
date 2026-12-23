/**
 * Ringkasan jadwal & akurasi untuk Dashboard Real-Time:
 * - jadwal pesanan antar/jemput (field `schedule` pada transaksi),
 * - jadwal gaji karyawan (payroll),
 * - jadwal pesan WhatsApp otomatis,
 * plus akurasi prediksi laba dibanding laba aktual.
 */
import type { Payroll, Transaction } from '../types';
import type { DateRange } from './analytics';
import { addDays, keyOf, parseKey, profitForecast } from './analytics';
import { todayKey } from './format';
import type { WaSchedule } from './whatsapp';

export type ScheduleSourceKey = 'orders' | 'payroll' | 'wa';

export type ScheduleSourceStats = {
  key: ScheduleSourceKey;
  label: string;
  /** Semua jadwal pada periode laporan. */
  total: number;
  /** Jadwal yang waktunya sudah lewat (bisa dinilai tepat waktu atau tidak). */
  due: number;
  /** Jadwal yang selesai/terkirim/dibayar tepat waktu. */
  onTime: number;
  accuracy: number | null;
  note: string;
};

export type ScheduleWeekPoint = {
  label: string;
  total: number;
  due: number;
  onTime: number;
  accuracy: number | null;
};

export type ScheduleStats = {
  sources: ScheduleSourceStats[];
  total: number;
  due: number;
  onTime: number;
  accuracy: number | null;
  /** Akurasi proyeksi laba bulanan (100% = prediksi sama persis dengan aktual). */
  forecastAccuracy: number | null;
  forecastMonths: number;
  todayDue: number;
  todayOnTime: number;
  timeline: ScheduleWeekPoint[];
};

function percent(part: number, total: number): number | null {
  return total > 0 ? (part / total) * 100 : null;
}

function inRange(iso: string, range: DateRange): boolean {
  const key = todayKey(iso);
  return key >= range.from && key <= range.to;
}

function isPast(iso: string, nowMs: number): boolean {
  const time = Date.parse(iso);
  return Number.isFinite(time) && time <= nowMs;
}

function finishedAt(tx: Transaction): string {
  return tx.statusUpdatedAt || tx.paidAt || tx.createdAt;
}

/** Label minggu ringkas, mis. "12/01". */
function bucketLabel(from: string): string {
  return `${from.slice(8)}/${from.slice(5, 7)}`;
}

export function buildScheduleStats(input: {
  transactions: Transaction[];
  payrolls: Payroll[];
  waSchedules: WaSchedule[];
  range: DateRange;
  nowMs?: number;
}): ScheduleStats {
  const { transactions, payrolls, waSchedules, range } = input;
  const nowMs = input.nowMs ?? Date.now();
  const today = todayKey();

  // ---------- Pesanan berjadwal antar/jemput ----------
  const orders = transactions.filter((tx) => Boolean(tx.schedule) && inRange(tx.schedule as string, range));
  let ordersDue = 0;
  let ordersOnTime = 0;
  const orderTimes = new Map<string, { dueMs: number; onTime: boolean; due: boolean }>();
  orders.forEach((tx) => {
    const schedule = tx.schedule as string;
    const dueMs = Date.parse(schedule);
    const due = Number.isFinite(dueMs) && dueMs <= nowMs;
    const done = (tx.orderStatus ?? 'done') === 'done';
    const onTime = due && done && Date.parse(finishedAt(tx)) <= dueMs;
    if (due) ordersDue += 1;
    if (onTime) ordersOnTime += 1;
    orderTimes.set(tx.id, { dueMs, onTime, due });
  });

  // ---------- Jadwal gaji ----------
  const payslips = payrolls.filter((row) => inRange(`${row.dueDate}T12:00:00`, range));
  let payrollDue = 0;
  let payrollOnTime = 0;
  const payrollTimes = new Map<string, { due: boolean; onTime: boolean; dueDate: string }>();
  payslips.forEach((row) => {
    const due = row.dueDate <= today;
    const onTime = Boolean(row.paidAt) && todayKey(row.paidAt) <= row.dueDate;
    if (due) payrollDue += 1;
    if (onTime) payrollOnTime += 1;
    payrollTimes.set(row.id, { due, onTime, dueDate: row.dueDate });
  });

  // ---------- Jadwal pesan WhatsApp ----------
  const waRows = waSchedules.filter((row) => inRange(row.sendAt, range));
  let waDue = 0;
  let waOnTime = 0;
  const waTimes = new Map<string, { due: boolean; onTime: boolean; sendAt: string }>();
  waRows.forEach((row) => {
    const due = isPast(row.sendAt, nowMs);
    const onTime = row.status === 'sent';
    if (due) waDue += 1;
    if (onTime) waOnTime += 1;
    waTimes.set(row.id, { due, onTime, sendAt: row.sendAt });
  });

  const sources: ScheduleSourceStats[] = [
    {
      key: 'orders',
      label: 'Pesanan antar/jemput',
      total: orders.length,
      due: ordersDue,
      onTime: ordersOnTime,
      accuracy: percent(ordersOnTime, ordersDue),
      note: 'pesanan selesai sebelum jam jadwal',
    },
    {
      key: 'payroll',
      label: 'Gaji karyawan',
      total: payslips.length,
      due: payrollDue,
      onTime: payrollOnTime,
      accuracy: percent(payrollOnTime, payrollDue),
      note: 'gaji dibayar tepat tanggal',
    },
    {
      key: 'wa',
      label: 'Pesan WhatsApp',
      total: waRows.length,
      due: waDue,
      onTime: waOnTime,
      accuracy: percent(waOnTime, waDue),
      note: 'pesan terjadwal berhasil terkirim',
    },
  ];

  // ---------- Akurasi prediksi laba vs aktual ----------
  const forecast = profitForecast(transactions, range);
  const pairs = forecast.points.filter(
    (
      point,
    ): point is (typeof forecast.points)[number] & { actual: number; predicted: number } =>
      point.actual !== null && point.predicted !== null,
  );
  const errors = pairs.map(
    (point) => Math.abs(point.actual - point.predicted) / Math.max(Math.abs(point.actual), 1),
  );
  const forecastAccuracy = errors.length
    ? Math.max(0, 100 - (errors.reduce((sum, value) => sum + value, 0) / errors.length) * 100)
    : null;

  // ---------- Timeline mingguan ----------
  const start = parseKey(range.from);
  const end = parseKey(range.to);
  const timeline: ScheduleWeekPoint[] = [];
  let cursor = start;
  while (cursor <= end) {
    const from = keyOf(cursor);
    const endOfBucket = addDays(cursor, 6);
    const to = keyOf(endOfBucket > end ? end : endOfBucket);
    const inBucket = (key: string) => key >= from && key <= to;

    let total = 0;
    let due = 0;
    let onTime = 0;

    orders.forEach((tx) => {
      const info = orderTimes.get(tx.id);
      if (!info || !inBucket(todayKey(tx.schedule as string))) return;
      total += 1;
      if (info.due) due += 1;
      if (info.onTime) onTime += 1;
    });
    payslips.forEach((row) => {
      const info = payrollTimes.get(row.id);
      if (!info || !inBucket(info.dueDate)) return;
      total += 1;
      if (info.due) due += 1;
      if (info.onTime) onTime += 1;
    });
    waRows.forEach((row) => {
      const info = waTimes.get(row.id);
      if (!info || !inBucket(todayKey(info.sendAt))) return;
      total += 1;
      if (info.due) due += 1;
      if (info.onTime) onTime += 1;
    });

    timeline.push({ label: bucketLabel(from), total, due, onTime, accuracy: percent(onTime, due) });
    cursor = addDays(cursor, 7);
  }

  const total = sources.reduce((sum, source) => sum + source.total, 0);
  const due = sources.reduce((sum, source) => sum + source.due, 0);
  const onTime = sources.reduce((sum, source) => sum + source.onTime, 0);

  const todayDue =
    orders.filter((tx) => {
      const info = orderTimes.get(tx.id);
      return Boolean(info?.due) && todayKey(tx.schedule as string) === today;
    }).length +
    payslips.filter((row) => row.dueDate === today).length +
    waRows.filter((row) => waTimes.get(row.id)?.due && todayKey(row.sendAt) === today).length;

  const todayOnTime =
    orders.filter((tx) => {
      const info = orderTimes.get(tx.id);
      return Boolean(info?.onTime) && todayKey(tx.schedule as string) === today;
    }).length +
    payslips.filter((row) => payrollTimes.get(row.id)?.onTime && row.dueDate === today).length +
    waRows.filter((row) => {
      const info = waTimes.get(row.id);
      return Boolean(info?.onTime) && todayKey(row.sendAt) === today;
    }).length;

  return {
    sources,
    total,
    due,
    onTime,
    accuracy: percent(onTime, due),
    forecastAccuracy,
    forecastMonths: pairs.length,
    todayDue,
    todayOnTime,
    timeline,
  };
}
