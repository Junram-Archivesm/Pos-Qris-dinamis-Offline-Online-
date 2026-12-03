/**
 * Gaji karyawan: label kategori, pengingat (toast) berisi tanggal, serta
 * RB cost — rasio beban gaji terhadap laba kotor periode supaya pengeluaran
 * gaji tetap aman dan adil, bukan sekadar angka yang ditebak.
 */
import type { Payroll, PayrollPeriod } from '../types';
import { formatDateOnly, rupiah, todayKey } from './format';

export const PAYROLL_PERIOD_LABEL: Record<PayrollPeriod, string> = {
  weekly: 'Mingguan',
  monthly: 'Bulanan',
};

/** Pesan pengingat bawaan; kata-katanya bisa diganti dari halaman Keuangan. */
export const PAYROLL_MESSAGE_DEFAULT =
  'Gaji {nama} ({kategori}) • {tanggal}. Sebutkan tanggal, kategori Mingguan atau bulanan dari usahamu/kerjamu 🤑💸💸💸';

/** Gaji dianggap jatuh tempo bila tanggalnya sudah lewat/hari ini dan belum dibayar. */
export function payrollIsDue(payroll: Payroll, day = todayKey()): boolean {
  return !payroll.paidAt && payroll.dueDate <= day;
}

/** Isi pesan pengingat: placeholder diganti data gaji, kosong → pesan bawaan. */
export function payrollMessage(template: string, payroll: Payroll): string {
  const body = (template || '').trim() || PAYROLL_MESSAGE_DEFAULT;
  return body
    .replace(/\{nama\}/gi, payroll.name.trim() || 'staf')
    .replace(/\{kategori\}/gi, PAYROLL_PERIOD_LABEL[payroll.period])
    .replace(/\{tanggal\}/gi, formatDateOnly(payroll.dueDate))
    .replace(/\{nominal\}/gi, rupiah(payroll.amount));
}

/** Awal jendela laba untuk satu kategori gaji: 7 hari (mingguan) atau 30 hari. */
export function payrollWindowStart(period: PayrollPeriod, day = todayKey()): string {
  const days = period === 'weekly' ? 7 : 30;
  const [year, month, date] = day.split('-').map(Number);
  const start = new Date(year, (month ?? 1) - 1, date ?? 1);
  start.setDate(start.getDate() - (days - 1));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
}

/** RB cost: persentase gaji terhadap laba kotor; null bila laba belum ada. */
export function payrollRatio(amount: number, grossProfit: number): number | null {
  if (!Number.isFinite(grossProfit) || grossProfit <= 0) return null;
  return (Math.max(0, amount) / grossProfit) * 100;
}

export type PayrollVerdict = { label: string; tone: 'safe' | 'warn' | 'empty' };

/** Putusan RB cost terhadap ambang yang diatur pemilik toko. */
export function payrollVerdict(ratio: number | null, maxRatio: number): PayrollVerdict {
  if (ratio === null) return { label: 'Belum ada laba', tone: 'empty' };
  if (ratio <= maxRatio) return { label: 'Aman & adil', tone: 'safe' };
  return { label: 'Beban gaji tinggi', tone: 'warn' };
}
