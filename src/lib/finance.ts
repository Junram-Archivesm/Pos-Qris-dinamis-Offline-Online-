import type { FinanceEntry, Transaction } from '../types';

/** Gross profit of a transaction, tolerant of records created before profit tracking. */
export function transactionProfit(tx: Transaction): number {
  const base =
    typeof tx.grossProfit === 'number'
      ? tx.grossProfit
      : tx.subtotal - tx.discount - tx.items.reduce((sum, item) => sum + (item.cost ?? 0) * item.qty, 0);
  // Biaya platform marketplace ditanggung penjual sehingga mengurangi laba.
  return base - Math.max(0, tx.platformFee ?? 0);
}

export type ProfitSplit = {
  /** Laba kotor = penjualan bersih − HPP. */
  grossProfit: number;
  grossMargin: number;
  /** Laba bersih = laba kotor + tip + pemasukan lain − beban. */
  netProfit: number;
  netMargin: number;
  otherIncome: number;
  /** Laba/rugi = status akhir dari laba bersih. */
  status: 'profit' | 'loss';
};

export type FinanceSummary = {
  sales: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  tips: number;
  manualIncome: number;
  expense: number;
  balance: number;
  netProfit: number;
  entryCount: number;
};

/**
 * Memecah laba menjadi tiga angka spesifik: laba kotor, laba bersih, dan
 * status laba/rugi. Margin dihitung terhadap penjualan bersih (setelah diskon).
 */
export function profitSplit(summary: FinanceSummary): ProfitSplit {
  const base = summary.netSales > 0 ? summary.netSales : 0;
  return {
    grossProfit: summary.grossProfit,
    grossMargin: base > 0 ? (summary.grossProfit / base) * 100 : 0,
    netProfit: summary.netProfit,
    netMargin: base > 0 ? (summary.netProfit / base) * 100 : 0,
    otherIncome: summary.tips + summary.manualIncome,
    status: summary.netProfit >= 0 ? 'profit' : 'loss',
  };
}

export const INCOME_CATEGORIES = ['Pemasukan lain', 'Modal awal', 'Bunga / bagi hasil', 'Lainnya'];
export const EXPENSE_CATEGORIES = [
  'Bahan baku',
  'Gaji karyawan',
  'Sewa tempat',
  'Listrik & air',
  'Operasional',
  'Peralatan',
  'Lainnya',
];

/**
 * @param filter optional ISO-date predicate (e.g. only today) applied to both
 * sales and manual entries.
 */
export function summarizeFinance(
  transactions: Transaction[],
  entries: FinanceEntry[],
  filter?: (iso: string) => boolean,
): FinanceSummary {
  const txs = filter ? transactions.filter((tx) => filter(tx.createdAt)) : transactions;
  const items = filter ? entries.filter((entry) => filter(entry.date)) : entries;

  const sales = txs.reduce((sum, tx) => sum + tx.total, 0);
  const netSales = txs.reduce((sum, tx) => sum + (tx.subtotal - tx.discount), 0);
  const cogs = txs.reduce(
    (sum, tx) => sum + (typeof tx.costTotal === 'number' ? tx.costTotal : tx.items.reduce((s, item) => s + (item.cost ?? 0) * item.qty, 0)),
    0,
  );
  const grossProfit = txs.reduce((sum, tx) => sum + transactionProfit(tx), 0);
  const tips = txs.reduce((sum, tx) => sum + (tx.tip ?? 0), 0);
  const manualIncome = items
    .filter((entry) => entry.type === 'income')
    .reduce((sum, entry) => sum + entry.amount, 0);
  const expense = items
    .filter((entry) => entry.type === 'expense')
    .reduce((sum, entry) => sum + entry.amount, 0);

  return {
    sales,
    netSales,
    cogs,
    grossProfit,
    tips,
    manualIncome,
    expense,
    balance: sales + manualIncome - expense,
    netProfit: grossProfit + tips + manualIncome - expense,
    entryCount: items.length,
  };
}
