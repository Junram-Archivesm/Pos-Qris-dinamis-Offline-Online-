import { useMemo, useState } from 'react';
import { transactionProfit, useStore } from '../state/store';
import { summarizeFinance } from '../lib/finance';
import { dateKeyToLabel, formatDateTime, isMedalRank, rankLabel, relativeTime, rupiah, todayKey } from '../lib/format';
import { buildRecommendations } from '../lib/recommend';
import { buildReportShare } from '../lib/reportShare';
import { downloadReportPdf } from '../lib/reportPdf';
import { reportMirrorUrl } from '../lib/mirror';
import { openChildWindow } from '../lib/fullscreen';
import { copyText } from '../lib/download';
import { notifyEvent } from '../lib/notify';
import { announce } from '../lib/voice';
import { buildCashFlow, cashFlowSpeech, type CashFlowCategory } from '../lib/cashFlow';
import { useNow, usePersisted } from '../lib/storage';
import type { Transaction } from '../types';
import { Icon } from '../components/Icons';
import { SwipeToDelete } from '../components/SwipeToDelete';
import { ProfitSplit } from '../components/ProfitSplit';
import { RatingStars } from '../components/RatingStars';
import { LiveClock } from '../components/LiveClock';
import { AnalyticsPanel } from '../components/AnalyticsPanel';
import { DifferenceSplineChart, Sparkline } from '../components/AnalyticsCharts';
import { ChartZoomFrame } from '../components/ChartZoom';
import type { Chart3DSpec } from '../lib/chart3d';
import { FlowDiagram } from '../components/FlowDiagram';
import { SankeyChart } from '../components/SankeyChart';
import { RadarChart } from '../components/RadarChart';
import { addDays, dailySeries, keyOf, periodRange, startOfWeek, weeklyStats } from '../lib/analytics';
import { paymentBadge, paymentLabel } from '../lib/payment';
import { busyHours } from '../lib/ideaInsights';
import { availableStock } from '../lib/catalog';
import { RESTOCK_TARGET, RESTOCK_THRESHOLD, buildSupplierRestock } from '../lib/supplierRestock';

/** Rata-rata transaksi per jam dengan satu angka desimal, mis. "2,3". */
function averageText(value: number): string {
  return value.toLocaleString('id-ID', { maximumFractionDigits: 1 });
}

/** Format jam dua digit, mis. "09:00". */
function hourText(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

/** Warna tiap sumbu hari pada radar performa 7 hari. */
const RADAR_DAY_COLORS = ['#0f766e', '#2563eb', '#c2410c', '#b45309', '#7c3aed', '#dc2626', '#0369a1'];

const CASH_CATEGORY_LABEL: Record<CashFlowCategory, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
  receivable: 'Pelunasan piutang',
  income: 'Pemasukan lain',
  expense: 'Pengeluaran',
};

/** Jam mutasi arus kas, mis. "10.30". */
function clockLabel(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

/** Draft hapus transaksi: hanya data transaksi yang bentuknya valid yang dipakai. */
function sanitizeReportDrafts(value: unknown): Transaction[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Transaction =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as Transaction).id === 'string' &&
      typeof (item as Transaction).orderNo === 'string' &&
      Number.isFinite((item as Transaction).total),
  );
}

export function ReportsPage() {
  const {
    transactions,
    products,
    financeEntries,
    ratings,
    feedbacks,
    suppliers,
    settings,
    deleteTransactions,
    restoreTransactions,
  } = useStore();
  // "x menit lalu" cukup diperbarui tiap 30 detik; jam berjalan punya komponen sendiri.
  const now = useNow(30000);
  // Prediksi jam ramai diperbarui tiap 5 detik agar angka live mengikuti transaksi masuk.
  const busyNow = useNow(5000);
  const [metric, setMetric] = useState<'revenue' | 'profit'>('revenue');
  // Transaksi yang dihapus lewat geser (swipe) masuk ke draft dulu, belum permanen.
  const [drafts, setDrafts] = usePersisted<Transaction[]>('kasir.reportDrafts.v1', [], sanitizeReportDrafts);
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftToDelete, setDraftToDelete] = useState<Transaction | null>(null);
  const [draftConfirm, setDraftConfirm] = useState('');
  const [topPeriod, setTopPeriod] = useState<'today' | 'yesterday' | '7' | '30' | 'custom'>('7');
  const [customFrom, setCustomFrom] = useState(() => todayKey());
  const [customTo, setCustomTo] = useState(() => todayKey());
  // Difference Spline Chart: mode 8 minggu atau mode custom per hari.
  const [splineMode, setSplineMode] = useState<'week' | 'custom'>('week');
  const [splineFrom, setSplineFrom] = useState(() => keyOf(addDays(new Date(), -6)));
  const [splineTo, setSplineTo] = useState(() => todayKey());
  const [shareNote, setShareNote] = useState('');
  const [cashDetailOpen, setCashDetailOpen] = useState(false);
  const reportShare = useMemo(
    () => buildReportShare(transactions, products, financeEntries),
    [transactions, products, financeEntries],
  );
  const busy = useMemo(() => busyHours(transactions, busyNow), [transactions, busyNow]);
  const supplierRestock = useMemo(() => buildSupplierRestock(products, suppliers), [products, suppliers]);
  const supplierRestockQty = supplierRestock.reduce((sum, group) => sum + group.totalQty, 0);
  const supplierRestockCost = supplierRestock.reduce((sum, group) => sum + group.estimatedCost, 0);
  const supplierRestockProducts = supplierRestock.reduce((sum, group) => sum + group.items.length, 0);

  /** Pindahkan transaksi ke draft hapus (belum dihapus permanen). */
  function moveToDraft(ids: string[]) {
    if (!ids.length) return;
    const remove = new Set(ids);
    const moving = transactions.filter((tx) => remove.has(tx.id));
    if (!moving.length) return;
    setDrafts((prev) => [...moving, ...prev.filter((item) => !remove.has(item.id))]);
    deleteTransactions(ids);
    setDraftOpen(true);
  }

  function moveAllToDraft() {
    moveToDraft(transactions.map((tx) => tx.id));
  }

  /** Kembalikan satu transaksi dari draft ke laporan. */
  function restoreDraft(tx: Transaction) {
    setDrafts((prev) => prev.filter((item) => item.id !== tx.id));
    restoreTransactions([tx]);
  }

  function restoreAllDrafts() {
    if (!drafts.length) return;
    const items = [...drafts];
    setDrafts([]);
    restoreTransactions(items);
  }

  function askPermanentDelete(tx: Transaction) {
    setDraftToDelete(tx);
    setDraftConfirm('');
  }

  const draftConfirmOk = draftConfirm.trim().toUpperCase() === 'DELETE';

  function deleteDraftPermanently() {
    if (!draftToDelete || !draftConfirmOk) return;
    const id = draftToDelete.id;
    setDrafts((prev) => prev.filter((item) => item.id !== id));
    setDraftToDelete(null);
    setDraftConfirm('');
  }

  async function downloadPdf() {
    try {
      // PDF memuat logo toko, jadi penyusunannya menunggu gambar siap.
      const file = await downloadReportPdf(settings, reportShare);
      setShareNote(`PDF ${file} diunduh — siap dikirim atau dicetak.`);
      notifyEvent({
        title: 'Laporan PDF siap',
        message: `${file} • ${reportShare.count} transaksi, omzet ${rupiah(reportShare.revenue)}.`,
        tone: 'success',
        motion: 'happy',
        tag: 'kasir-report-pdf',
      });
    } catch (error) {
      setShareNote((error as Error).message);
    }
  }

  async function openReportMirror() {
    const url = reportMirrorUrl();
    openChildWindow(url, 'kasir-laporan');
    const copied = await copyText(url);
    setShareNote(
      copied
        ? 'Live mirror laporan dibuka dan tautannya disalin — angka mengikuti transaksi kasir secara langsung.'
        : 'Live mirror laporan dibuka di tab baru — angka mengikuti transaksi kasir secara langsung.',
    );
  }

  async function copyMirrorLink() {
    const copied = await copyText(reportMirrorUrl());
    setShareNote(copied ? 'Tautan live mirror laporan disalin.' : 'Browser memblokir clipboard.');
  }

  const ratingAvg = ratings.length
    ? ratings.reduce((sum, rating) => sum + rating.stars, 0) / ratings.length
    : 0;

  const finance = useMemo(
    () => summarizeFinance(transactions, financeEntries),
    [transactions, financeEntries],
  );
  const financeToday = useMemo(
    () => summarizeFinance(transactions, financeEntries, (iso) => todayKey(iso) === todayKey()),
    [transactions, financeEntries],
  );
  // Arus kas live: dihitung ulang tiap 5 detik dan setiap transaksi/catatan berubah.
  const cashFlow = useMemo(
    () => buildCashFlow(transactions, financeEntries, todayKey(new Date(busyNow).toISOString())),
    [transactions, financeEntries, busyNow],
  );

  function speakCashFlow() {
    announce(cashFlowSpeech(cashFlow), { force: true });
  }

  function openCashDetail() {
    setCashDetailOpen(true);
    speakCashFlow();
  }

  const stats = useMemo(() => {
    const today = todayKey();
    const todayTx = transactions.filter((tx) => todayKey(tx.createdAt) === today);
    const revenue = (list: typeof transactions) => list.reduce((sum, tx) => sum + tx.total, 0);
    const profit = (list: typeof transactions) => list.reduce((sum, tx) => sum + transactionProfit(tx), 0);

    const todayRevenue = revenue(todayTx);
    const todayProfit = profit(todayTx);
    const allRevenue = revenue(transactions);
    const allProfit = profit(transactions);
    const netSales = transactions.reduce((sum, tx) => sum + (tx.subtotal - tx.discount), 0);
    const margin = netSales > 0 ? (allProfit / netSales) * 100 : 0;
    const tipTotal = transactions.reduce((sum, tx) => sum + (tx.tip ?? 0), 0);
    const qris = transactions.filter((tx) => tx.method === 'qris');
    const cash = transactions.filter((tx) => tx.method === 'cash');
    const transfer = transactions.filter((tx) => tx.method === 'transfer');

    const days: { key: string; label: string; revenue: number; profit: number }[] = [];
    for (let index = 6; index >= 0; index--) {
      const date = new Date();
      date.setDate(date.getDate() - index);
      const key = todayKey(date.toISOString());
      const list = transactions.filter((tx) => todayKey(tx.createdAt) === key);
      days.push({
        key,
        label: date.toLocaleDateString('id-ID', { weekday: 'short' }),
        revenue: revenue(list),
        profit: profit(list),
      });
    }

    // Produk digital tanpa stok fisik tidak perlu restok; bundling memakai stok komponen.
    const lowStock = [...products]
      .filter((product) => !product.digital && availableStock(product, products) <= 10)
      .sort((a, b) => availableStock(a, products) - availableStock(b, products))
      .slice(0, 6);

    return {
      todayRevenue,
      todayProfit,
      todayCount: todayTx.length,
      allRevenue,
      allProfit,
      allCount: transactions.length,
      avgTicket: transactions.length ? allRevenue / transactions.length : 0,
      margin,
      tipTotal,
      qrisRevenue: revenue(qris),
      cashRevenue: revenue(cash),
      qrisCount: qris.length,
      cashCount: cash.length,
      transferRevenue: revenue(transfer),
      transferCount: transfer.length,
      itemsSold: transactions.reduce(
        (sum, tx) => sum + tx.items.reduce((qty, item) => qty + item.qty, 0),
        0,
      ),
      days,
      lowStock,
      todayList: todayTx.slice(0, 6),
      latest: transactions[0],
    };
  }, [transactions, products]);

  const topProducts = useMemo(() => {
    const offsetKey = (offset: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return todayKey(date.toISOString());
    };
    let from = '';
    let to = '';
    if (topPeriod === 'today') {
      from = todayKey();
      to = from;
    } else if (topPeriod === 'yesterday') {
      from = offsetKey(-1);
      to = from;
    } else if (topPeriod === '7') {
      from = offsetKey(-6);
      to = todayKey();
    } else if (topPeriod === '30') {
      from = offsetKey(-29);
      to = todayKey();
    } else {
      from = customFrom;
      to = customTo;
    }

    const map = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
    transactions.forEach((tx) => {
      const key = todayKey(tx.createdAt);
      if (from && key < from) return;
      if (to && key > to) return;
      // Biaya platform dialokasikan proporsional supaya laba produk sama dengan ekspor.
      const fee = Math.max(0, tx.platformFee ?? 0);
      const base = tx.items.reduce((sum, item) => sum + item.qty * item.price, 0);
      let allocated = 0;
      tx.items.forEach((item, index) => {
        const current = map.get(item.productId) ?? { name: item.name, qty: 0, revenue: 0, profit: 0 };
        let share = 0;
        if (fee > 0) {
          if (index === tx.items.length - 1) share = fee - allocated;
          else if (base > 0) share = Math.round((fee * item.qty * item.price) / base);
          else share = Math.round(fee / tx.items.length);
          allocated += share;
        }
        current.qty += item.qty;
        current.revenue += item.qty * item.price;
        current.profit += item.qty * (item.price - (item.cost ?? 0)) - share;
        map.set(item.productId, current);
      });
    });
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 10);
  }, [transactions, topPeriod, customFrom, customTo]);

  const monthly = useMemo(() => {
    const now = new Date();
    const collect = (offset: number) => {
      const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
      const list = transactions.filter((tx) => {
        const at = new Date(tx.createdAt).getTime();
        return at >= start.getTime() && at < end.getTime();
      });
      const revenue = list.reduce((sum, tx) => sum + tx.total, 0);
      const profit = list.reduce((sum, tx) => sum + transactionProfit(tx), 0);
      const elapsed =
        offset === 0
          ? now.getDate()
          : new Date(now.getFullYear(), now.getMonth() + offset + 1, 0).getDate();
      const byDay = new Map<string, number>();
      list.forEach((tx) => {
        const key = todayKey(tx.createdAt);
        byDay.set(key, (byDay.get(key) ?? 0) + tx.total);
      });
      const best = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
      return { revenue, profit, count: list.length, avgPerDay: revenue / Math.max(1, elapsed), best };
    };
    const current = collect(0);
    const previous = collect(-1);
    const growth = previous.revenue > 0 ? ((current.revenue - previous.revenue) / previous.revenue) * 100 : null;
    return { current, previous, growth };
  }, [transactions]);

  const recommendations = useMemo(
    () => buildRecommendations({ transactions, products, ratings }),
    [transactions, products, ratings],
  );

  const series = stats.days.map((day) => (metric === 'revenue' ? day.revenue : day.profit));
  // Aliran omzet untuk Sankey: metode bayar → omzet → HPP & laba kotor.
  const sankey = useMemo(() => {
    let cash = 0;
    let qris = 0;
    let transfer = 0;
    let cost = 0;
    transactions.forEach((tx) => {
      if (tx.method === 'cash') cash += tx.total;
      else if (tx.method === 'transfer') transfer += tx.total;
      else qris += tx.total;
      cost += tx.costTotal ?? 0;
    });
    // Pemasukan manual & pengeluaran dari halaman Keuangan ikut mengalir di Sankey.
    const otherIncome = financeEntries
      .filter((entry) => entry.type === 'income')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const expense = financeEntries
      .filter((entry) => entry.type === 'expense')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const total = cash + qris + transfer + otherIncome;
    const hpp = Math.max(0, Math.min(cost, total));
    const spend = Math.max(0, Math.min(expense, total - hpp));
    return {
      cash,
      qris,
      transfer,
      otherIncome,
      expense,
      total,
      hpp,
      spend,
      profit: Math.max(0, total - hpp - spend),
      expenseCapped: expense > spend,
    };
  }, [transactions, financeEntries]);

  const ticketSeries = stats.days.map((day) => {
    const list = transactions.filter((tx) => todayKey(tx.createdAt) === day.key);
    const revenue = list.reduce((sum, tx) => sum + tx.total, 0);
    return list.length ? revenue / list.length : 0;
  });
  const chartMax = Math.max(...series.map((value) => Math.abs(value)), 1);
  const chartPoints = series.map((value, index) => ({
    x: (index / Math.max(1, series.length - 1)) * 300,
    y: 88 - (Math.abs(value) / chartMax) * 72,
  }));
  const chartLine = chartPoints.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const chartArea = `0,96 ${chartLine} 300,96`;
  // Difference Spline Chart: omzet vs laba kotor 8 minggu kalender terakhir
  // (Senin–Minggu), sama dengan minggu di Grafik Transaksi Mingguan.
  const splineWeekly = useMemo(() => {
    const now = new Date();
    return weeklyStats(transactions, {
      from: keyOf(addDays(startOfWeek(now), -49)),
      to: keyOf(now),
      days: 56,
      label: '8 minggu terakhir',
    });
  }, [transactions]);
  // Mode custom: satu titik per hari pada rentang tanggal yang dipilih.
  const splineDaily = useMemo(() => {
    const range = periodRange('custom', splineFrom, splineTo);
    return dailySeries(transactions, range);
  }, [transactions, splineFrom, splineTo]);
  const splineRows = splineMode === 'week' ? splineWeekly : splineDaily;
  const splineRevenue = splineRows.map((row) => row.revenue);
  const splineProfit = splineRows.map((row) => row.profit);
  const splineRevenueTotal = splineRevenue.reduce((sum, value) => sum + value, 0);
  const splineProfitTotal = splineProfit.reduce((sum, value) => sum + value, 0);
  const splineGapTotal = splineRevenueTotal - splineProfitTotal;
  const splineMargin = splineRevenueTotal > 0 ? (splineProfitTotal / splineRevenueTotal) * 100 : null;
  const chartRising = series[series.length - 1] >= series[0];
  const methodTotal = stats.qrisRevenue + stats.cashRevenue + stats.transferRevenue || 1;

  return (
    <div className="page-stack">
      {/* ============ Difference Spline Chart (tepat di bawah header) ============ */}
      <section className="card diff-spline-card">
        <div className="card-head">
          <div>
            <div className="card-title">Difference Spline Chart</div>
            <div className="page-sub">
              Omzet dan laba kotor — area di antara kedua kurva diarsir tipis: hijau muda saat omzet
              di atas laba, oranye muda saat laba di atas omzet. Pilih mode 8 minggu atau custom per
              hari.
            </div>
          </div>
          <div className="spline-tools">
            <div className="spline-mode" role="tablist" aria-label="Mode Difference Spline Chart">
              <button
                type="button"
                role="tab"
                aria-selected={splineMode === 'week'}
                className={splineMode === 'week' ? 'active' : ''}
                onClick={() => setSplineMode('week')}
              >
                8 Minggu
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={splineMode === 'custom'}
                className={splineMode === 'custom' ? 'active' : ''}
                onClick={() => setSplineMode('custom')}
              >
                Custom
              </button>
            </div>
            <span className="badge badge-blue">
              {splineMode === 'week' ? `${splineWeekly.length} minggu` : `${splineDaily.length} hari`}
            </span>
          </div>
        </div>
        <div className="card-body">
          {splineMode === 'custom' && (
            <div className="spline-range">
              <label className="field">
                <span>Dari tanggal</span>
                <input
                  type="date"
                  value={splineFrom}
                  max={splineTo}
                  onChange={(event) => setSplineFrom(event.target.value || keyOf(new Date()))}
                />
              </label>
              <label className="field">
                <span>Sampai tanggal</span>
                <input
                  type="date"
                  value={splineTo}
                  min={splineFrom}
                  onChange={(event) => setSplineTo(event.target.value || keyOf(new Date()))}
                />
              </label>
              <span className="field-note">
                Grafik dihitung per hari pada rentang ini dan ikut bertambah saat transaksi baru
                tercatat.
              </span>
            </div>
          )}
          <div className="dash-grid">
            <div className="dash-tile">
              <span>Omzet</span>
              <strong>{rupiah(splineRevenueTotal)}</strong>
              <small>garis atas</small>
            </div>
            <div className="dash-tile">
              <span>Laba kotor</span>
              <strong className="text-green">{rupiah(splineProfitTotal)}</strong>
              <small>garis bawah</small>
            </div>
            <div className="dash-tile">
              <span>Selisih (arsiran)</span>
              <strong>{rupiah(splineGapTotal)}</strong>
              <small>biaya bahan &amp; HPP</small>
            </div>
            <div className="dash-tile">
              <span>Margin laba</span>
              <strong>{splineMargin === null ? '—' : `${splineMargin.toFixed(1)}%`}</strong>
              <small>laba kotor / omzet</small>
            </div>
          </div>
          <div className="chart-panel">
            <div className="chart-title">
              Omzet &amp; laba kotor{' '}
              <span>
                {splineMode === 'week' ? 'per minggu, selisih diarsir' : 'per hari, selisih diarsir'}
              </span>
            </div>
            <DifferenceSplineChart
              labels={splineRows.map((row) => row.label)}
              upper={{ name: 'Omzet', color: 'var(--brand)', values: splineRevenue }}
              lower={{ name: 'Laba kotor', color: 'var(--green)', values: splineProfit }}
              format={rupiah}
              animate={settings.animationsEnabled}
              ariaLabel={`Difference spline chart omzet dan laba kotor per ${
                splineMode === 'week' ? 'minggu' : 'hari'
              } dengan area arsiran selisih`}
            />
            <div className="forecast-legend">
              <span>
                <span className="dot" style={{ background: 'var(--brand)' }} /> Omzet
              </span>
              <span>
                <span className="dot" style={{ background: 'var(--green)' }} /> Laba kotor
              </span>
              <span>
                <span className="diff-legend-swatch up" /> Arsiran hijau = omzet di atas laba
              </span>
              <span>
                <span className="diff-legend-swatch down" /> Arsiran oranye = laba di atas omzet
              </span>
            </div>
            {transactions.length === 0 && (
              <div className="hint-box" style={{ marginTop: 10 }}>
                Belum ada transaksi — grafik akan terisi setelah transaksi pertama tercatat.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ============ Arus kas live ============ */}
      <section className="card cashflow-card">
        <div className="card-head">
          <div>
            <div className="card-title">
              Arus Kas <span className="cashflow-live-tag"><span className="live-dot" /> LIVE</span>
            </div>
            <div className="page-sub">
              Uang masuk, uang keluar, dan arus kas bersih hari ini — dihitung langsung dari pembayaran
              yang sudah diterima dan catatan Keuangan.
            </div>
          </div>
          <div className="head-actions">
            <button className="btn btn-ghost btn-sm" type="button" onClick={speakCashFlow}>
              <Icon name="mic" size={14} /> Bacakan
            </button>
            <button className="btn btn-primary btn-sm" type="button" onClick={openCashDetail}>
              <Icon name="eye" size={14} /> Detail Arus Kas
            </button>
          </div>
        </div>
        <div className="card-body">
          <div className="cashflow-grid">
            <div className="cashflow-item in">
              <span>Uang masuk hari ini</span>
              <strong>{rupiah(cashFlow.inflow)}</strong>
              <small>
                Tunai {rupiah(cashFlow.breakdown.cash)} • QRIS {rupiah(cashFlow.breakdown.qris)} •
                Transfer {rupiah(cashFlow.breakdown.transfer)}
              </small>
            </div>
            <div className="cashflow-item out">
              <span>Uang keluar hari ini</span>
              <strong>{rupiah(cashFlow.outflow)}</strong>
              <small>Pengeluaran operasional dan catatan Keuangan hari ini</small>
            </div>
            <div className={`cashflow-item net ${cashFlow.net < 0 ? 'is-minus' : cashFlow.net > 0 ? 'is-plus' : ''}`}>
              <span>Arus kas bersih</span>
              <strong className={cashFlow.net < 0 ? 'text-amber' : 'text-green'}>
                {cashFlow.net < 0 ? '-' : ''}{rupiah(Math.abs(cashFlow.net))}
              </strong>
              <small>
                {cashFlow.net > 0
                  ? 'Kas bertambah'
                  : cashFlow.net < 0
                    ? 'Kas berkurang'
                    : 'Kas tidak berubah'}{' '}
                • kemarin {cashFlow.yesterdayNet < 0 ? '-' : ''}{rupiah(Math.abs(cashFlow.yesterdayNet))}
              </small>
            </div>
            <div className="cashflow-item balance">
              <span>Saldo kas tercatat</span>
              <strong>{cashFlow.balance < 0 ? '-' : ''}{rupiah(Math.abs(cashFlow.balance))}</strong>
              <small>Semua uang masuk dikurangi uang keluar yang tercatat</small>
            </div>
          </div>
          <div className="cashflow-foot">
            <span>
              <Icon name="info" size={14} /> Cara baca: uang masuk − uang keluar. Piutang yang belum
              dilunasi belum dihitung sebagai uang masuk.
            </span>
            <span className="cashflow-updated">
              <span className="live-dot" /> Diperbarui langsung • <LiveClock withZone />
            </span>
          </div>
        </div>
      </section>

      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Pendapatan hari ini</div>
            <div className="stat-value">{rupiah(stats.todayRevenue)}</div>
            <div className="stat-foot">{stats.todayCount} transaksi hari ini</div>
            <div className="stat-spark">
              <Sparkline
                values={stats.days.map((day) => day.revenue)}
                ariaLabel="Sparkline pendapatan 7 hari terakhir"
                animate={settings.animationsEnabled}
              />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Laba kotor hari ini</div>
            <div className={`stat-value ${stats.todayProfit < 0 ? 'text-amber' : ''}`}>
              {rupiah(stats.todayProfit)}
            </div>
            <div className="stat-foot">{stats.todayProfit >= 0 ? 'Untung' : 'Rugi'} setelah harga modal</div>
            <div className="stat-spark">
              <Sparkline
                values={stats.days.map((day) => day.profit)}
                color="var(--green)"
                ariaLabel="Sparkline laba kotor 7 hari terakhir"
                animate={settings.animationsEnabled}
              />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Laba bersih hari ini</div>
            <div className={`stat-value ${financeToday.netProfit < 0 ? 'text-amber' : ''}`}>
              {rupiah(financeToday.netProfit)}
            </div>
            <div className="stat-foot">
              Beban {rupiah(financeToday.expense)} • laba kotor {rupiah(financeToday.grossProfit)}
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Rata-rata per transaksi</div>
            <div className="stat-value">{rupiah(stats.avgTicket)}</div>
            <div className="stat-foot">
              {stats.itemsSold} item terjual • tip {rupiah(stats.tipTotal)}
            </div>
            <div className="stat-spark">
              <Sparkline
                values={ticketSeries}
                color="var(--amber, #d97706)"
                ariaLabel="Sparkline rata-rata nilai transaksi 7 hari terakhir"
                animate={settings.animationsEnabled}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ============ Diagram alur pesanan dengan motion flow ============ */}
      <section className="card flow-card">
        <div className="card-head">
          <div>
            <div className="card-title">Alur Pesanan</div>
            <div className="page-sub">
              Dari pesanan masuk sampai struk — node muncul berurutan dan konektor mengalir halus
            </div>
          </div>
          <span className="badge badge-blue">motion flow</span>
        </div>
        <div className="card-body">
          <FlowDiagram
            animate={settings.animationsEnabled}
            ariaLabel="Diagram alur pesanan dari pesanan masuk sampai struk dan selesai"
            nodes={[
              { title: 'Pesanan masuk', hint: 'Kasir / online' },
              { title: 'Dikonfirmasi', hint: 'Cek stok & bayar' },
              { title: 'Diproses', hint: 'Dapur / racik' },
              { title: 'Diserahkan', hint: 'Antar / ambil' },
              { title: 'Struk & selesai', hint: 'Laporan' },
            ]}
          />
        </div>
      </section>

      {/* ============ Sankey Diagram aliran omzet ============ */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Sankey Diagram — Aliran Omzet</div>
            <div className="page-sub">
              Dari metode bayar dan pemasukan lain, mengalir ke dana masuk, lalu terbagi ke HPP,
              pengeluaran, dan laba kotor — dengan kilatan cahaya yang mengalir
            </div>
          </div>
          <span className="badge badge-blue">motion flow</span>
        </div>
        <div className="card-body">
          {sankey.total > 0 ? (
            <SankeyChart
              animate={settings.animationsEnabled}
              format={rupiah}
              ariaLabel="Sankey diagram aliran dana dari metode bayar dan pemasukan lain ke HPP, pengeluaran, dan laba kotor"
              sources={[
                { name: 'Tunai', value: sankey.cash, color: '#8b5cf6' },
                { name: 'QRIS', value: sankey.qris, color: '#6366f1' },
                { name: 'Transfer bank', value: sankey.transfer, color: '#7c3aed' },
                { name: 'Pemasukan lain', value: sankey.otherIncome, color: '#f59e0b' },
              ].filter((item) => item.value > 0)}
              middle={{ name: 'Dana masuk', value: sankey.total, color: '#3b82f6' }}
              targets={[
                { name: 'HPP', value: sankey.hpp, color: '#22d3ee' },
                { name: 'Pengeluaran', value: sankey.spend, color: '#f97316' },
                { name: 'Laba kotor', value: sankey.profit, color: '#2dd4bf' },
              ].filter((item) => item.value > 0)}
            />
          ) : (
            <div className="empty small">
              Belum ada transaksi atau catatan keuangan — Sankey akan terisi otomatis setelah penjualan
              pertama tercatat.
            </div>
          )}
          {sankey.expenseCapped && (
            <div className="hint-box" style={{ marginTop: 10 }}>
              Pengeluaran lebih besar dari dana masuk — pita pengeluaran dipotong agar diagram tetap
              seimbang. Total pengeluaran tercatat {rupiah(sankey.expense)}.
            </div>
          )}
        </div>
      </section>

      <AnalyticsPanel />

      <section className="card report-share-card">
        <div className="card-head">
          <div>
            <div className="card-title">Berbagi Laporan</div>
            <div className="page-sub">Unduh PDF atau buka live mirror khusus laporan untuk layar lain.</div>
          </div>
          <div className="head-actions">
            <button className="btn btn-primary btn-sm motion-action motion-download" onClick={downloadPdf}>
              <Icon name="download" size={14} /> Unduh PDF
            </button>
            <button className="btn btn-ghost btn-sm motion-action motion-share" onClick={() => void openReportMirror()}>
              <Icon name="share" size={14} /> Live mirror laporan
            </button>
          </div>
        </div>
        <div className="card-body">
          <div className="report-share-grid">
            <div className="report-share-item">
              <strong>{reportShare.count}</strong>
              <span>transaksi</span>
            </div>
            <div className="report-share-item">
              <strong>{reportShare.items}</strong>
              <span>item terjual</span>
            </div>
            <div className="report-share-item">
              <strong>{rupiah(reportShare.revenue)}</strong>
              <span>omzet</span>
            </div>
            <div className="report-share-item">
              <strong>{rupiah(reportShare.avgTicket)}</strong>
              <span>rata-rata / transaksi</span>
            </div>
            <div className="report-share-item">
              <strong>{rupiah(reportShare.netProfit)}</strong>
              <span>laba bersih</span>
            </div>
          </div>
          <div className="report-share-foot">
            <span className="mono">{reportMirrorUrl()}</span>
            <button className="btn btn-sm btn-ghost" onClick={() => void copyMirrorLink()}>
              <Icon name="copy" size={14} /> Salin tautan
            </button>
          </div>
          {shareNote && <div className="hint-box">{shareNote}</div>}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Laba: Kotor, Bersih &amp; Laba/Rugi</div>
            <div className="page-sub">Tiga angka laba dari semua transaksi dan catatan keuangan</div>
          </div>
          <span className={`badge ${finance.netProfit >= 0 ? 'badge-green' : 'badge-red'}`}>
            {finance.netProfit >= 0 ? 'Untung' : 'Rugi'}
          </span>
        </div>
        <div className="card-body">
          <ProfitSplit summary={finance} today={financeToday} />
          <div className="finance-summary profit-lines">
            <div>
              <span>Penjualan (termasuk pajak &amp; tip)</span>
              <strong>{rupiah(finance.sales)}</strong>
            </div>
            <div>
              <span>Penjualan bersih (setelah diskon, sebelum pajak)</span>
              <strong>{rupiah(finance.netSales)}</strong>
            </div>
            <div>
              <span>Harga pokok terjual (HPP)</span>
              <strong className="text-amber">-{rupiah(finance.cogs)}</strong>
            </div>
            <div className="profit-line-head">
              <span>Laba kotor</span>
              <strong className={finance.grossProfit < 0 ? 'text-amber' : 'text-green'}>
                {rupiah(finance.grossProfit)}
              </strong>
            </div>
            <div>
              <span>Tip kasir</span>
              <strong className="text-green">+{rupiah(finance.tips)}</strong>
            </div>
            <div>
              <span>Pemasukan lain</span>
              <strong className="text-green">+{rupiah(finance.manualIncome)}</strong>
            </div>
            <div>
              <span>Beban operasional</span>
              <strong className="text-amber">-{rupiah(finance.expense)}</strong>
            </div>
            <div className="finance-total">
              <span>Laba bersih</span>
              <strong className={finance.netProfit < 0 ? 'text-amber' : 'text-green'}>
                {rupiah(finance.netProfit)}
              </strong>
            </div>
            <div className="finance-total">
              <span>Status laba / rugi</span>
              <strong className={finance.netProfit < 0 ? 'text-amber' : 'text-green'}>
                {finance.netProfit >= 0 ? 'Untung' : 'Rugi'} • margin{' '}
                {finance.netSales > 0 ? ((finance.netProfit / finance.netSales) * 100).toFixed(1) : '0'}%
              </strong>
            </div>
          </div>
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Performa 7 Hari Terakhir</div>
              <div className="page-sub">
                Total {rupiah(stats.days.reduce((sum, day) => sum + (metric === 'revenue' ? day.revenue : day.profit), 0))}
              </div>
            </div>
            <div className="metric-toggle">
              <button className={metric === 'revenue' ? 'active' : ''} onClick={() => setMetric('revenue')}>
                Pendapatan
              </button>
              <button className={metric === 'profit' ? 'active' : ''} onClick={() => setMetric('profit')}>
                Laba kotor
              </button>
            </div>
          </div>
          <div className="card-body">
            <ChartZoomFrame
              spec={
                {
                  kind: 'line',
                  title: `Grafik ${metric === 'revenue' ? 'pendapatan' : 'laba kotor'} 7 hari terakhir`,
                  labels: stats.days.map((day) => day.label),
                  series: [
                    {
                      name: metric === 'revenue' ? 'Pendapatan' : 'Laba kotor',
                      color: 'var(--brand)',
                      values: series,
                      area: true,
                    },
                  ],
                  format: rupiah,
                } satisfies Chart3DSpec
              }
            >
            <div className={`trend-chart ${chartRising ? 'up' : 'down'}`}>
              <svg
                className={`trend-svg${settings.animationsEnabled ? ' animated' : ''}`}
                viewBox="0 0 300 96"
                preserveAspectRatio="none"
                role="img"
                aria-label={`Grafik ${metric === 'revenue' ? 'pendapatan' : 'laba kotor'} 7 hari terakhir`}
              >
                <defs>
                  <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <polygon points={chartArea} fill="url(#trendFill)" className="trend-area" />
                <polyline
                  points={chartLine}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  pathLength={1}
                  className="trend-line"
                  style={{ strokeDasharray: 1, strokeDashoffset: settings.animationsEnabled ? 1 : 0 }}
                />
              </svg>
              <div className="trend-labels">
                {stats.days.map((day, index) => (
                  <span key={day.key} className={index === stats.days.length - 1 ? 'last' : ''}>
                    {day.label}
                  </span>
                ))}
              </div>
              <div className="trend-legend">
                <span>
                  <span className={`dot ${chartRising ? 'green' : 'red'}`} />{' '}
                  {chartRising ? 'Naik' : 'Turun'} dibanding 7 hari lalu
                </span>
                <strong>
                  {rupiah(series[series.length - 1])} <small>hari ini</small>
                </strong>
              </div>
            </div>
            </ChartZoomFrame>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Monitor Realtime</div>
              <div className="page-sub">Pembaruan langsung dari transaksi kasir</div>
            </div>
            <span className="live-pill">
              <span className="live-dot" /> <LiveClock /> WIB
            </span>
          </div>
          <div className="card-body">
            <div className="live-revenue">
              <span>Omzet hari ini</span>
              <strong>{rupiah(stats.todayRevenue)}</strong>
              <small>
                {stats.todayCount} transaksi
                {stats.latest ? ` • terakhir ${relativeTime(stats.latest.createdAt, now)}` : ''}
              </small>
            </div>
            <div className="live-feed">
              {stats.todayList.map((tx) => (
                <div className="live-item" key={tx.id}>
                  <span className={`live-badge ${tx.method}`}>{paymentLabel(tx.method).toUpperCase()}</span>
                  <div className="live-item-main">
                    <span className="mono">{tx.orderNo}</span>
                    <small>
                      {tx.items.reduce((sum, item) => sum + item.qty, 0)} item • {relativeTime(tx.createdAt, now)}
                    </small>
                  </div>
                  <strong className="mono">{rupiah(tx.total)}</strong>
                </div>
              ))}
              {stats.todayList.length === 0 && (
                <div className="empty small">Belum ada transaksi hari ini. Mulai dari menu Kasir.</div>
              )}
            </div>
            <div className="divider" />
            <div className="split-bar">
              <div className="split-qris" style={{ width: `${(stats.qrisRevenue / methodTotal) * 100}%` }} />
              <div className="split-transfer" style={{ width: `${(stats.transferRevenue / methodTotal) * 100}%` }} />
              <div className="split-cash" style={{ width: `${(stats.cashRevenue / methodTotal) * 100}%` }} />
            </div>
            <div className="legend">
              <div>
                <span className="dot blue" />
                <span>QRIS</span>
                <strong>{rupiah(stats.qrisRevenue)}</strong>
                <small>{stats.qrisCount} trx</small>
              </div>
              <div>
                <span className="dot green" />
                <span>Tunai</span>
                <strong>{rupiah(stats.cashRevenue)}</strong>
                <small>{stats.cashCount} trx</small>
              </div>
              {stats.transferCount > 0 && (
                <div>
                  <span className="dot purple" />
                  <span>Transfer</span>
                  <strong>{rupiah(stats.transferRevenue)}</strong>
                  <small>{stats.transferCount} trx</small>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Radar 3D Performa 7 Hari</div>
            <div className="page-sub">
              Pola {metric === 'revenue' ? 'pendapatan' : 'laba kotor'} harian dalam radar. Bentuk bergerak halus
              dan ikut berubah saat transaksi baru masuk.
            </div>
          </div>
          <div className="head-actions">
            <span className="live-pill">
              <span className="live-dot" /> Live
            </span>
            <div className="metric-toggle">
              <button
                className={metric === 'revenue' ? 'active' : ''}
                onClick={() => setMetric('revenue')}
              >
                Pendapatan
              </button>
              <button
                className={metric === 'profit' ? 'active' : ''}
                onClick={() => setMetric('profit')}
              >
                Laba kotor
              </button>
            </div>
          </div>
        </div>
        <div className="card-body">
          <RadarChart
            axes={stats.days.map((day, index) => ({
              label: `${day.label} ${day.key.slice(8)}`,
              value: metric === 'revenue' ? day.revenue : day.profit,
              color: RADAR_DAY_COLORS[index % RADAR_DAY_COLORS.length],
            }))}
            title={`Radar 3D ${metric === 'revenue' ? 'pendapatan' : 'laba kotor'} 7 hari terakhir`}
            format={rupiah}
            animate={settings.animationsEnabled}
          />
          <div className="hint-box" style={{ marginTop: 12 }}>
            Klik chart untuk membuka versi 3D: radar bisa diputar, titik bisa di-zoom, dan sapuan radar
            bergerak live. Data mengikuti transaksi terbaru.
          </div>
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Evaluasi Bulanan</div>
              <div className="page-sub">
                {new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })} vs bulan lalu
              </div>
            </div>
            {monthly.growth !== null && (
              <span className={`badge ${monthly.growth >= 0 ? 'badge-green' : 'badge-red'}`}>
                {monthly.growth >= 0 ? '▲' : '▼'} {Math.abs(monthly.growth).toFixed(1)}%
              </span>
            )}
          </div>
          <div className="card-body">
            <div className="month-grid">
              <div className="month-cell">
                <span>Pendapatan</span>
                <strong>{rupiah(monthly.current.revenue)}</strong>
                <small>bulan lalu {rupiah(monthly.previous.revenue)}</small>
              </div>
              <div className="month-cell">
                <span>Laba kotor</span>
                <strong className={monthly.current.profit < 0 ? 'text-amber' : 'text-green'}>
                  {rupiah(monthly.current.profit)}
                </strong>
                <small>bulan lalu {rupiah(monthly.previous.profit)}</small>
              </div>
              <div className="month-cell">
                <span>Transaksi</span>
                <strong>{monthly.current.count}</strong>
                <small>bulan lalu {monthly.previous.count} trx</small>
              </div>
              <div className="month-cell">
                <span>Rata-rata / hari</span>
                <strong>{rupiah(monthly.current.avgPerDay)}</strong>
                <small>
                  {monthly.current.best
                    ? `terbaik ${dateKeyToLabel(monthly.current.best[0])}`
                    : 'belum ada penjualan'}
                </small>
              </div>
            </div>
          </div>
        </section>

        <section className="card recommend-card">
          <div className="card-head">
            <div>
              <div className="card-title">Rekomendasi Penjualan</div>
              <div className="page-sub">Dianalisis dari data toko di perangkat ini</div>
            </div>
            <span className="badge badge-blue">Lokal • tanpa API key</span>
          </div>
          <div className="card-body">
            {recommendations.length === 0 ? (
              <div className="empty small">
                Belum cukup data untuk memberi saran. Catat beberapa transaksi dulu, lalu buka lagi halaman ini.
              </div>
            ) : (
              <div className="recommend-list">
                {recommendations.map((item) => (
                  <div className={`recommend-row ${item.tone}`} key={item.id}>
                    <span className={`dot ${item.tone === 'warn' ? 'amber' : item.tone === 'up' ? 'green' : 'blue'}`} />
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Prediksi Jam Ramai</div>
            <div className="page-sub">
              Prediksi per jam dari transaksi 30 hari terakhir; angka hari ini diperbarui langsung tiap 5 detik.
            </div>
          </div>
          <span className="live-pill">
            <span className="live-dot" /> Live •{' '}
            {new Date(busyNow).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        </div>
        <div className="card-body">
          <p className="field-note" style={{ marginTop: 0 }}>
            Cara pakai: lihat jam dengan batang paling panjang, lalu siapkan staf dan bahan sebelum jam itu. Grafik
            dan prediksi memakai rata-rata per hari dari hari yang sama di 4 minggu sebelumnya, tanpa hari ini yang
            masih berjalan.
          </p>
          <div className="idea-stat-row">
            <div>
              <span>Jam ramai {busy.weekdayName}</span>
              <strong>{busy.weekdayPeak ? hourText(busy.weekdayPeak.hour) : '—'}</strong>
            </div>
            <div>
              <span>Jam ramai umum</span>
              <strong>{busy.peak ? hourText(busy.peak.hour) : '—'}</strong>
            </div>
            <div>
              <span>Staf disarankan</span>
              <strong>{busy.staffNeeded} orang</strong>
            </div>
            <div>
              <span>Transaksi hari ini</span>
              <strong>{busy.todayCount} transaksi</strong>
            </div>
            <div>
              <span>Masuk 60 menit terakhir</span>
              <strong>{busy.liveCount} transaksi</strong>
            </div>
          </div>
          <div
            className="idea-bars"
            aria-label={busy.basis === 'weekday' ? `Rata-rata transaksi per jam hari ${busy.weekdayName}` : 'Rata-rata transaksi per jam'}
          >
            {(() => {
              const max = Math.max(1, ...busy.hours.map((item) => item.count));
              const peakHour = (busy.weekdayPeak ?? busy.peak)?.hour;
              return busy.hours
                .filter((entry) => entry.hour >= 6 && entry.hour <= 23)
                .map((entry) => {
                  const isPeak = peakHour === entry.hour;
                  const isNow = busy.currentHour === entry.hour;
                  const today = busy.todayHours[entry.hour] ?? 0;
                  return (
                    <div className={`idea-bar-col ${isNow ? 'now' : ''}`} key={entry.hour}>
                      <div
                        className="idea-bar-track"
                        title={`${averageText(entry.count)} transaksi/hari (rata-rata) • ${rupiah(entry.revenue)}/hari • hari ini ${today} transaksi`}
                      >
                        <div
                          className={`idea-bar-fill ${isPeak ? 'peak' : ''}`}
                          style={{ height: `${entry.count ? Math.max(6, (entry.count / max) * 100) : 2}%` }}
                        />
                      </div>
                      <span className="idea-bar-label">
                        {String(entry.hour).padStart(2, '0')}
                        {isNow ? '•' : ''}
                      </span>
                    </div>
                  );
                });
            })()}
          </div>
          {busy.total === 0 && (
            <div className="hint-box">Belum ada transaksi. Grafik akan terisi setelah transaksi tercatat.</div>
          )}
          <p className="field-note">
            {busy.weekdayPeak
              ? `Prediksi hari ${busy.weekdayName}: puncak di jam ${hourText(busy.weekdayPeak.hour)} dengan rata-rata ${averageText(busy.weekdayPeak.count)} transaksi per jam, dihitung dari ${busy.weekdayDays} hari ${busy.weekdayName} sebelumnya (4 minggu terakhir, tanpa hari ini).`
              : 'Data hari yang sama belum ada. Grafik memakai jam ramai umum dari 30 hari terakhir.'}
          </p>
          <p className="field-note">
            {`Sekarang ${new Date(busyNow).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}: ${busy.todayCount} transaksi hari ini (${rupiah(busy.todayRevenue)}), jam ini ${busy.todayHours[busy.currentHour] ?? 0} transaksi, ${busy.liveCount} masuk dalam 60 menit terakhir.`}
            {busy.basis === 'weekday'
              ? ` Batang bertanda kuning = prediksi puncak hari ${busy.weekdayName}; tanda • = jam sekarang.`
              : ' Tanda • = jam sekarang.'}
          </p>
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Produk Terlaris</div>
              <div className="page-sub">10 teratas • {topPeriod === 'custom' ? `${dateKeyToLabel(customFrom)} – ${dateKeyToLabel(customTo)}` : topPeriod === 'today' ? 'hari ini' : topPeriod === 'yesterday' ? 'kemarin' : `${topPeriod} hari terakhir`}</div>
            </div>
          </div>
          <div className="card-body">
            <div className="top-toolbar">
              {([
                ['today', 'Hari ini'],
                ['yesterday', 'Kemarin'],
                ['7', '7 hari'],
                ['30', '30 hari'],
                ['custom', 'Kustom'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  className={`chip ${topPeriod === value ? 'active' : ''}`}
                  onClick={() => setTopPeriod(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            {topPeriod === 'custom' && (
              <div className="top-range">
                <label className="field compact-field">
                  <span>Dari</span>
                  <input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} />
                </label>
                <label className="field compact-field">
                  <span>Sampai</span>
                  <input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} />
                </label>
              </div>
            )}
            <div className="rank-list">
              {topProducts.map((product, index) => (
                <div className="rank-row" key={product.name}>
                  <span className={`rank-no${isMedalRank(index + 1) ? ' medal' : ''}`}>
                    {rankLabel(index + 1)}
                  </span>
                  <span className="rank-name">{product.name}</span>
                  <span className="rank-qty">{product.qty} terjual</span>
                  <strong className="mono">{rupiah(product.revenue)}</strong>
                  <span className={`mono rank-profit ${product.profit < 0 ? 'text-amber' : 'text-green'}`}>
                    {rupiah(product.profit)}
                  </span>
                </div>
              ))}
              {topProducts.length === 0 && <div className="empty small">Belum ada penjualan pada periode ini.</div>}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div className="card-title">Transaksi Terbaru</div>
            <span className="live-pill">
              <span className="live-dot" /> Live
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>No. Pesanan</th>
                  <th>Waktu</th>
                  <th>Metode</th>
                  <th className="num">Total</th>
                  <th className="num">Laba kotor</th>
                </tr>
              </thead>
              <tbody>
                {transactions.slice(0, 6).map((tx) => (
                  <tr key={tx.id}>
                    <td className="mono">{tx.orderNo}</td>
                    <td className="muted">
                      <div>{formatDateTime(tx.createdAt)}</div>
                      <div className="time-ago">{relativeTime(tx.createdAt, now)}</div>
                    </td>
                    <td>
                      <span className={`badge ${paymentBadge(tx.method)}`}>{paymentLabel(tx.method)}</span>
                    </td>
                    <td className="num mono">{rupiah(tx.total)}</td>
                    <td className={`num mono ${transactionProfit(tx) < 0 ? 'text-amber' : 'text-green'}`}>
                      {rupiah(transactionProfit(tx))}
                    </td>
                  </tr>
                ))}
                {transactions.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <div className="empty small">Belum ada transaksi.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card feedback-card">
        <div className="card-head">
          <div>
            <div className="card-title">Saran &amp; Masukan Pelanggan</div>
            <div className="page-sub">Masukan opsional yang dikirim pelanggan setelah pembayaran</div>
          </div>
          <span className="badge badge-blue">{feedbacks.length} masukan</span>
        </div>
        <div className="card-body">
          {feedbacks.length === 0 ? (
            <div className="empty small">
              Belum ada saran &amp; masukan. Pelanggan dapat mengisinya (opsional) di layar pembayaran atau layar
              pelanggan sebelum memberi rating.
            </div>
          ) : (
            <div className="feedback-list">
              {feedbacks.slice(0, 8).map((feedback) => {
                const stars = ratings.find((rating) => rating.orderNo === feedback.orderNo)?.stars ?? 0;
                return (
                  <div className="feedback-row" key={feedback.id}>
                    <div className="feedback-head">
                      <span className="mono">{feedback.orderNo}</span>
                      {stars > 0 && <RatingStars value={stars} readOnly size={14} />}
                      <span className="time-ago">{formatDateTime(feedback.createdAt)}</span>
                    </div>
                    <p>{feedback.text}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="card rating-card">
        <div className="card-head">
          <div>
            <div className="card-title">Rating Pelayanan</div>
            <div className="page-sub">Penilaian pelanggan setelah pembayaran</div>
          </div>
          <span className="badge badge-blue">{ratings.length} penilaian</span>
        </div>
        <div className="card-body">
          {ratings.length === 0 ? (
            <div className="empty small">
              Belum ada rating. Buka “Mirror” di halaman Kasir, lalu pelanggan bisa memberi bintang setelah
              pembayaran diterima.
            </div>
          ) : (
            <div className="rating-grid">
              <div className="rating-score">
                <strong>{ratingAvg.toFixed(1)}</strong>
                <RatingStars value={Math.round(ratingAvg)} readOnly size={17} />
                <span>dari 5 • {ratings.length} penilaian</span>
              </div>
              <div className="rating-bars">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = ratings.filter((rating) => rating.stars === star).length;
                  const percent = ratings.length ? (count / ratings.length) * 100 : 0;
                  return (
                    <div className="rating-bar-row" key={star}>
                      <span>{star}★</span>
                      <div className="rating-bar">
                        <div style={{ width: `${percent}%` }} />
                      </div>
                      <span>{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="card manage-card">
        <div className="card-head">
          <div>
            <div className="card-title">Kelola Data Laporan</div>
            <div className="page-sub">
              Geser (swipe) transaksi ke kiri untuk memindahkannya ke draft. Di daftar draft, geser ke kiri
              lagi untuk menghapus permanen — tanpa perlu menekan tombol.
            </div>
          </div>
          <div className="head-actions">
            <button
              type="button"
              className={`btn btn-sm btn-ghost ${draftOpen ? 'active' : ''}`}
              onClick={() => setDraftOpen((open) => !open)}
              aria-expanded={draftOpen}
            >
              <Icon name="trash" size={14} /> Draft ({drafts.length})
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={moveAllToDraft}
              disabled={!transactions.length}
            >
              <Icon name="trash" size={14} /> Pindahkan semua ke draft
            </button>
          </div>
        </div>
        <div className="manage-table">
          <div className="manage-row manage-head" aria-hidden="true">
            <span>No. Pesanan</span>
            <span>Waktu</span>
            <span>Metode</span>
            <span className="num">Total</span>
            <span className="num">Laba kotor</span>
          </div>
          {transactions.map((tx) => (
            <SwipeToDelete
              key={tx.id}
              className="manage-swipe"
              deleteLabel={`Pindahkan transaksi ${tx.orderNo} ke draft`}
              deleteText="Ke draft"
              commitOnSwipe
              onDelete={() => moveToDraft([tx.id])}
            >
              <div className="manage-row manage-item">
                <span className="mono">{tx.orderNo}</span>
                <span className="muted">{formatDateTime(tx.createdAt)}</span>
                <span>
                  <span className={`badge ${paymentBadge(tx.method)}`}>{paymentLabel(tx.method)}</span>
                </span>
                <span className="num mono">{rupiah(tx.total)}</span>
                <span className={`num mono ${transactionProfit(tx) < 0 ? 'text-amber' : 'text-green'}`}>
                  {rupiah(transactionProfit(tx))}
                </span>
              </div>
            </SwipeToDelete>
          ))}
          {transactions.length === 0 && (
            <div className="empty small">Belum ada data transaksi untuk dikelola.</div>
          )}
        </div>

        {draftOpen && (
          <div className="manage-draft">
            <div className="manage-draft-head">
              <div className="manage-draft-head-row">
                <strong>Draft hapus ({drafts.length})</strong>
                {drafts.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={restoreAllDrafts}
                  >
                    <Icon name="refresh" size={13} /> Pulihkan semua
                  </button>
                )}
              </div>
              <span>
                Data di draft belum terhapus permanen. Tekan Pulihkan untuk mengembalikan ke laporan,
                atau geser baris ke kiri untuk menghapusnya secara permanen lalu ketik DELETE.
              </span>
            </div>
            {drafts.length === 0 ? (
              <div className="empty small">
                Draft kosong. Transaksi yang digeser ke kiri akan masuk ke sini.
              </div>
            ) : (
              <div className="manage-draft-list">
                {drafts.map((tx) => (
                  <SwipeToDelete
                    key={tx.id}
                    className="manage-swipe draft-swipe"
                    deleteLabel={`Hapus permanen transaksi ${tx.orderNo}`}
                    deleteText="Permanen"
                    commitOnSwipe
                    onDelete={() => askPermanentDelete(tx)}
                  >
                    <div className="manage-row manage-item draft-item">
                      <span className="mono">{tx.orderNo}</span>
                      <span className="muted">{formatDateTime(tx.createdAt)}</span>
                      <span>
                        <span className={`badge ${paymentBadge(tx.method)}`}>{paymentLabel(tx.method)}</span>
                      </span>
                      <span className="num mono">{rupiah(tx.total)}</span>
                      <span className={`num mono ${transactionProfit(tx) < 0 ? 'text-amber' : 'text-green'}`}>
                        {rupiah(transactionProfit(tx))}
                      </span>
                      <button
                        type="button"
                        className="draft-restore-btn"
                        onClick={() => restoreDraft(tx)}
                        title={`Pulihkan transaksi ${tx.orderNo} ke laporan`}
                        aria-label={`Pulihkan transaksi ${tx.orderNo}`}
                      >
                        <Icon name="refresh" size={13} /> Pulihkan
                      </button>
                    </div>
                  </SwipeToDelete>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {draftToDelete && (
        <div className="overlay" onClick={() => setDraftToDelete(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="draft-delete-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <div className="modal-title" id="draft-delete-title">
                  Hapus permanen transaksi?
                </div>
                <div className="modal-sub">
                  {draftToDelete.orderNo} • {rupiah(draftToDelete.total)}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDraftToDelete(null)}
                aria-label="Tutup konfirmasi hapus permanen"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body">
              <p className="draft-confirm-text">
                Transaksi ini akan dihapus permanen dari laporan dan draft. Data tidak bisa dikembalikan
                dan stok tidak ikut dikembalikan.
              </p>
              <label className="draft-confirm-field">
                <span>
                  Konfirmasi: ketik <strong>DELETE</strong> untuk menghapus data ini secara permanen.
                </span>
                <input
                  type="text"
                  value={draftConfirm}
                  onChange={(event) => setDraftConfirm(event.target.value)}
                  placeholder="DELETE"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  autoFocus
                />
              </label>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setDraftToDelete(null)}>
                Batal
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={deleteDraftPermanently}
                disabled={!draftConfirmOk}
              >
                <Icon name="trash" size={15} /> Hapus permanen
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="card">
        <div className="card-head">
          <div className="card-title">Perlu Restok</div>
          <div className="page-sub">Stok ≤ 10 unit</div>
        </div>
        <div className="card-body">
          {stats.lowStock.length === 0 ? (
            <div className="empty small">Semua stok aman.</div>
          ) : (
            <div className="rank-list">
              {stats.lowStock.map((product) => (
                <div className="rank-row" key={product.id}>
                  <span className="cell-emoji">{product.emoji}</span>
                  <span className="rank-name">{product.name}</span>
                  <span className="rank-qty mono">{product.barcode || product.sku}</span>
                  {(() => {
                    const stock = availableStock(product, products);
                    return (
                      <span className={`badge ${stock === 0 ? 'badge-red' : 'badge-amber'}`}>
                        {stock} unit
                      </span>
                    );
                  })()}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {settings.supplierEnabled && (
        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Kebutuhan Restok per Supplier</div>
              <div className="page-sub">
                Ringkasan belanja stok menipis (≤ {RESTOCK_THRESHOLD} unit) per supplier, target stok{' '}
                {RESTOCK_TARGET} unit
                per produk.
              </div>
            </div>
            <span className={`badge ${supplierRestock.length ? 'badge-amber' : 'badge-green'}`}>
              {supplierRestock.length
                ? [
                    `${supplierRestock.filter((group) => group.supplierId).length} supplier`,
                    supplierRestock.some((group) => !group.supplierId) ? 'tanpa supplier' : '',
                  ]
                    .filter(Boolean)
                    .join(' + ')
                : 'Stok aman'}{' '}
              • {rupiah(supplierRestockCost)}
            </span>
          </div>
          <div className="card-body">
            {supplierRestock.length === 0 ? (
              <div className="empty small">
                <div className="empty-icon">
                  <Icon name="box" size={22} />
                </div>
                <strong>Belum ada kebutuhan restok</strong>
                <p>Semua produk bersupplier masih di atas ambang stok menipis.</p>
              </div>
            ) : (
              <>
                <div className="report-share-grid supplier-restock-summary">
                  <div className="report-share-item">
                    <strong>{supplierRestockProducts}</strong>
                    <span>produk perlu restok</span>
                  </div>
                  <div className="report-share-item">
                    <strong>{supplierRestockQty}</strong>
                    <span>total unit dibeli</span>
                  </div>
                  <div className="report-share-item">
                    <strong>{rupiah(supplierRestockCost)}</strong>
                    <span>estimasi belanja</span>
                  </div>
                </div>
                <div className="supplier-restock-list">
                  {supplierRestock.map((group) => (
                    <div className="supplier-restock-card" key={group.key}>
                      <div className="supplier-restock-head">
                        <div>
                          <strong>{group.supplierName}</strong>
                          <span>{group.phone || 'Kontak supplier belum diisi'}</span>
                        </div>
                        <span className="badge badge-blue">{group.items.length} produk</span>
                      </div>
                      <div className="supplier-restock-lines">
                        {group.items.map((item) => (
                          <div className="supplier-restock-line" key={item.productId}>
                            <div>
                              <strong>{item.name}</strong>
                              <span className="mono">
                                stok {item.stock} → {item.target} {item.unit}
                              </span>
                            </div>
                            <div className="supplier-restock-qty">
                              <strong>
                                +{item.qty} {item.unit}
                              </strong>
                              <span className="mono">{rupiah(item.estimatedCost)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="supplier-restock-foot">
                        <span>
                          Total {group.totalQty} unit • {group.items.length} produk
                        </span>
                        <strong>{rupiah(group.estimatedCost)}</strong>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hint-box">
                  Estimasi belanja dihitung dari kekurangan stok hingga target {RESTOCK_TARGET} unit dikali harga
                  modal produk. Produk tanpa supplier dikelompokkan terpisah.
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {cashDetailOpen && (
        <div className="overlay" onClick={() => setCashDetailOpen(false)}>
          <div
            className="modal modal-lg cashflow-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cashflow-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <div className="modal-title" id="cashflow-detail-title">Detail Arus Kas — Hari Ini</div>
                <div className="modal-sub">
                  Real-time dari pembayaran yang sudah diterima dan catatan Keuangan • diperbarui{' '}
                  <LiveClock withZone />
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setCashDetailOpen(false)}
                aria-label="Tutup detail arus kas"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body cashflow-detail">
              <div className="hint-box">
                <strong>Cara mudah membacanya:</strong> uang masuk adalah uang yang sudah benar-benar
                diterima hari ini. Uang keluar adalah pengeluaran hari ini. Arus kas bersih = uang masuk −
                uang keluar. Piutang baru dihitung saat dilunasi.
              </div>

              <div className="cf-section">
                <div className="cf-section-title">Rincian uang masuk</div>
                <div className="cf-row">
                  <span>Penjualan tunai</span>
                  <strong>{rupiah(cashFlow.breakdown.cash)}</strong>
                </div>
                <div className="cf-row">
                  <span>Penjualan QRIS</span>
                  <strong>{rupiah(cashFlow.breakdown.qris)}</strong>
                </div>
                <div className="cf-row">
                  <span>Penjualan transfer bank</span>
                  <strong>{rupiah(cashFlow.breakdown.transfer)}</strong>
                </div>
                <div className="cf-row">
                  <span>Pelunasan piutang</span>
                  <strong>{rupiah(cashFlow.breakdown.receivable)}</strong>
                </div>
                <div className="cf-row">
                  <span>Pemasukan lain (Keuangan)</span>
                  <strong>{rupiah(cashFlow.breakdown.income)}</strong>
                </div>
                <div className="cf-row cf-total">
                  <span>Total uang masuk</span>
                  <strong className="text-green">{rupiah(cashFlow.inflow)}</strong>
                </div>
              </div>

              <div className="cf-section">
                <div className="cf-section-title">Uang keluar</div>
                <div className="cf-row">
                  <span>Pengeluaran hari ini (Keuangan)</span>
                  <strong className="text-amber">-{rupiah(cashFlow.outflow)}</strong>
                </div>
                <div className="cf-row cf-total">
                  <span>Arus kas bersih hari ini</span>
                  <strong className={cashFlow.net < 0 ? 'text-amber' : 'text-green'}>
                    {cashFlow.net < 0 ? '-' : ''}{rupiah(Math.abs(cashFlow.net))}
                  </strong>
                </div>
                <div className="cf-row cf-total">
                  <span>Saldo kas tercatat (semua waktu)</span>
                  <strong className={cashFlow.balance < 0 ? 'text-amber' : ''}>
                    {cashFlow.balance < 0 ? '-' : ''}{rupiah(Math.abs(cashFlow.balance))}
                  </strong>
                </div>
              </div>

              <div className="cf-section">
                <div className="cf-section-title">Mutasi uang hari ini ({cashFlow.movements.length})</div>
                {cashFlow.movements.length ? (
                  <div className="cf-movements">
                    {cashFlow.movements.map((movement) => (
                      <div className="cf-move" key={movement.id}>
                        <span className="cf-move-time">{clockLabel(movement.at)}</span>
                        <div className="cf-move-main">
                          <strong>{movement.label}</strong>
                          <span className="badge badge-gray">{CASH_CATEGORY_LABEL[movement.category]}</span>
                        </div>
                        <strong className={movement.amount >= 0 ? 'cf-in' : 'cf-out'}>
                          {movement.amount >= 0 ? '+' : '-'}{rupiah(Math.abs(movement.amount))}
                        </strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty small">Belum ada uang masuk atau keluar hari ini.</div>
                )}
              </div>

              <div className="cashflow-actions">
                <button className="btn btn-ghost" type="button" onClick={speakCashFlow}>
                  <Icon name="mic" size={15} /> Bacakan ulang
                </button>
                <button className="btn btn-primary" type="button" onClick={() => setCashDetailOpen(false)}>
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
