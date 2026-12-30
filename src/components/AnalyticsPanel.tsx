/**
 * Panel analitik halaman Laporan: grafik transaksi mingguan, analisis &
 * perbandingan mingguan (pie setengah lingkaran dengan jarum), dashboard
 * real-time, kategori transaksi, dan prediksi laba lokal.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { transactionProfit } from '../state/store';
import { dateKeyToLabel, formatTime, relativeTime, rupiah, todayKey } from '../lib/format';
import { paymentLabel } from '../lib/payment';
import { isKitchenOrder } from '../lib/orders';
import { availableStock } from '../lib/catalog';
import {
  addDays,
  categoryStats,
  dailyStats,
  keyOf,
  monthStat,
  monthlySeries,
  parseKey,
  periodRange,
  profitForecast,
  startOfWeek,
  weeklyStats,
  type DateRange,
  type PeriodValue,
} from '../lib/analytics';
import { useNow, usePersisted } from '../lib/storage';
import { resolveExportAppearance } from '../lib/theme';
import { notifyEvent } from '../lib/notify';
import {
  collectDashboardExport,
  downloadDashboardPdf,
  downloadDashboardXlsx,
  type DashboardExportData,
} from '../lib/dashboardExport';
import { prepareExportLogo } from '../lib/exportLogo';
import { BarChart, CountUp, HalfPieGauge, LineChart, SmoothLineChart } from './AnalyticsCharts';
import { buildScheduleStats } from '../lib/scheduleStats';
import type { WaSchedule } from '../lib/whatsapp';
import { LiveClock } from './LiveClock';
import { Icon } from './Icons';

const PERIOD_OPTIONS: { value: PeriodValue; label: string }[] = [
  { value: '1m', label: '1 bulan' },
  { value: '3m', label: '3 bulan' },
  { value: '6m', label: '6 bulan' },
  { value: 'custom', label: 'Kustom' },
];

/** Warna harian untuk busur gauge dan legenda (Senin–Minggu). */
const DAY_COLORS = ['#0f766e', '#2563eb', '#c2410c', '#b45309', '#7c3aed', '#dc2626', '#0369a1'];

/** Ringkas nominal agar muat di dalam jarum penunjuk. */
function compactRupiah(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  if (Math.abs(value) >= 1_000) return `Rp ${Math.round(value / 1_000)} rb`;
  return rupiah(value);
}

export function AnalyticsPanel() {
  const { transactions, products, settings, payrolls } = useStore();
  // Jadwal pesan WhatsApp dibaca dari penyimpanan yang sama dengan panel WhatsApp.
  const [waSchedules] = usePersisted<WaSchedule[]>('kasir.waSchedules.v1', []);
  const now = useNow(5000);
  const [exportNote, setExportNote] = useState('');
  /** Switch opsional: ekspor mengikuti warna & latar Tampilan Warna. */
  const [exportTheme, setExportTheme] = usePersisted<boolean>('kasir.exportTheme.v1', false);

  const [period, setPeriod] = useState<PeriodValue>('1m');
  const [customFrom, setCustomFrom] = useState(() => keyOf(addDays(new Date(), -29)));
  const [customTo, setCustomTo] = useState(() => keyOf(new Date()));

  const range = useMemo(
    () => periodRange(period, customFrom, customTo),
    [period, customFrom, customTo],
  );
  const weekly = useMemo(() => weeklyStats(transactions, range), [transactions, range]);
  const scheduleStats = useMemo(
    () => buildScheduleStats({ transactions, payrolls, waSchedules, range }),
    [transactions, payrolls, waSchedules, range],
  );

  const weekStart = useMemo(() => startOfWeek(new Date()), []);
  const daily = useMemo(() => dailyStats(transactions, weekStart), [transactions, weekStart]);
  const [activeDay, setActiveDay] = useState(() => Math.min(6, Math.max(0, (new Date().getDay() + 6) % 7)));

  const weekRange = useMemo<DateRange>(
    () => ({
      from: keyOf(weekStart),
      to: keyOf(addDays(weekStart, 6)),
      days: 7,
      label: 'Minggu ini',
    }),
    [weekStart],
  );
  const lastWeekRange = useMemo<DateRange>(
    () => ({
      from: keyOf(addDays(weekStart, -7)),
      to: keyOf(addDays(weekStart, -1)),
      days: 7,
      label: 'Minggu lalu',
    }),
    [weekStart],
  );

  const weekSummary = useMemo(() => {
    const thisWeek = transactions.filter((tx) => {
      const key = todayKey(tx.createdAt);
      return key >= weekRange.from && key <= weekRange.to;
    });
    const lastWeek = transactions.filter((tx) => {
      const key = todayKey(tx.createdAt);
      return key >= lastWeekRange.from && key <= lastWeekRange.to;
    });
    const revenue = thisWeek.reduce((sum, tx) => sum + tx.total, 0);
    const previousRevenue = lastWeek.reduce((sum, tx) => sum + tx.total, 0);
    const bestDay = [...daily].sort((a, b) => b.revenue - a.revenue)[0];
    return {
      revenue,
      previousRevenue,
      count: thisWeek.length,
      previousCount: lastWeek.length,
      profit: thisWeek.reduce((sum, tx) => sum + transactionProfit(tx), 0),
      avgTicket: thisWeek.length ? revenue / thisWeek.length : 0,
      bestDay,
      growth: previousRevenue > 0 ? ((revenue - previousRevenue) / previousRevenue) * 100 : null,
    };
  }, [transactions, weekRange, lastWeekRange, daily]);

  const month = useMemo(() => monthStat(transactions, 0), [transactions]);
  const previousMonth = useMemo(() => monthStat(transactions, -1), [transactions]);
  const monthly = useMemo(() => monthlySeries(transactions, 6), [transactions]);
  const monthGrowth =
    previousMonth.revenue > 0 ? ((month.revenue - previousMonth.revenue) / previousMonth.revenue) * 100 : null;

  const todayTx = useMemo(
    () => transactions.filter((tx) => todayKey(tx.createdAt) === todayKey()),
    [transactions],
  );
  const todayRevenue = todayTx.reduce((sum, tx) => sum + tx.total, 0);
  const todayProfit = todayTx.reduce((sum, tx) => sum + transactionProfit(tx), 0);
  const todayItems = todayTx.reduce(
    (sum, tx) => sum + tx.items.reduce((qty, item) => qty + item.qty, 0),
    0,
  );
  const todayCash = todayTx.filter((tx) => tx.method === 'cash').reduce((sum, tx) => sum + tx.total, 0);
  const todayQris = todayTx.filter((tx) => tx.method === 'qris').reduce((sum, tx) => sum + tx.total, 0);
  const todayTransfer = todayTx
    .filter((tx) => tx.method === 'transfer')
    .reduce((sum, tx) => sum + tx.total, 0);
  /** Metode bayar hari ini: nominal, jumlah transaksi, dan warna grafik. */
  const methodRows = [
    {
      key: 'cash' as const,
      label: 'Tunai',
      value: todayCash,
      count: todayTx.filter((tx) => tx.method === 'cash').length,
      color: 'var(--green)',
    },
    {
      key: 'qris' as const,
      label: 'QRIS',
      value: todayQris,
      count: todayTx.filter((tx) => tx.method === 'qris').length,
      color: 'var(--brand)',
    },
    {
      key: 'transfer' as const,
      label: 'Transfer',
      value: todayTransfer,
      count: todayTx.filter((tx) => tx.method === 'transfer').length,
      color: '#7c3aed',
    },
  ];
  /** Bagian tiap metode dari omzet hari ini (0–100). */
  const methodShare = (value: number) => (todayRevenue > 0 ? (value / todayRevenue) * 100 : 0);
  /** Nominal masuk per jam hari ini, dipisah per metode bayar. */
  const hourLabels = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));
  const hourTotals: Record<'cash' | 'qris' | 'transfer', number>[] = hourLabels.map(() => ({
    cash: 0,
    qris: 0,
    transfer: 0,
  }));
  todayTx.forEach((tx) => {
    const bucket = hourTotals[new Date(tx.createdAt).getHours()];
    if (bucket && (tx.method === 'cash' || tx.method === 'qris' || tx.method === 'transfer')) {
      bucket[tx.method] += tx.total;
    }
  });
  const kitchenQueue = transactions.filter((tx) => {
    if (!isKitchenOrder(tx)) return false;
    const status = tx.orderStatus ?? 'done';
    return status === 'queued' || status === 'working';
  });
  const kitchenReady = transactions.filter((tx) => tx.orderStatus === 'ready' && isKitchenOrder(tx));
  const unpaid = transactions.filter((tx) => tx.paymentStatus === 'unpaid');
  // Produk digital tanpa batas stok tidak dihitung sebagai stok kritis.
  const lowStock = products.filter((product) => !product.digital && availableStock(product, products) <= 10);
  const customersToday = new Set(
    todayTx.map((tx) => tx.customer.trim()).filter((name) => name.length > 0),
  ).size;

  const categories = useMemo(
    () => categoryStats(transactions, products, range),
    [transactions, products, range],
  );
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [categoryAsc, setCategoryAsc] = useState(true);
  const categoryList = useMemo(() => {
    const filtered = categories.filter(
      (row) => categoryFilter === 'Semua' || row.category === categoryFilter,
    );
    return [...filtered].sort((a, b) => (categoryAsc ? a.revenue - b.revenue : b.revenue - a.revenue));
  }, [categories, categoryFilter, categoryAsc]);
  const categoryMax = Math.max(...categoryList.map((row) => row.revenue), 1);

  const [forecastKind, setForecastKind] = useState<'3' | '6' | 'custom'>('3');
  const [forecastFrom, setForecastFrom] = useState(() => {
    const now = new Date();
    return keyOf(new Date(now.getFullYear(), now.getMonth() - 2, 1));
  });
  const [forecastTo, setForecastTo] = useState(() => keyOf(new Date()));
  // Tanggal "sampai" bawaan mengikuti hari ini selama belum diubah pengguna.
  const todayLiveKey = keyOf(new Date(now));
  const prevTodayKey = useRef(todayLiveKey);
  useEffect(() => {
    const previous = prevTodayKey.current;
    prevTodayKey.current = todayLiveKey;
    if (previous !== todayLiveKey) {
      setForecastTo((value) => (value === previous ? todayLiveKey : value));
    }
  }, [todayLiveKey]);
  const forecastRange = useMemo<DateRange>(() => {
    const today = new Date(now);
    if (forecastKind === 'custom') {
      return periodRange('custom', forecastFrom, forecastTo, today);
    }
    const months = forecastKind === '3' ? 3 : 6;
    const start = new Date(today.getFullYear(), today.getMonth() - (months - 1), 1);
    return { from: keyOf(start), to: keyOf(today), days: months * 30, label: `${months} bulan` };
  }, [forecastKind, forecastFrom, forecastTo, now]);
  // Dihitung ulang tiap data transaksi berubah dan tiap detak jam (live).
  const forecast = useMemo(
    () => profitForecast(transactions, forecastRange, new Date(now)),
    [transactions, forecastRange, now],
  );

  // Ekspor detail dashboard: spreadsheet bertemplate dan PDF bermodel modern.
  async function exportDashboard(kind: 'xlsx' | 'pdf') {
    const data: DashboardExportData = collectDashboardExport({
      settings,
      transactions,
      products,
      range,
      daily,
      weekly,
      categories,
      schedules: scheduleStats,
    });
    // Warna & latar dari Pengaturan → Tampilan & Warna (opsional lewat switch).
    const appearance = resolveExportAppearance(settings, exportTheme);
    try {
      // Logo toko ikut tercetak dan dipakai sebagai watermark transparan.
      const logo = await prepareExportLogo(settings.qrisLogo);
      const file =
        kind === 'xlsx'
          ? downloadDashboardXlsx(data, logo, appearance)
          : downloadDashboardPdf(data, logo, appearance);
      setExportNote(
        `${kind === 'xlsx' ? 'Spreadsheet' : 'PDF'} ${file} diunduh — ${data.transactions.length} transaksi detail, ${data.itemLines.length} baris item${logo ? ', lengkap dengan logo toko & watermark' : ''}${appearance ? ', memakai warna & latar Tampilan Warna' : ''}.`,
      );
      notifyEvent({
        title: kind === 'xlsx' ? 'Spreadsheet dashboard siap' : 'PDF dashboard siap',
        message: `${file} • ${data.transactions.length} transaksi, periode ${data.period.label}.`,
        tone: 'success',
        motion: 'happy',
        tag: `kasir-dashboard-${kind}`,
      });
    } catch (error) {
      setExportNote((error as Error).message);
    }
  }

  const bestWeek = [...weekly].sort((a, b) => b.revenue - a.revenue)[0];
  const totalWeekCount = weekly.reduce((sum, row) => sum + row.count, 0);
  const totalWeekRevenue = weekly.reduce((sum, row) => sum + row.revenue, 0);
  const gaugeSlices = daily.map((row, index) => ({
    label: `${row.weekday} ${row.date}`,
    value: Math.round(row.revenue),
    color: DAY_COLORS[index % DAY_COLORS.length],
  }));
  const activeDayRow = daily[activeDay];

  return (
    <>
      {/* ============ Grafik transaksi mingguan & rata-rata ============ */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Grafik Transaksi Mingguan</div>
            <div className="page-sub">
              Jumlah transaksi per minggu dan rata-rata nilai transaksi — {range.label}
            </div>
          </div>
          <span className="badge badge-blue">
            {weekly.length} minggu • {range.days} hari
          </span>
        </div>
        <div className="card-body">
          <div className="top-toolbar">
            {PERIOD_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip ${period === option.value ? 'active' : ''}`}
                onClick={() => setPeriod(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {period === 'custom' && (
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

          <div className="stat-grid analytics-summary">
            <div className="stat-card">
              <div>
                <div className="stat-label">Total transaksi</div>
                <div className="stat-value">{totalWeekCount}</div>
                <div className="stat-foot">dalam {range.label}</div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Omzet periode</div>
                <div className="stat-value">{rupiah(totalWeekRevenue)}</div>
                <div className="stat-foot">
                  rata-rata {rupiah(totalWeekCount ? totalWeekRevenue / totalWeekCount : 0)} / transaksi
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Minggu terbaik</div>
                <div className="stat-value">{bestWeek ? bestWeek.count : 0} trx</div>
                <div className="stat-foot">
                  {bestWeek ? `${bestWeek.label} • ${rupiah(bestWeek.revenue)}` : 'Belum ada transaksi'}
                </div>
              </div>
            </div>
          </div>

          <div className="analytics-grid-2">
            <div className="chart-panel">
              <div className="chart-title">
                Transaksi per minggu <span>batang</span>
              </div>
              <BarChart
                data={weekly.map((row) => ({ label: row.from.slice(8), value: row.count }))}
                format={(value) => `${Math.round(value)} trx`}
                ariaLabel="Grafik batang jumlah transaksi per minggu"
                animate={settings.animationsEnabled}
              />
            </div>
            <div className="chart-panel">
              <div className="chart-title">
                Rata-rata nilai transaksi <span>garis</span>
              </div>
              <LineChart
                labels={weekly.map((row) => row.from.slice(8))}
                series={[
                  {
                    name: 'Rata-rata',
                    color: 'var(--brand)',
                    values: weekly.map((row) => Math.round(row.avgTicket)),
                  },
                ]}
                format={rupiah}
                ariaLabel="Grafik garis rata-rata nilai transaksi per minggu"
                animate={settings.animationsEnabled}
              />
            </div>
          </div>

          <div className="table-wrap analytics-table">
            <table className="table">
              <thead>
                <tr>
                  <th>Minggu</th>
                  <th className="num">Transaksi</th>
                  <th className="num">Omzet</th>
                  <th className="num">Rata-rata</th>
                  <th className="num">Laba kotor</th>
                </tr>
              </thead>
              <tbody>
                {weekly.map((row) => (
                  <tr key={row.from}>
                    <td>{row.label}</td>
                    <td className="num mono">{row.count}</td>
                    <td className="num mono">{rupiah(row.revenue)}</td>
                    <td className="num mono">{rupiah(row.avgTicket)}</td>
                    <td className={`num mono ${row.profit < 0 ? 'text-amber' : 'text-green'}`}>
                      {rupiah(row.profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ============ Analisis & perbandingan mingguan ============ */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Analisis &amp; Perbandingan Mingguan</div>
            <div className="page-sub">
              Busur tebal tersegmentasi untuk omzet per hari minggu ini — tiap hari punya warna sendiri
            </div>
          </div>
          <span className="live-pill">
            <span className="live-dot" /> Live • {new Date(now).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
        <div className="card-body">
          <div className="analytics-grid-2">
            <div className="gauge-panel">
              <HalfPieGauge
                slices={gaugeSlices}
                activeIndex={activeDay}
                onActiveChange={setActiveDay}
                caption="Omzet minggu ini"
                value={compactRupiah(activeDayRow?.revenue ?? 0)}
                ariaLabel="Diagram busur tebal tersegmentasi dengan jarum penunjuk untuk omzet hari aktif minggu ini"
                animate={settings.animationsEnabled}
                format={rupiah}
              />
              <div className="gauge-legend">
                {daily.map((row, index) => (
                  <button
                    key={row.key}
                    type="button"
                    className={`gauge-row ${index === activeDay ? 'active' : ''}`}
                    onClick={() => setActiveDay(index)}
                  >
                    <span className="dot" style={{ background: DAY_COLORS[index % DAY_COLORS.length] }} />
                    <span className="gauge-row-label">
                      {row.weekday} {row.date}
                      {row.isToday ? ' • hari ini' : ''}
                    </span>
                    <strong className="mono">{rupiah(row.revenue)}</strong>
                  </button>
                ))}
              </div>
            </div>

            <div className="analytics-side">
              <div className="mini-panel">
                <div className="mini-title">Detail transaksi per hari (minggu ini)</div>
                <div className="mini-list">
                  {daily.map((row) => (
                    <div className={`mini-row ${row.key === activeDayRow?.key ? 'active' : ''}`} key={row.key}>
                      <span className="mini-label">
                        {row.weekday} {row.date}
                        {row.isToday ? ' • hari ini' : ''}
                      </span>
                      <span className="mini-meta">{row.count} trx</span>
                      <strong className="mono">{rupiah(row.revenue)}</strong>
                      <span className="mini-sub">{rupiah(row.avgTicket)} / trx</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mini-panel">
                <div className="mini-title">
                  Statistik real-time mingguan
                  <span className="live-dot" />
                </div>
                <div className="mini-grid">
                  <div>
                    <span>Omzet minggu ini</span>
                    <strong>{rupiah(weekSummary.revenue)}</strong>
                    <small>{weekSummary.count} transaksi</small>
                  </div>
                  <div>
                    <span>Minggu lalu</span>
                    <strong>{rupiah(weekSummary.previousRevenue)}</strong>
                    <small>{weekSummary.previousCount} transaksi</small>
                  </div>
                  <div>
                    <span>Perubahan</span>
                    <strong className={weekSummary.growth !== null && weekSummary.growth < 0 ? 'text-amber' : 'text-green'}>
                      {weekSummary.growth === null
                        ? 'Belum ada pembanding'
                        : `${weekSummary.growth >= 0 ? '▲' : '▼'} ${Math.abs(weekSummary.growth).toFixed(1)}%`}
                    </strong>
                    <small>dibanding minggu lalu</small>
                  </div>
                  <div>
                    <span>Rata-rata / transaksi</span>
                    <strong>{rupiah(weekSummary.avgTicket)}</strong>
                    <small>laba kotor {rupiah(weekSummary.profit)}</small>
                  </div>
                  <div>
                    <span>Hari terbaik</span>
                    <strong>{weekSummary.bestDay?.weekday ?? '-'}</strong>
                    <small>{weekSummary.bestDay ? rupiah(weekSummary.bestDay.revenue) : 'belum ada'}</small>
                  </div>
                  <div>
                    <span>Hari ini</span>
                    <strong>{rupiah(activeDayRow?.isToday ? activeDayRow.revenue : todayRevenue)}</strong>
                    <small>{daily.find((row) => row.isToday)?.count ?? 0} transaksi</small>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="analytics-grid-2">
            <div className="mini-panel">
              <div className="mini-title">Ringkasan pendapatan bulan ini</div>
              <div className="stat-grid analytics-summary">
                <div className="stat-card">
                  <div>
                    <div className="stat-label">{month.label}</div>
                    <div className="stat-value">{rupiah(month.revenue)}</div>
                    <div className="stat-foot">
                      {monthGrowth === null
                        ? 'belum ada data bulan lalu'
                        : `${monthGrowth >= 0 ? '▲' : '▼'} ${Math.abs(monthGrowth).toFixed(1)}% vs bulan lalu`}
                    </div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Laba kotor</div>
                    <div className="stat-value">{rupiah(month.profit)}</div>
                    <div className="stat-foot">{month.count} transaksi bulan ini</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Rata-rata per hari</div>
                    <div className="stat-value">{rupiah(month.avgPerDay)}</div>
                    <div className="stat-foot">
                      {month.bestDay ? `hari terbaik ${dateKeyToLabel(month.bestDay.key)}` : 'belum ada penjualan'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="chart-panel">
              <div className="chart-title">Perbandingan pendapatan per bulan</div>
              <BarChart
                data={monthly.map((row) => ({
                  label: parseKey(row.key).toLocaleDateString('id-ID', { month: 'short' }),
                  value: row.revenue,
                  muted: row.key !== month.key,
                }))}
                format={compactRupiah}
                ariaLabel="Grafik batang perbandingan pendapatan per bulan"
                animate={settings.animationsEnabled}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ============ Dashboard real-time ============ */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Dashboard Real-Time</div>
            <div className="page-sub">Semua angka penting toko, diperbarui otomatis tiap 5 detik</div>
          </div>
          <div className="head-actions">
            <button
              type="button"
              role="switch"
              aria-checked={exportTheme}
              className={`chip ${exportTheme ? 'active' : ''}`}
              onClick={() => setExportTheme(!exportTheme)}
              title="Pakai warna aksen & latar dari Pengaturan → Tampilan & Warna pada ekspor"
            >
              Tema Tampilan &amp; Warna
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost motion-action motion-export"
              onClick={() => void exportDashboard('xlsx')}
              disabled={transactions.length === 0}
              title="Export data detail dashboard ke spreadsheet berdesain"
            >
              <Icon name="download" size={14} /> Spreadsheet
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary motion-action motion-download"
              onClick={() => void exportDashboard('pdf')}
              disabled={transactions.length === 0}
              title="Export data detail dashboard ke PDF desain modern"
            >
              <Icon name="download" size={14} /> PDF
            </button>
            <span className="live-pill">
              <span className="live-dot" /> <LiveClock /> WIB
            </span>
          </div>
        </div>
        <div className="card-body">
          <div className="dash-grid">
            <div className="dash-tile">
              <span>Omzet hari ini</span>
              <strong>{rupiah(todayRevenue)}</strong>
              <small>{todayTx.length} transaksi • terakhir {relativeTime(todayTx[0]?.createdAt ?? new Date().toISOString(), now)}</small>
            </div>
            <div className="dash-tile">
              <span>Laba kotor hari ini</span>
              <strong className={todayProfit < 0 ? 'text-amber' : 'text-green'}>{rupiah(todayProfit)}</strong>
              <small>setelah harga modal</small>
            </div>
            <div className="dash-tile">
              <span>Rata-rata transaksi</span>
              <strong>{rupiah(todayTx.length ? todayRevenue / todayTx.length : 0)}</strong>
              <small>{todayItems} item terjual hari ini</small>
            </div>
            {methodRows.map((row) => (
              <div className="dash-tile" key={row.key}>
                <span>{row.label} hari ini</span>
                <strong>{rupiah(row.value)}</strong>
                <small>
                  {row.count} transaksi • {methodShare(row.value).toFixed(0)}% omzet
                </small>
              </div>
            ))}
            <div className="dash-tile">
              <span>Antrean dapur</span>
              <strong>{kitchenQueue.length}</strong>
              <small>{kitchenReady.length} siap diambil kasir</small>
            </div>
            <div className="dash-tile">
              <span>Piutang belum lunas</span>
              <strong>{rupiah(unpaid.reduce((sum, tx) => sum + tx.total, 0))}</strong>
              <small>{unpaid.length} pesanan</small>
            </div>
            <div className="dash-tile">
              <span>Stok kritis</span>
              <strong>{lowStock.length}</strong>
              <small>produk dengan stok ≤ 10</small>
            </div>
            <div className="dash-tile">
              <span>Pelanggan hari ini</span>
              <strong>{customersToday}</strong>
              <small>{todayTx.length - customersToday} transaksi tanpa nama</small>
            </div>
          </div>

          <div className="method-pay-panel">
            <div className="method-pay-head">
              <div className="mini-title">
                Metode pembayaran real-time <span className="live-dot" />
              </div>
              <span className="badge badge-blue">Tunai • QRIS • Transfer</span>
            </div>
            <div className="method-pay-grid">
              <div className="method-pay-col">
                <div className="method-pay-subtitle">Perbandingan nominal hari ini</div>
                <div
                  className={`method-bars${settings.animationsEnabled ? ' animated' : ''}`}
                  role="img"
                  aria-label={`Perbandingan metode bayar hari ini: Tunai ${rupiah(todayCash)}, QRIS ${rupiah(todayQris)}, Transfer ${rupiah(todayTransfer)}`}
                >
                  {methodRows.map((row, index) => {
                    const percent = methodShare(row.value);
                    return (
                      <div
                        className="method-bar-col"
                        key={row.key}
                        title={`${row.label}: ${rupiah(row.value)} (${percent.toFixed(1)}%)`}
                      >
                        <span className="method-bar-value">{compactRupiah(row.value)}</span>
                        <div className="method-bar-track">
                          <div
                            className="method-bar-fill"
                            style={{
                              height: `${row.value > 0 ? Math.max(4, percent) : 0}%`,
                              background: row.color,
                              animationDelay: `${index * 90}ms`,
                            }}
                          />
                        </div>
                        <span className="method-bar-name">{row.label}</span>
                        <span className="method-bar-percent">{percent.toFixed(0)}%</span>
                      </div>
                    );
                  })}
                </div>
                <div className="method-pay-table">
                  {methodRows.map((row) => (
                    <div className="method-pay-row" key={row.key}>
                      <span className="method-pay-dot" style={{ background: row.color }} />
                      <span>{row.label}</span>
                      <strong>{rupiah(row.value)}</strong>
                      <small>
                        {row.count} trx • {methodShare(row.value).toFixed(0)}%
                      </small>
                    </div>
                  ))}
                </div>
              </div>
              <div className="method-pay-col">
                <div className="method-pay-subtitle">Tren per jam hari ini</div>
                <LineChart
                  labels={hourLabels}
                  series={methodRows.map((row) => ({
                    name: row.label,
                    color: row.color,
                    values: hourTotals.map((bucket) => bucket[row.key]),
                  }))}
                  format={rupiah}
                  height={170}
                  animate={settings.animationsEnabled}
                  ariaLabel="Grafik garis nominal tunai, QRIS, dan transfer per jam hari ini"
                />
              </div>
            </div>
          </div>

          {exportNote && <div className="hint-box">{exportNote}</div>}

          <div className="analytics-grid-2">
            <div className="mini-panel">
              <div className="mini-title">
                Transaksi terbaru <span className="live-dot" />
              </div>
              <div className="live-feed">
                {transactions.slice(0, 6).map((tx) => (
                  <div className="live-item" key={tx.id}>
                    <span className={`live-badge ${tx.method}`}>{paymentLabel(tx.method).toUpperCase()}</span>
                    <div className="live-item-main">
                      <span className="mono">{tx.orderNo}</span>
                      <small>
                        {formatTime(tx.createdAt)} • {tx.items.reduce((sum, item) => sum + item.qty, 0)} item •{' '}
                        {relativeTime(tx.createdAt, now)}
                      </small>
                    </div>
                    <strong className="mono">{rupiah(tx.total)}</strong>
                  </div>
                ))}
                {transactions.length === 0 && <div className="empty small">Belum ada transaksi.</div>}
              </div>
            </div>

            <div className="mini-panel">
              <div className="mini-title">Status pesanan berjalan</div>
              <div className="mini-grid">
                <div>
                  <span>Menunggu dapur</span>
                  <strong>{transactions.filter((tx) => isKitchenOrder(tx) && (tx.orderStatus ?? 'done') === 'queued').length}</strong>
                  <small>antrean baru</small>
                </div>
                <div>
                  <span>Sedang dibuat</span>
                  <strong>{transactions.filter((tx) => isKitchenOrder(tx) && tx.orderStatus === 'working').length}</strong>
                  <small>di dapur</small>
                </div>
                <div>
                  <span>Siap diambil</span>
                  <strong>{kitchenReady.length}</strong>
                  <small>menunggu kasir</small>
                </div>
                <div>
                  <span>Sudah diambil</span>
                  <strong>{transactions.filter((tx) => isKitchenOrder(tx) && (tx.orderStatus ?? 'done') === 'done').length}</strong>
                  <small>selesai</small>
                </div>
              </div>
              <div className="hint-box" style={{ marginTop: 10 }}>
                Dashboard membaca transaksi di perangkat ini; pada mode multi-perangkat angkanya ikut
                tersinkron otomatis.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============ Count schedule & count accuracy ============ */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Count Schedule &amp; Count Accuracy</div>
            <div className="page-sub">
              Jumlah jadwal pesanan, gaji, dan pesan WhatsApp beserta ketepatannya — grafik motion smooth
            </div>
          </div>
          <span className="badge badge-blue">
            {scheduleStats.total} jadwal • {scheduleStats.timeline.length} minggu
          </span>
        </div>
        <div className="card-body">
          <div className="dash-grid">
            <div className="dash-tile">
              <span>Count schedule</span>
              <strong>
                <CountUp
                  value={scheduleStats.total}
                  format={(value) => `${Math.round(value)}`}
                  animate={settings.animationsEnabled}
                />
              </strong>
              <small>{scheduleStats.todayDue} jatuh tempo hari ini</small>
            </div>
            <div className="dash-tile">
              <span>Tepat waktu</span>
              <strong className="text-green">
                <CountUp
                  value={scheduleStats.onTime}
                  format={(value) => `${Math.round(value)}`}
                  animate={settings.animationsEnabled}
                />
              </strong>
              <small>dari {scheduleStats.due} jadwal yang sudah jatuh tempo</small>
            </div>
            <div className="dash-tile">
              <span>Count accuracy</span>
              <strong>
                {scheduleStats.accuracy === null ? (
                  '—'
                ) : (
                  <CountUp
                    value={scheduleStats.accuracy}
                    format={(value) => `${value.toFixed(1)}%`}
                    animate={settings.animationsEnabled}
                  />
                )}
              </strong>
              <small>
                {scheduleStats.todayOnTime}/{scheduleStats.todayDue} tepat waktu hari ini
              </small>
            </div>
            <div className="dash-tile">
              <span>Akurasi prediksi laba</span>
              <strong>
                {scheduleStats.forecastAccuracy === null ? (
                  '—'
                ) : (
                  <CountUp
                    value={scheduleStats.forecastAccuracy}
                    format={(value) => `${value.toFixed(1)}%`}
                    animate={settings.animationsEnabled}
                  />
                )}
              </strong>
              <small>prediksi vs laba aktual ({scheduleStats.forecastMonths} bulan)</small>
            </div>
          </div>

          <div className="analytics-grid-2">
            <div className="chart-panel">
              <div className="chart-title">
                Jadwal &amp; tepat waktu per minggu <span>kurva halus</span>
              </div>
              <SmoothLineChart
                labels={scheduleStats.timeline.map((point) => point.label)}
                series={[
                  {
                    name: 'Jadwal',
                    color: 'var(--brand)',
                    area: true,
                    values: scheduleStats.timeline.map((point) => point.total),
                  },
                  {
                    name: 'Tepat waktu',
                    color: 'var(--green)',
                    values: scheduleStats.timeline.map((point) => point.onTime),
                  },
                ]}
                format={(value) => `${Math.round(value)} jadwal`}
                animate={settings.animationsEnabled}
                ariaLabel="Grafik motion smooth jumlah jadwal dan jadwal tepat waktu per minggu"
              />
              <div className="forecast-legend">
                <span>
                  <span className="dot" style={{ background: 'var(--brand)' }} /> Semua jadwal
                </span>
                <span>
                  <span className="dot" style={{ background: 'var(--green)' }} /> Tepat waktu
                </span>
                <span className="muted">Rentang: {range.label}</span>
              </div>
            </div>

            <div className="mini-panel">
              <div className="mini-title">Rincian per sumber jadwal</div>
              <div className="sched-list">
                {scheduleStats.sources.map((source) => (
                  <div className="sched-row" key={source.key}>
                    <div className="sched-head">
                      <span>{source.label}</span>
                      <strong className="mono">{source.total}</strong>
                    </div>
                    <div className="sched-bar">
                      <div style={{ width: `${Math.max(2, source.accuracy ?? 0)}%` }} />
                    </div>
                    <small>
                      {source.due === 0
                        ? 'Belum ada yang jatuh tempo'
                        : `${source.onTime}/${source.due} tepat waktu • ${(source.accuracy ?? 0).toFixed(
                            1,
                          )}%`}{' '}
                      — {source.note}
                    </small>
                  </div>
                ))}
              </div>
              <div className="hint-box" style={{ marginTop: 10 }}>
                Pesanan dihitung tepat waktu bila selesai sebelum jam jadwal antar/jemput, gaji bila dibayar
                pada atau sebelum tanggal gajian, dan pesan WhatsApp bila berstatus terkirim.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============ Kategori transaksi ============ */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Kategori Transaksi</div>
            <div className="page-sub">
              Omzet per kategori, diurutkan dari yang terkecil — {range.label}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setCategoryAsc((value) => !value)}
          >
            <Icon name="refresh" size={14} /> {categoryAsc ? 'Terkecil → terbesar' : 'Terbesar → terkecil'}
          </button>
        </div>
        <div className="card-body">
          <div className="top-toolbar">
            <button
              type="button"
              className={`chip ${categoryFilter === 'Semua' ? 'active' : ''}`}
              onClick={() => setCategoryFilter('Semua')}
            >
              Semua
            </button>
            {categories.map((row) => (
              <button
                key={row.category}
                type="button"
                className={`chip ${categoryFilter === row.category ? 'active' : ''}`}
                onClick={() => setCategoryFilter(row.category)}
              >
                {row.category}
              </button>
            ))}
          </div>

          {categoryList.length === 0 ? (
            <div className="empty small">Belum ada penjualan pada periode ini.</div>
          ) : (
            <div className="cat-list">
              {categoryList.map((row) => (
                <div className="cat-row" key={row.category}>
                  <span className="cat-name">{row.category}</span>
                  <div className="cat-bar">
                    <div style={{ width: `${Math.max(2, (row.revenue / categoryMax) * 100)}%` }} />
                  </div>
                  <span className="cat-share mono">{row.share.toFixed(1)}%</span>
                  <span className="cat-qty mono">{Math.round(row.qty)} item</span>
                  <strong className="mono">{rupiah(row.revenue)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ============ Prediksi laba ============ */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">AI Profit Prediction &amp; Tracking</div>
            <div className="page-sub">
              Proyeksi laba bulan depan dari tren laba bulanan — regresi linear lokal, dihitung ulang tiap data berubah
            </div>
          </div>
          <span className="live-pill">
            <span className="live-dot" /> Live •{' '}
            {new Date(now).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
        <div className="card-body">
          <div className="top-toolbar">
            {([
              ['3', '3 bulan'],
              ['6', '6 bulan'],
              ['custom', 'Kustom'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`chip ${forecastKind === value ? 'active' : ''}`}
                onClick={() => setForecastKind(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {forecastKind === 'custom' && (
            <div className="top-range">
              <label className="field compact-field">
                <span>Data dari</span>
                <input type="date" value={forecastFrom} onChange={(event) => setForecastFrom(event.target.value)} />
              </label>
              <label className="field compact-field">
                <span>Sampai</span>
                <input type="date" value={forecastTo} onChange={(event) => setForecastTo(event.target.value)} />
              </label>
            </div>
          )}

          <div className="stat-grid analytics-summary">
            <div className="stat-card">
              <div>
                <div className="stat-label">Proyeksi laba {forecast.nextLabel}</div>
                <div className={`stat-value ${forecast.nextProfit < 0 ? 'text-amber' : ''}`}>
                  {rupiah(forecast.nextProfit)}
                </div>
                <div className="stat-foot">
                  dari {forecast.months} bulan data • tren {forecast.slope >= 0 ? 'naik' : 'turun'}{' '}
                  {rupiah(Math.abs(forecast.slope))} / bulan
                </div>
                <div className="stat-foot">memakai data s.d. hari ini</div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Laba aktual periode</div>
                <div className="stat-value">{rupiah(forecast.totalProfit)}</div>
                <div className="stat-foot">rata-rata {rupiah(forecast.avgProfit)} / bulan (setara bulan penuh)</div>
                {forecast.currentProjected !== null && (
                  <div className="stat-foot">
                    bulan berjalan {rupiah(forecast.currentProfit)} s.d. {forecast.currentDays}/
                    {forecast.currentDaysTotal} hari • perkiraan akhir bulan {rupiah(forecast.currentProjected)}
                  </div>
                )}
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Kecocokan tren</div>
                <div className="stat-value">
                  {forecast.confidence === null
                    ? '—'
                    : `${(forecast.confidence * 100).toFixed(0)}%`}
                </div>
                <div className="stat-foot">
                  {forecast.confidence === null
                    ? `butuh minimal 3 bulan data • ${
                        forecast.growthPercent === null
                          ? 'belum ada pembanding bulan lalu'
                          : `bulan terakhir ${forecast.growthPercent >= 0 ? '▲' : '▼'} ${Math.abs(forecast.growthPercent).toFixed(1)}%`
                      }`
                    : forecast.growthPercent === null
                      ? 'belum ada pembanding bulan lalu'
                      : `bulan terakhir ${forecast.growthPercent >= 0 ? '▲' : '▼'} ${Math.abs(forecast.growthPercent).toFixed(1)}%`}
                </div>
              </div>
            </div>
          </div>

          <div className="chart-panel">
            <div className="chart-title">
              Laba aktual &amp; prediksi{' '}
              <span>
                garis penuh = aktual, garis putus-putus = prediksi • bulan berjalan dihitung s.d. hari ini
              </span>
            </div>
            <LineChart
              labels={forecast.points.map((point) => point.label)}
              series={[
                {
                  name: 'Aktual',
                  color: 'var(--brand)',
                  values: forecast.points.map((point) => point.actual),
                },
                {
                  name: 'Prediksi',
                  color: 'var(--green)',
                  dashed: true,
                  values: forecast.points.map((point) => point.predicted),
                },
              ]}
              format={rupiah}
              ariaLabel="Grafik laba aktual dan prediksi"
              animate={settings.animationsEnabled}
            />
            <div className="forecast-legend">
              <span>
                <span className="dot" style={{ background: 'var(--brand)' }} /> Laba aktual
              </span>
              <span>
                <span className="dot" style={{ background: 'var(--green)' }} /> Prediksi (regresi linear)
              </span>
              <span className="muted">
                Rentang: {forecastRange.label} • data s.d.{' '}
                {new Date(now).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
            </div>
          </div>

          <div className="table-wrap analytics-table">
            <table className="table">
              <thead>
                <tr>
                  <th>Bulan</th>
                  <th className="num">Laba aktual</th>
                  <th className="num">Prediksi tren</th>
                  <th className="num">Selisih</th>
                </tr>
              </thead>
              <tbody>
                {forecast.points.map((point) => (
                  <tr key={point.label}>
                    <td>
                      {point.label}
                      {point.partial && (
                        <span className="muted">
                          {' '}
                          • {point.coveredDays}/{point.daysInMonth} hari
                        </span>
                      )}
                    </td>
                    <td className="num mono">{point.actual === null ? '—' : rupiah(point.actual)}</td>
                    <td className="num mono">{point.predicted === null ? '—' : rupiah(point.predicted)}</td>
                    <td className="num mono">
                      {point.actual === null || point.predicted === null
                        ? '—'
                        : rupiah(point.actual - point.predicted)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="hint-box">
            Angka dihitung ulang otomatis setiap ada transaksi baru dan mengikuti tanggal hari ini. Bulan yang
            belum penuh (termasuk bulan berjalan) disetarakan ke sebulan penuh memakai laju harian, jadi tren,
            selisih, dan proyeksi sebanding dengan bulan lengkap. Kecocokan tren butuh minimal 3 bulan data.
            Bila transaksi masih sedikit, angka ini hanya gambaran awal — bukan jaminan.
          </div>
        </div>
      </section>
    </>
  );
}
