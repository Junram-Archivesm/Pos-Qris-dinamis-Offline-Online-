/**
 * Arus kas (cash flow) sederhana berbasis uang yang benar-benar masuk/keluar:
 * - Penjualan dihitung pada waktu dibayar (paidAt), bukan saat pesanan dibuat.
 * - Piutang yang belum lunas belum dihitung sampai dilunasi.
 * - Pemasukan & pengeluaran manual mengikuti tanggal catatan di halaman Keuangan.
 */
import type { FinanceEntry, PaymentMethod, Transaction } from '../types';
import { todayKey } from './format';

export type CashFlowCategory = 'cash' | 'qris' | 'transfer' | 'receivable' | 'income' | 'expense';

export type CashFlowMovement = {
  id: string;
  at: string;
  label: string;
  category: CashFlowCategory;
  /** Positif = uang masuk, negatif = uang keluar. */
  amount: number;
};

export type CashFlowBreakdown = {
  cash: number;
  qris: number;
  transfer: number;
  receivable: number;
  income: number;
};

export type CashFlowSummary = {
  day: string;
  inflow: number;
  outflow: number;
  net: number;
  breakdown: CashFlowBreakdown;
  /** Saldo semua uang masuk dikurangi uang keluar yang tercatat (semua waktu). */
  balance: number;
  yesterdayNet: number;
  movements: CashFlowMovement[];
  updatedAt: number;
};

const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

const METHOD_CATEGORY: Record<PaymentMethod, 'cash' | 'qris' | 'transfer'> = {
  cash: 'cash',
  qris: 'qris',
  transfer: 'transfer',
};

function entryDay(entry: FinanceEntry): string {
  return entry.date || todayKey(entry.createdAt);
}

function isValidDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * Ringkas arus kas untuk satu hari (default hari ini) sekaligus saldo kas
 * tercatat. `transactions` dan `financeEntries` sudah dinormalisasi store.
 */
export function buildCashFlow(
  transactions: Transaction[],
  financeEntries: FinanceEntry[],
  day = todayKey(),
): CashFlowSummary {
  const yesterdayDate = new Date(`${day}T00:00:00`);
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = todayKey(yesterdayDate.toISOString());

  const breakdown: CashFlowBreakdown = { cash: 0, qris: 0, transfer: 0, receivable: 0, income: 0 };
  const movements: CashFlowMovement[] = [];
  let inflow = 0;
  let outflow = 0;
  let balance = 0;
  let yesterdayNet = 0;

  const addInflow = (
    category: keyof CashFlowBreakdown,
    amount: number,
    at: string,
    label: string,
    id: string,
    when: string,
  ) => {
    if (amount <= 0) return;
    balance += amount;
    if (when === yesterday) yesterdayNet += amount;
    if (when !== day) return;
    breakdown[category] += amount;
    inflow += amount;
    movements.push({ id, at, label, category, amount });
  };

  const addOutflow = (amount: number, at: string, label: string, id: string, when: string) => {
    if (amount <= 0) return;
    balance -= amount;
    if (when === yesterday) yesterdayNet -= amount;
    if (when !== day) return;
    outflow += amount;
    movements.push({ id, at, label, category: 'expense', amount: -amount });
  };

  transactions.forEach((tx) => {
    // Piutang belum lunas belum menjadi uang masuk.
    if (tx.paymentStatus === 'unpaid') return;
    const total = Number.isFinite(tx.total) ? tx.total : 0;
    if (total <= 0) return;
    const paidAt = tx.paidAt || tx.createdAt;
    const when = todayKey(paidAt);
    const labelOrder = tx.orderNo || 'Transaksi';

    // Pelunasan piutang: transaksi lama yang semula "Bayar Nanti".
    if (tx.settledReceivableAt) {
      addInflow(
        'receivable',
        total,
        paidAt,
        `Pelunasan piutang ${labelOrder}`,
        `tx-${tx.id}`,
        when,
      );
      return;
    }

    const parts = tx.payments?.filter((part) => part.amount > 0) ?? [];
    if (parts.length) {
      parts.forEach((part, index) => {
        const method: PaymentMethod =
          part.method === 'qris' || part.method === 'transfer' ? part.method : 'cash';
        addInflow(
          METHOD_CATEGORY[method],
          part.amount,
          paidAt,
          `Penjualan ${labelOrder} • ${part.label || METHOD_LABEL[method]}`,
          `tx-${tx.id}-${index}`,
          when,
        );
      });
      return;
    }

    const method: PaymentMethod =
      tx.method === 'qris' || tx.method === 'transfer' ? tx.method : 'cash';
    addInflow(
      METHOD_CATEGORY[method],
      total,
      paidAt,
      `Penjualan ${labelOrder} • ${METHOD_LABEL[method]}`,
      `tx-${tx.id}`,
      when,
    );
  });

  financeEntries.forEach((entry) => {
    const amount = Number.isFinite(entry.amount) ? entry.amount : 0;
    if (amount <= 0) return;
    const when = entryDay(entry);
    if (!isValidDay(when)) return;
    const at = entry.createdAt || `${when}T00:00:00`;
    const detail = entry.note ? ` — ${entry.note}` : '';
    if (entry.type === 'income') {
      addInflow(
        'income',
        amount,
        at,
        `${entry.category || 'Pemasukan lain'}${detail}`,
        `fin-${entry.id}`,
        when,
      );
    } else {
      addOutflow(amount, at, `${entry.category || 'Pengeluaran'}${detail}`, `fin-${entry.id}`, when);
    }
  });

  movements.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return {
    day,
    inflow: Math.round(inflow),
    outflow: Math.round(outflow),
    net: Math.round(inflow - outflow),
    breakdown: {
      cash: Math.round(breakdown.cash),
      qris: Math.round(breakdown.qris),
      transfer: Math.round(breakdown.transfer),
      receivable: Math.round(breakdown.receivable),
      income: Math.round(breakdown.income),
    },
    balance: Math.round(balance),
    yesterdayNet: Math.round(yesterdayNet),
    movements,
    updatedAt: Date.now(),
  };
}

/** Angka untuk dibacakan suara, mis. "18.000 rupiah" agar jelas terdengar. */
function spokenMoney(value: number): string {
  const rounded = Math.round(Math.abs(value));
  return `${new Intl.NumberFormat('id-ID').format(rounded)} rupiah`;
}

/** Kalimat suara arus kas yang mudah dipahami. */
export function cashFlowSpeech(summary: CashFlowSummary): string {
  const time = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const arah =
    summary.net > 0
      ? 'kas bertambah'
      : summary.net < 0
        ? 'kas berkurang'
        : 'kas tidak berubah';
  const masuk = summary.inflow;
  const keluar = summary.outflow;
  const netPrefix = summary.net < 0 ? 'minus ' : '';
  return [
    `Arus kas hari ini pukul ${time.replace(':', '.')}.`,
    `Uang masuk ${spokenMoney(masuk)}, terdiri dari penjualan tunai ${spokenMoney(summary.breakdown.cash)}, QRIS ${spokenMoney(summary.breakdown.qris)}, transfer ${spokenMoney(summary.breakdown.transfer)}, pelunasan piutang ${spokenMoney(summary.breakdown.receivable)}, dan pemasukan lain ${spokenMoney(summary.breakdown.income)}.`,
    `Uang keluar ${spokenMoney(keluar)}.`,
    `Arus kas bersih ${netPrefix}${spokenMoney(summary.net)}, artinya ${arah}.`,
    `Saldo kas tercatat ${spokenMoney(summary.balance)}.`,
  ].join(' ');
}
