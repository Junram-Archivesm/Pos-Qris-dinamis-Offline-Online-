import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { summarizeFinance } from '../lib/finance';
import { rupiah, todayKey } from '../lib/format';
import {
  addDays,
  categoryStats,
  dailySeries,
  dailyStats,
  inRange,
  keyOf,
  parseKey,
  periodRange,
  shortDate,
  startOfWeek,
  weeklyStats,
} from '../lib/analytics';
import { useNow, usePersisted } from '../lib/storage';
import { Icon } from '../components/Icons';
import {
  BarChart,
  DifferenceSplineChart,
  HalfPieGauge,
  SmoothLineChart,
} from '../components/AnalyticsCharts';
import { PieChart } from '../components/PieChart';
import { RadialChart } from '../components/RadialChart';
import { RadarChart } from '../components/RadarChart';
import { SankeyChart } from '../components/SankeyChart';
import {
  captureChartImage,
  collectBookkeepingReport,
  downloadBookkeepingPdf,
  printBookkeepingReport,
  shareBookkeepingPdf,
} from '../lib/bookkeepingPdf';
import {
  bookkeepingSummarySpeech,
  chartDataSpeech,
  type SpeechInput,
} from '../lib/bookkeepingSpeech';
import { announce } from '../lib/voice';

const DAY_COLORS = ['#0f766e', '#2563eb', '#c2410c', '#b45309', '#7c3aed', '#dc2626', '#0369a1'];
const CATEGORY_COLORS = [
  '#a84e1c',
  '#2563eb',
  '#0f766e',
  '#c2410c',
  '#7c3aed',
  '#b45309',
  '#db2777',
  '#0369a1',
  '#65a30d',
  '#475569',
];
const RANGE_OPTIONS: { value: 7 | 30 | 90; label: string }[] = [
  { value: 7, label: '7 hari' },
  { value: 30, label: '30 hari' },
  { value: 90, label: '90 hari' },
];

function compactRupiah(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  if (Math.abs(value) >= 1_000) return `Rp ${Math.round(value / 1_000)} rb`;
  return rupiah(value);
}

function shareText(value: number, total: number): string {
  return total > 0 ? `${((Math.max(0, value) / total) * 100).toFixed(1)}%` : '0%';
}

/** Kartu satu chart 3D: chart bisa diklik, penjelasan, dan tabel datanya. */
function ChartCard({
  title,
  kindLabel,
  description,
  explanation,
  dataSpeech,
  voiceEnabled,
  chart,
  children,
}: {
  title: string;
  kindLabel: string;
  description: string;
  explanation: string;
  /** Data live yang cocok dengan chart, dibacakan setelah penjelasan. */
  dataSpeech: string;
  voiceEnabled: boolean;
  chart: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card bookkeeping-card">
      <div className="card-head">
        <div>
          <div className="card-title bookkeeping-title">
            {title}
            <span className="badge badge-blue">3D • {kindLabel}</span>
          </div>
          <div className="page-sub">{description}</div>
        </div>
        <span className="live-pill">
          <span className="live-dot" /> Live
        </span>
      </div>
      <div className="card-body">
        <div className="bookkeeping-grid">
          <div className="bookkeeping-visual">{chart}</div>
          <div className="bookkeeping-side">
            <div className="bookkeeping-explain-head">
              <div className="mini-title">Penjelasan chart</div>
              <button
                type="button"
                className="btn btn-ghost btn-sm bookkeeping-speak"
                onClick={() => announce(`${explanation} ${dataSpeech}`, { force: true })}
                disabled={!voiceEnabled}
                aria-label={`Bacakan penjelasan dan data live ${title}`}
                title={
                  voiceEnabled
                    ? 'Bacakan penjelasan chart beserta data live yang cocok dengan chart ini'
                    : 'Suara nonaktif. Aktifkan di Pengaturan → Suara & Animasi.'
                }
              >
                <Icon name="megaphone" size={13} /> Bacakan
              </button>
            </div>
            <p className="bookkeeping-explain">{explanation}</p>
            <div className="mini-title">Data live</div>
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Halaman Pembukuan: semua jenis chart 3D (batang, garis, area selisih, pie,
 * radial, radar, gauge, sankey) dikumpulkan di satu tempat, masing-masing
 * dengan penjelasan, tabel data live, dan bisa diklik untuk membuka versi 3D.
 */
export function BookkeepingPage() {
  const { transactions, products, financeEntries, settings } = useStore();
  const now = useNow(15000);
  const animate = settings.animationsEnabled;
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [autoSpeak, setAutoSpeak] = usePersisted<boolean>('bookkeeping-auto-speak', false, (value) => value === true);
  const [pieActive, setPieActive] = useState(0);
  const [radialActive, setRadialActive] = useState(0);
  const [gaugeActive, setGaugeActive] = useState(() =>
    Math.min(6, Math.max(0, (new Date().getDay() + 6) % 7)),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const autoSpeakTimer = useRef<number | null>(null);
  const autoSpeakRef = useRef(autoSpeak);
  const voiceEnabledRef = useRef(settings.voiceEnabled);
  const summarySpeechRef = useRef('');
  autoSpeakRef.current = autoSpeak;
  voiceEnabledRef.current = settings.voiceEnabled;
  const [pdfBusy, setPdfBusy] = useState<'' | 'pdf' | 'share' | 'print'>('');
  const [pdfNote, setPdfNote] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    document.title = 'Pembukuan • Kasir Pro Gen Z';
  }, []);

  const today = todayKey(new Date(now).toISOString());
  const range = useMemo(
    () => periodRange('custom', keyOf(addDays(new Date(now), -(days - 1))), today),
    [days, now, today],
  );

  const rangeTx = useMemo(() => transactions.filter((tx) => inRange(tx, range)), [transactions, range]);
  const rangeEntries = useMemo(
    () =>
      financeEntries.filter((entry) => {
        const key = todayKey(entry.date);
        return key >= range.from && key <= range.to;
      }),
    [financeEntries, range],
  );
  const summary = useMemo(() => summarizeFinance(rangeTx, rangeEntries), [rangeTx, rangeEntries]);

  // 1. Batang: omzet per minggu kalender dalam rentang.
  const weekly = useMemo(() => weeklyStats(transactions, range), [transactions, range]);
  // 2. Garis: omzet & laba kotor per hari.
  const daily = useMemo(() => dailySeries(transactions, range), [transactions, range]);

  // 3. Pie: komposisi metode pembayaran.
  const methods = useMemo(() => {
    const rows = [
      { key: 'cash', label: 'Tunai', color: '#0f766e' },
      { key: 'qris', label: 'QRIS', color: '#a84e1c' },
      { key: 'transfer', label: 'Transfer', color: '#7c3aed' },
    ] as const;
    const total = rangeTx.reduce((sum, tx) => sum + tx.total, 0);
    return {
      total,
      rows: rows.map((row) => {
        const list = rangeTx.filter((tx) => tx.method === row.key);
        return {
          ...row,
          count: list.length,
          value: list.reduce((sum, tx) => sum + tx.total, 0),
        };
      }),
    };
  }, [rangeTx]);
  const pieSlices = methods.rows.map((row) => ({ label: row.label, value: row.value, color: row.color }));
  const pieIndex = Math.min(pieActive, Math.max(0, pieSlices.length - 1));

  // 4. Radial: porsi omzet per kategori produk.
  const categories = useMemo(
    () =>
      categoryStats(transactions, products, range)
        .filter((row) => row.revenue > 0)
        .sort((a, b) => b.revenue - a.revenue),
    [transactions, products, range],
  );
  const categoryTotal = categories.reduce((sum, row) => sum + row.revenue, 0);
  const radialSlices = categories.map((row, index) => ({
    label: row.category,
    value: row.revenue,
    color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
  }));
  const radialIndex = Math.min(radialActive, Math.max(0, radialSlices.length - 1));

  // 5. Radar: pola omzet 7 hari terakhir (selalu 7 sumbu).
  const radarDays = useMemo(() => {
    const last7 = periodRange('custom', keyOf(addDays(new Date(now), -6)), today);
    return dailySeries(transactions, last7);
  }, [transactions, now, today]);
  const radarAxes = radarDays.map((row, index) => ({
    label: `${parseKey(row.key).toLocaleDateString('id-ID', { weekday: 'short' })} ${parseKey(row.key).getDate()}`,
    value: row.revenue,
    color: DAY_COLORS[index % DAY_COLORS.length],
  }));

  // 6. Gauge: omzet harian minggu ini (Senin–Minggu).
  const weekDaily = useMemo(() => dailyStats(transactions, startOfWeek(new Date(now))), [transactions, now]);
  const gaugeSlices = weekDaily.map((row, index) => ({
    label: `${row.weekday} ${row.date}`,
    value: Math.round(row.revenue),
    color: DAY_COLORS[index % DAY_COLORS.length],
  }));
  const gaugeIndex = Math.min(gaugeActive, Math.max(0, gaugeSlices.length - 1));
  const gaugeRow = weekDaily[gaugeIndex];
  const gaugeWeekTotal = weekDaily.reduce((sum, row) => sum + row.revenue, 0);

  // 7. Sankey: sumber dana → total dana masuk → alokasi (HPP, beban, laba).
  const flow = useMemo(() => {
    let cost = 0;
    rangeTx.forEach((tx) => {
      cost +=
        typeof tx.costTotal === 'number'
          ? tx.costTotal
          : tx.items.reduce((sum, item) => sum + (item.cost ?? 0) * item.qty, 0);
    });
    const manualIncome = rangeEntries
      .filter((entry) => entry.type === 'income')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const expense = rangeEntries
      .filter((entry) => entry.type === 'expense')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const total = summary.sales + manualIncome;
    const hpp = Math.max(0, Math.min(cost, total));
    const spend = Math.max(0, Math.min(expense, total - hpp));
    return {
      sources: [
        { name: 'Tunai', value: methods.rows[0].value, color: '#0f766e' },
        { name: 'QRIS', value: methods.rows[1].value, color: '#a84e1c' },
        { name: 'Transfer', value: methods.rows[2].value, color: '#7c3aed' },
        { name: 'Pemasukan lain', value: manualIncome, color: '#2563eb' },
      ].filter((item) => item.value > 0),
      middle: { name: 'Total dana masuk', value: total, color: '#334155' },
      targets: [
        { name: 'HPP', value: hpp, color: '#b45309' },
        { name: 'Beban usaha', value: spend, color: '#dc2626' },
        { name: 'Laba bersih', value: Math.max(0, total - hpp - spend), color: '#0f766e' },
      ].filter((item) => item.value > 0),
      total,
      manualIncome,
      expense,
      hpp,
      spend,
      expenseCapped: expense > spend,
    };
  }, [rangeTx, rangeEntries, summary.sales, methods.rows]);

  const barData = weekly.map((row) => ({ label: shortDate(row.from), value: row.revenue }));
  const lineLabels = daily.map((row) => row.label);
  const lineSeries = [
    { name: 'Omzet', color: 'var(--brand)', values: daily.map((row) => row.revenue) },
    { name: 'Laba kotor', color: 'var(--green)', values: daily.map((row) => row.profit) },
  ];
  const diffLabels = weekly.map((row) => shortDate(row.from));
  const diffTotalRevenue = weekly.reduce((sum, row) => sum + row.revenue, 0);
  const diffTotalProfit = weekly.reduce((sum, row) => sum + row.profit, 0);

  // Bahan naskah suara: angka yang sama persis dengan chart dan tabel di layar.
  const speechInput: SpeechInput = {
    rangeLabel: range.label.replace(/\s*[–—-]\s*/g, ' sampai '),
    txCount: rangeTx.length,
    summary: {
      sales: summary.sales,
      cogs: summary.cogs,
      grossProfit: summary.grossProfit,
      manualIncome: summary.manualIncome,
      expense: summary.expense,
      netProfit: summary.netProfit,
      incomeCount: rangeEntries.filter((entry) => entry.type === 'income').length,
      expenseCount: rangeEntries.filter((entry) => entry.type === 'expense').length,
    },
    weekly: weekly.map((row) => ({
      label: row.label,
      count: row.count,
      revenue: row.revenue,
      profit: row.profit,
    })),
    daily: daily.map((row) => ({
      label: row.label,
      count: row.count,
      revenue: row.revenue,
      profit: row.profit,
    })),
    methods: {
      total: methods.total,
      rows: methods.rows.map((row) => ({ label: row.label, count: row.count, value: row.value })),
      activeIndex: pieIndex,
    },
    categories: {
      rows: categories.map((row) => ({ category: row.category, qty: row.qty, revenue: row.revenue })),
      total: categoryTotal,
      activeIndex: radialIndex,
    },
    radar: radarAxes.map((axis, index) => ({
      label: axis.label,
      count: radarDays[index]?.count ?? 0,
      revenue: radarDays[index]?.revenue ?? 0,
    })),
    gauge: {
      rows: weekDaily.map((row) => ({
        weekday: row.weekday,
        date: row.date,
        count: row.count,
        revenue: row.revenue,
        isToday: row.isToday,
      })),
      activeIndex: gaugeIndex,
      weekTotal: gaugeWeekTotal,
    },
    flow: {
      sources: flow.sources.map((row) => ({ name: row.name, value: row.value })),
      targets: flow.targets.map((row) => ({ name: row.name, value: row.value })),
      total: flow.total,
      manualIncome: flow.manualIncome,
      expense: flow.expense,
      hpp: flow.hpp,
      spend: flow.spend,
      expenseCapped: flow.expenseCapped,
    },
  };

  const summarySpeech = bookkeepingSummarySpeech(speechInput);
  summarySpeechRef.current = summarySpeech;

  // Bacakan ringkasan otomatis saat halaman dibuka dan saat rentang hari diganti.
  useEffect(() => {
    if (!autoSpeakRef.current || !voiceEnabledRef.current) return;
    if (autoSpeakTimer.current !== null) window.clearTimeout(autoSpeakTimer.current);
    autoSpeakTimer.current = window.setTimeout(() => {
      autoSpeakTimer.current = null;
      if (autoSpeakRef.current && voiceEnabledRef.current) {
        announce(summarySpeechRef.current, { force: true });
      }
    }, 400);
    return () => {
      if (autoSpeakTimer.current !== null) {
        window.clearTimeout(autoSpeakTimer.current);
        autoSpeakTimer.current = null;
      }
    };
  }, [days]);

  /** Susun laporan PDF: snapshot semua chart + penjelasan + tabel data live. */
  async function exportReport(kind: 'pdf' | 'share' | 'print') {
    if (pdfBusy) return;
    const root = rootRef.current;
    if (!root) return;
    setPdfBusy(kind);
    setPdfNote(null);
    try {
      const visuals = Array.from(root.querySelectorAll<HTMLElement>('.bookkeeping-card .bookkeeping-visual'));
      const images = [];
      for (const visual of visuals) images.push(await captureChartImage(visual));
      const generatedAt = new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' });
      const data = collectBookkeepingReport(root, images, settings.name, generatedAt);
      const chartCount = data.sections.filter((section) => section.image).length;
      if (kind === 'print') {
        await printBookkeepingReport(settings, data);
        setPdfNote({
          tone: 'ok',
          text: `Laporan Pembukuan dikirim ke dialog cetak browser — ${chartCount} chart 3D, penjelasan, dan data live rentang ${range.label}.`,
        });
      } else if (kind === 'pdf') {
        const file = downloadBookkeepingPdf(settings, data);
        setPdfNote({
          tone: 'ok',
          text: `PDF ${file} diunduh — ${chartCount} chart 3D, penjelasan, dan data live rentang ${range.label}.`,
        });
      } else {
        const outcome = await shareBookkeepingPdf(settings, data);
        setPdfNote(
          outcome === 'shared'
            ? { tone: 'ok', text: 'Laporan PDF Pembukuan dibagikan lewat menu bagikan perangkat.' }
            : outcome === 'cancelled'
              ? { tone: 'ok', text: 'Berbagi dibatalkan. Laporan PDF belum dikirim.' }
              : outcome === 'downloaded'
                ? { tone: 'ok', text: 'Perangkat ini tidak mendukung bagikan file. PDF diunduh dan teks ringkasan disalin sebagai cadangan.' }
                : { tone: 'err', text: 'Laporan PDF gagal dibagikan. Coba tombol Ekspor PDF.' },
        );
      }
    } catch (error) {
      setPdfNote({
        tone: 'err',
        text:
          (error as Error).message ||
          (kind === 'print'
            ? 'Laporan Pembukuan gagal dicetak. Coba lagi atau pakai Ekspor PDF.'
            : 'Laporan PDF Pembukuan gagal dibuat. Coba lagi.'),
      });
    } finally {
      setPdfBusy('');
    }
  }

  return (
    <div className="page-stack bookkeeping" ref={rootRef}>
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Pembukuan 3D Live</div>
            <div className="page-sub">
              Semua chart 3D (batang, garis, area selisih, pie, radial, radar, gauge, sankey) dalam satu
              halaman, lengkap dengan penjelasan dan data live. Klik chart mana pun untuk membuka versi 3D.
              Tekan tombol Bacakan pada tiap chart untuk mendengar penjelasan beserta angka live-nya.
              Aktifkan Bacakan otomatis agar ringkasan dibacakan saat halaman dibuka atau rentang hari diganti.
            </div>
          </div>
          <span className="live-pill">
            <span className="live-dot" /> Live
          </span>
        </div>
        <div className="card-body">
          <div className="top-toolbar">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip ${days === option.value ? 'active' : ''}`}
                onClick={() => setDays(option.value)}
              >
                {option.label}
              </button>
            ))}
            <span className="badge badge-blue">
              {range.label} • {rangeTx.length} transaksi
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoSpeak}
              aria-label="Bacakan penjelasan pembukuan otomatis"
              className={`giveaway-switch bookkeeping-auto-speak ${autoSpeak ? 'on' : ''}`}
              onClick={() => setAutoSpeak(!autoSpeak)}
              title={
                !settings.voiceEnabled
                  ? 'Suara sedang nonaktif di Pengaturan → Suara & Animasi. Opsi ini tetap tersimpan.'
                  : 'Saat aktif, ringkasan pembukuan dibacakan otomatis ketika halaman dibuka dan ketika rentang hari diganti.'
              }
            >
              <span className="giveaway-knob" />
              Bacakan otomatis{autoSpeak ? (settings.voiceEnabled ? ' • Aktif' : ' • Suara mati') : ' • Nonaktif'}
            </button>
            <div className="bookkeeping-export">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => announce(summarySpeech, { force: true })}
                disabled={!settings.voiceEnabled}
                title={
                  settings.voiceEnabled
                    ? 'Bacakan ringkasan pembukuan dengan angka live'
                    : 'Suara nonaktif. Aktifkan di Pengaturan → Suara & Animasi.'
                }
              >
                <Icon name="megaphone" size={14} /> Bacakan ringkasan
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm motion-action motion-download"
                onClick={() => void exportReport('pdf')}
                disabled={pdfBusy !== ''}
                title="Unduh semua chart 3D, penjelasan, dan data live sebagai laporan PDF"
              >
                <Icon name="download" size={14} /> {pdfBusy === 'pdf' ? 'Menyiapkan…' : 'Ekspor PDF'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm motion-action motion-download"
                onClick={() => void exportReport('print')}
                disabled={pdfBusy !== ''}
                title="Cetak laporan Pembukuan langsung lewat dialog cetak browser dengan isi yang sama seperti PDF"
              >
                <Icon name="receipt" size={14} /> {pdfBusy === 'print' ? 'Menyiapkan…' : 'Cetak'}
              </button>
              <button
                type="button"
                className="btn btn-soft btn-sm motion-action motion-share"
                onClick={() => void exportReport('share')}
                disabled={pdfBusy !== ''}
                title="Bagikan laporan PDF Pembukuan lewat menu bagikan perangkat"
              >
                <Icon name="share" size={14} /> {pdfBusy === 'share' ? 'Menyiapkan…' : 'Bagikan'}
              </button>
            </div>
          </div>
          {pdfNote && (
            <div className={`alert ${pdfNote.tone === 'ok' ? 'alert-success' : 'alert-danger'}`}>
              <Icon name={pdfNote.tone === 'ok' ? 'check' : 'alert'} size={16} /> {pdfNote.text}
            </div>
          )}

          <div className="dash-grid">
            <div className="dash-tile">
              <span>Omzet</span>
              <strong>{rupiah(summary.sales)}</strong>
              <small>{rangeTx.length} transaksi</small>
            </div>
            <div className="dash-tile">
              <span>HPP</span>
              <strong className="text-amber">-{rupiah(summary.cogs)}</strong>
              <small>harga pokok terjual</small>
            </div>
            <div className="dash-tile">
              <span>Laba kotor</span>
              <strong className={summary.grossProfit < 0 ? 'text-amber' : 'text-green'}>
                {rupiah(summary.grossProfit)}
              </strong>
              <small>omzet setelah HPP</small>
            </div>
            <div className="dash-tile">
              <span>Pemasukan lain</span>
              <strong className="text-green">+{rupiah(summary.manualIncome)}</strong>
              <small>{rangeEntries.filter((entry) => entry.type === 'income').length} catatan</small>
            </div>
            <div className="dash-tile">
              <span>Pengeluaran</span>
              <strong className="text-amber">-{rupiah(summary.expense)}</strong>
              <small>{rangeEntries.filter((entry) => entry.type === 'expense').length} catatan</small>
            </div>
            <div className="dash-tile">
              <span>Laba bersih</span>
              <strong className={summary.netProfit < 0 ? 'text-amber' : 'text-green'}>
                {rupiah(summary.netProfit)}
              </strong>
              <small>laba kotor + pemasukan − beban</small>
            </div>
          </div>
          <div className="hint-box">
            Angka dihitung ulang otomatis setiap ada transaksi atau catatan keuangan baru. Rentang aktif:{' '}
            {range.label}. {weekly.length} minggu • {daily.length} hari data.
          </div>
        </div>
      </section>

      <ChartCard
        title="Omzet per Minggu"
        dataSpeech={chartDataSpeech('bar', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Batang 3D"
        description="Batang tinggi menunjukkan omzet mingguan."
        explanation="Setiap batang mewakili satu minggu kalender. Makin tinggi batang, makin besar omzet minggu itu. Angka di atas batang dan tabel di samping menunjukkan nominal dan jumlah transaksinya."
        chart={
          <BarChart
            data={barData}
            format={compactRupiah}
            ariaLabel="Chart batang omzet per minggu"
            animate={animate}
          />
        }
      >
        <div className="table-wrap bookkeeping-data">
          <table className="table">
            <thead>
              <tr>
                <th>Minggu</th>
                <th className="num">Trx</th>
                <th className="num">Omzet</th>
                <th className="num">Laba kotor</th>
              </tr>
            </thead>
            <tbody>
              {weekly.map((row) => (
                <tr key={row.from}>
                  <td>{row.label}</td>
                  <td className="num mono">{row.count}</td>
                  <td className="num mono">{rupiah(row.revenue)}</td>
                  <td className="num mono">{rupiah(row.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Omzet & Laba Kotor per Hari"
        dataSpeech={chartDataSpeech('line', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Garis 3D"
        description="Kurva halus omzet dan laba kotor harian dalam rentang aktif."
        explanation="Garis oranye adalah omzet harian, garis hijau adalah laba kotor harian. Titik yang lebih tinggi berarti nilai hari itu lebih besar. Arah kurva menunjukkan naik atau turunnya penjualan dari hari ke hari."
        chart={
          <SmoothLineChart
            labels={lineLabels}
            series={lineSeries}
            format={compactRupiah}
            height={210}
            ariaLabel="Chart garis omzet dan laba kotor per hari"
            animate={animate}
          />
        }
      >
        <div className="table-wrap bookkeeping-data">
          <table className="table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th className="num">Trx</th>
                <th className="num">Omzet</th>
                <th className="num">Laba kotor</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td className="num mono">{row.count}</td>
                  <td className="num mono">{rupiah(row.revenue)}</td>
                  <td className="num mono">{rupiah(row.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Selisih Omzet vs Laba Kotor"
        dataSpeech={chartDataSpeech('diff', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Area Selisih 3D"
        description="Dua kurva mingguan dengan area di antaranya diarsir sesuai arah selisih."
        explanation="Garis atas adalah omzet, garis bawah adalah laba kotor. Area di antara kedua garis adalah selisih (terutama HPP). Hijau muda berarti omzet di atas laba, oranye muda berarti laba di atas omzet."
        chart={
          <DifferenceSplineChart
            labels={diffLabels}
            upper={{ name: 'Omzet', color: 'var(--brand)', values: weekly.map((row) => row.revenue) }}
            lower={{ name: 'Laba kotor', color: 'var(--green)', values: weekly.map((row) => row.profit) }}
            format={compactRupiah}
            height={220}
            ariaLabel="Chart area selisih omzet dan laba kotor per minggu"
            animate={animate}
          />
        }
      >
        <div className="table-wrap bookkeeping-data">
          <table className="table">
            <thead>
              <tr>
                <th>Minggu</th>
                <th className="num">Omzet</th>
                <th className="num">Laba kotor</th>
                <th className="num">Selisih</th>
              </tr>
            </thead>
            <tbody>
              {weekly.map((row) => (
                <tr key={row.from}>
                  <td>{row.label}</td>
                  <td className="num mono">{rupiah(row.revenue)}</td>
                  <td className="num mono">{rupiah(row.profit)}</td>
                  <td className="num mono">{rupiah(row.revenue - row.profit)}</td>
                </tr>
              ))}
              <tr className="bookkeeping-total-row">
                <td>Total</td>
                <td className="num mono">{rupiah(diffTotalRevenue)}</td>
                <td className="num mono">{rupiah(diffTotalProfit)}</td>
                <td className="num mono">{rupiah(diffTotalRevenue - diffTotalProfit)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Komposisi Metode Pembayaran"
        dataSpeech={chartDataSpeech('pie', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Pie 3D"
        description="Porsi tunai, QRIS, dan transfer terhadap omzet periode."
        explanation="Setiap potongan donat mewakili satu metode pembayaran. Potongan yang lebih tebal dan ditunjuk jarum adalah metode aktif. Label di tengah menunjukkan porsi metode aktif terhadap total omzet."
        chart={
          methods.total > 0 ? (
            <PieChart
              slices={pieSlices}
              activeIndex={pieIndex}
              onActiveChange={setPieActive}
              animate={animate}
              size={210}
              title="Komposisi metode pembayaran"
              format={rupiah}
            />
          ) : (
            <div className="empty small">
              <div className="empty-icon">
                <Icon name="chart" size={22} />
              </div>
              <strong>Belum ada transaksi</strong>
              <p>Pilih rentang lain atau catat transaksi di Kasir agar chart pie terisi.</p>
            </div>
          )
        }
      >
        <div className="table-wrap bookkeeping-data">
          <table className="table">
            <thead>
              <tr>
                <th>Metode</th>
                <th className="num">Trx</th>
                <th className="num">Nominal</th>
                <th className="num">Porsi</th>
              </tr>
            </thead>
            <tbody>
              {methods.rows.map((row, index) => (
                <tr
                  key={row.key}
                  className={`bookkeeping-click${index === pieIndex ? ' active' : ''}`}
                  onClick={() => setPieActive(index)}
                >
                  <td>
                    <span className="bookkeeping-dot" style={{ background: row.color }} /> {row.label}
                  </td>
                  <td className="num mono">{row.count}</td>
                  <td className="num mono">{rupiah(row.value)}</td>
                  <td className="num mono">{shareText(row.value, methods.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Porsi Omzet per Kategori"
        dataSpeech={chartDataSpeech('radial', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Radial 3D"
        description="Cincin konsentris: kategori terbesar di cincin terluar."
        explanation="Setiap cincin mewakili satu kategori produk, diurutkan dari omzet terbesar di cincin terluar. Busur yang makin panjang berarti porsi kategori itu makin besar. Arahkan kursor atau klik baris tabel untuk menyorot cincinnya."
        chart={
          radialSlices.length > 0 ? (
            <RadialChart
              slices={radialSlices}
              activeIndex={radialIndex}
              onActiveChange={setRadialActive}
              animate={animate}
              size={250}
              title="Porsi omzet per kategori"
              format={rupiah}
            />
          ) : (
            <div className="empty small">
              <div className="empty-icon">
                <Icon name="box" size={22} />
              </div>
              <strong>Belum ada penjualan produk</strong>
              <p>Data kategori muncul setelah ada transaksi berisi produk pada rentang ini.</p>
            </div>
          )
        }
      >
        <div className="table-wrap bookkeeping-data">
          <table className="table">
            <thead>
              <tr>
                <th>Kategori</th>
                <th className="num">Item</th>
                <th className="num">Omzet</th>
                <th className="num">Porsi</th>
              </tr>
            </thead>
            <tbody>
              {categories.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    Belum ada data kategori.
                  </td>
                </tr>
              ) : (
                categories.map((row, index) => (
                  <tr
                    key={row.category}
                    className={`bookkeeping-click${index === radialIndex ? ' active' : ''}`}
                    onClick={() => setRadialActive(index)}
                  >
                    <td>
                      <span
                        className="bookkeeping-dot"
                        style={{ background: CATEGORY_COLORS[index % CATEGORY_COLORS.length] }}
                      />{' '}
                      {row.category}
                    </td>
                    <td className="num mono">{Math.round(row.qty)}</td>
                    <td className="num mono">{rupiah(row.revenue)}</td>
                    <td className="num mono">{shareText(row.revenue, categoryTotal)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Pola Omzet 7 Hari Terakhir"
        dataSpeech={chartDataSpeech('radar', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Radar 3D"
        description="Tujuh sumbu hari dengan bidang radar yang bergerak halus."
        explanation="Setiap sumbu mewakili satu hari. Titik yang makin jauh dari pusat berarti omzet hari itu makin besar. Bidang berwarna menghubungkan semua nilai; sapuan dan titik berdenyut menunjukkan data live."
        chart={<RadarChart axes={radarAxes} title="Radar omzet 7 hari terakhir" format={rupiah} animate={animate} />}
      >
        <div className="table-wrap bookkeeping-data">
          <table className="table">
            <thead>
              <tr>
                <th>Hari</th>
                <th className="num">Trx</th>
                <th className="num">Omzet</th>
              </tr>
            </thead>
            <tbody>
              {radarDays.map((row, index) => (
                <tr key={row.key}>
                  <td>
                    <span
                      className="bookkeeping-dot"
                      style={{ background: DAY_COLORS[index % DAY_COLORS.length] }}
                    />{' '}
                    {radarAxes[index]?.label}
                  </td>
                  <td className="num mono">{row.count}</td>
                  <td className="num mono">{rupiah(row.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Omzet Harian Minggu Ini"
        dataSpeech={chartDataSpeech('gauge', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Gauge 3D"
        description="Busur gauge dengan jarum penunjuk hari aktif."
        explanation="Tiap kelompok tick mewakili satu hari Senin–Minggu. Makin banyak tick yang terisi, makin besar omzet hari itu dibanding hari tertinggi. Jarum dan angka di tengah mengikuti hari yang dipilih di tabel."
        chart={
          <HalfPieGauge
            slices={gaugeSlices}
            activeIndex={gaugeIndex}
            onActiveChange={setGaugeActive}
            caption={`Omzet minggu ini • ${rupiah(gaugeWeekTotal)}`}
            value={compactRupiah(gaugeRow?.revenue ?? 0)}
            ariaLabel="Gauge omzet harian minggu ini"
            animate={animate}
            format={rupiah}
          />
        }
      >
        <div className="table-wrap bookkeeping-data">
          <table className="table">
            <thead>
              <tr>
                <th>Hari</th>
                <th className="num">Trx</th>
                <th className="num">Omzet</th>
              </tr>
            </thead>
            <tbody>
              {weekDaily.map((row, index) => (
                <tr
                  key={row.key}
                  className={`bookkeeping-click${index === gaugeIndex ? ' active' : ''}`}
                  onClick={() => setGaugeActive(index)}
                >
                  <td>
                    <span
                      className="bookkeeping-dot"
                      style={{ background: DAY_COLORS[index % DAY_COLORS.length] }}
                    />{' '}
                    {row.weekday} {row.date}
                    {row.isToday ? ' • hari ini' : ''}
                  </td>
                  <td className="num mono">{row.count}</td>
                  <td className="num mono">{rupiah(row.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Aliran Dana Pembukuan"
        dataSpeech={chartDataSpeech('sankey', speechInput)}
        voiceEnabled={settings.voiceEnabled}
        kindLabel="Sankey 3D"
        description="Sumber dana masuk → total dana → alokasi HPP, beban, dan laba."
        explanation="Pita kiri adalah sumber dana (metode bayar dan pemasukan lain). Pita tengah adalah total dana masuk. Pita kanan adalah alokasinya: HPP, beban usaha, dan laba bersih. Makin tebal pita, makin besar nominalnya."
        chart={
          flow.total > 0 && flow.targets.length > 0 ? (
            <SankeyChart
              sources={flow.sources}
              middle={flow.middle}
              targets={flow.targets}
              format={compactRupiah}
              animate={animate}
              ariaLabel="Diagram Sankey aliran dana pembukuan"
            />
          ) : (
            <div className="empty small">
              <div className="empty-icon">
                <Icon name="wallet" size={22} />
              </div>
              <strong>Belum ada dana masuk</strong>
              <p>Aliran dana muncul setelah ada transaksi atau pemasukan pada rentang ini.</p>
            </div>
          )
        }
      >
        {flow.expenseCapped && (
          <div className="hint-box" style={{ marginBottom: 8 }}>
            Pengeluaran tercatat {rupiah(flow.expense)} lebih besar dari dana tersisa, jadi pita beban
            dipotong agar diagram tetap seimbang.
          </div>
        )}
        <div className="bookkeeping-flow-tables">
          <div className="table-wrap bookkeeping-data">
            <table className="table">
              <thead>
                <tr>
                  <th>Sumber dana</th>
                  <th className="num">Nominal</th>
                  <th className="num">Porsi</th>
                </tr>
              </thead>
              <tbody>
                {flow.sources.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="muted">
                      Belum ada sumber dana.
                    </td>
                  </tr>
                ) : (
                  flow.sources.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <span className="bookkeeping-dot" style={{ background: row.color }} /> {row.name}
                      </td>
                      <td className="num mono">{rupiah(row.value)}</td>
                      <td className="num mono">{shareText(row.value, flow.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="table-wrap bookkeeping-data">
            <table className="table">
              <thead>
                <tr>
                  <th>Alokasi</th>
                  <th className="num">Nominal</th>
                  <th className="num">Porsi</th>
                </tr>
              </thead>
              <tbody>
                {flow.targets.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="muted">
                      Belum ada alokasi.
                    </td>
                  </tr>
                ) : (
                  flow.targets.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <span className="bookkeeping-dot" style={{ background: row.color }} /> {row.name}
                      </td>
                      <td className="num mono">{rupiah(row.value)}</td>
                      <td className="num mono">{shareText(row.value, flow.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="hint-box" style={{ marginTop: 8 }}>
          Total dana masuk {rupiah(flow.total)} = omzet {rupiah(summary.sales)} + pemasukan lain{' '}
          {rupiah(flow.manualIncome)}. Laba bersih menurut pembukuan {rupiah(summary.netProfit)}.
        </div>
      </ChartCard>
    </div>
  );
}
