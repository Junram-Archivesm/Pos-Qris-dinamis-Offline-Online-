/**
 * Ringkasan laporan yang dipakai bersama oleh halaman Laporan, unduhan PDF,
 * dan live mirror laporan. Satu sumber angka supaya ketiganya selalu sama.
 */
import type { FinanceEntry, Product, Transaction } from '../types';
import { todayKey } from './format';
import { transactionProfit } from './finance';
import { paymentLabel } from './payment';
import { availableStock } from './catalog';

export type ReportShare = {
  generatedAt: string;
  revenue: number;
  profit: number;
  netProfit: number;
  expense: number;
  count: number;
  items: number;
  avgTicket: number;
  discount: number;
  tax: number;
  tip: number;
  todayRevenue: number;
  todayCount: number;
  todayProfit: number;
  payments: { label: string; count: number; amount: number }[];
  days: { key: string; label: string; revenue: number; profit: number }[];
  top: { name: string; qty: number; revenue: number }[];
  recent: { orderNo: string; at: string; method: string; total: number; unpaid: boolean }[];
  lowStock: { name: string; stock: number }[];
};

export function buildReportShare(
  transactions: Transaction[],
  products: Product[],
  financeEntries: FinanceEntry[] = [],
): ReportShare {
  const today = todayKey();
  const todayTx = transactions.filter((tx) => todayKey(tx.createdAt) === today);
  const revenue = (list: Transaction[]) => list.reduce((sum, tx) => sum + tx.total, 0);
  const profit = (list: Transaction[]) => list.reduce((sum, tx) => sum + transactionProfit(tx), 0);
  const expense = financeEntries.reduce((sum, entry) => sum + (entry.type === 'expense' ? entry.amount : 0), 0);

  const itemMap = new Map<string, { name: string; qty: number; revenue: number }>();
  transactions.forEach((tx) => {
    tx.items.forEach((item) => {
      const current = itemMap.get(item.productId) ?? { name: item.name, qty: 0, revenue: 0 };
      itemMap.set(item.productId, {
        name: current.name,
        qty: current.qty + item.qty,
        revenue: current.revenue + item.price * item.qty,
      });
    });
  });

  const days: ReportShare['days'] = [];
  for (let index = 6; index >= 0; index -= 1) {
    const date = new Date();
    date.setDate(date.getDate() - index);
    const key = todayKey(date.toISOString());
    const list = transactions.filter((tx) => todayKey(tx.createdAt) === key);
    days.push({
      key,
      label: date.toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit' }),
      revenue: revenue(list),
      profit: profit(list),
    });
  }

  const qris = transactions.filter((tx) => tx.method === 'qris');
  const cash = transactions.filter((tx) => tx.method === 'cash');
  const transfer = transactions.filter((tx) => tx.method === 'transfer');

  return {
    generatedAt: new Date().toISOString(),
    revenue: revenue(transactions),
    profit: profit(transactions),
    netProfit: profit(transactions) - expense,
    expense,
    count: transactions.length,
    items: transactions.reduce((sum, tx) => sum + tx.items.reduce((qty, item) => qty + item.qty, 0), 0),
    avgTicket: transactions.length ? revenue(transactions) / transactions.length : 0,
    discount: transactions.reduce((sum, tx) => sum + tx.discount, 0),
    tax: transactions.reduce((sum, tx) => sum + tx.tax, 0),
    tip: transactions.reduce((sum, tx) => sum + (tx.tip ?? 0), 0),
    todayRevenue: revenue(todayTx),
    todayCount: todayTx.length,
    todayProfit: profit(todayTx),
    payments: [
      { label: 'Tunai', count: cash.length, amount: revenue(cash) },
      { label: 'QRIS', count: qris.length, amount: revenue(qris) },
      ...(transfer.length
        ? [{ label: 'Transfer', count: transfer.length, amount: revenue(transfer) }]
        : []),
    ],
    days,
    top: [...itemMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 10),
    recent: transactions.slice(0, 12).map((tx) => ({
      orderNo: tx.orderNo,
      at: tx.createdAt,
      method: paymentLabel(tx.method),
      total: tx.total,
      unpaid: tx.paymentStatus === 'unpaid',
    })),
    lowStock: products
      .filter((product) => !product.digital && availableStock(product, products) <= 10)
      .sort((a, b) => availableStock(a, products) - availableStock(b, products))
      .slice(0, 6)
      .map((product) => ({ name: product.name, stock: availableStock(product, products) })),
  };
}
