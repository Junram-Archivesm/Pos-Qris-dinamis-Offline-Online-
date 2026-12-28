/**
 * Naskah suara halaman Pembukuan.
 *
 * Setiap chart punya penjelasan tetap di layar. Fungsi di sini menambahkan
 * ringkasan data live yang dihitung dari angka yang sedang tampil, jadi suara
 * selalu menyebut nominal yang sama dengan chart dan tabel (data matching).
 * Angka diucapkan sebagai "125.000 rupiah" dan persen memakai koma desimal.
 */

export type SpeechKey = 'bar' | 'line' | 'diff' | 'pie' | 'radial' | 'radar' | 'gauge' | 'sankey' | 'summary';

export type SpeechInput = {
  rangeLabel: string;
  txCount: number;
  summary: {
    sales: number;
    cogs: number;
    grossProfit: number;
    manualIncome: number;
    expense: number;
    netProfit: number;
    incomeCount: number;
    expenseCount: number;
  };
  weekly: { label: string; count: number; revenue: number; profit: number }[];
  daily: { label: string; count: number; revenue: number; profit: number }[];
  methods: {
    total: number;
    rows: { label: string; count: number; value: number }[];
    activeIndex: number;
  };
  categories: {
    rows: { category: string; qty: number; revenue: number }[];
    total: number;
    activeIndex: number;
  };
  radar: { label: string; count: number; revenue: number }[];
  gauge: {
    rows: { weekday: string; date: string; count: number; revenue: number; isToday?: boolean }[];
    activeIndex: number;
    weekTotal: number;
  };
  flow: {
    sources: { name: string; value: number }[];
    targets: { name: string; value: number }[];
    total: number;
    manualIncome: number;
    expense: number;
    hpp: number;
    spend: number;
    expenseCapped: boolean;
  };
};

/** Nominal untuk suara, mis. "155.000 rupiah" atau "minus 10.000 rupiah". */
export function spokenRupiah(value: number): string {
  const rounded = Math.round(Math.abs(value));
  const text = `${new Intl.NumberFormat('id-ID').format(rounded)} rupiah`;
  return value < 0 && rounded > 0 ? `minus ${text}` : text;
}

/** Porsi untuk suara, mis. "38,5 persen". */
export function spokenPercent(part: number, total: number): string {
  if (!(total > 0)) return 'nol persen';
  const value = (Math.max(0, part) / total) * 100;
  return `${value.toFixed(1).replace('.', ',')} persen`;
}

function pickTop<T extends { revenue: number }>(rows: T[]): T | null {
  let best: T | null = null;
  rows.forEach((row) => {
    if (row.revenue > 0 && (!best || row.revenue > best.revenue)) best = row;
  });
  return best;
}

function timeWord(row: { weekday?: string; date?: string }): string {
  return row.weekday && row.date ? `${row.weekday} ${row.date}` : row.weekday ?? row.date ?? '';
}

function barText(input: SpeechInput): string {
  const total = input.weekly.reduce((sum, row) => sum + row.revenue, 0);
  const top = pickTop(input.weekly);
  if (!top || total <= 0) {
    return `Data live: belum ada omzet dalam ${input.weekly.length} minggu terakhir.`;
  }
  return (
    `Data live: rentang ${input.rangeLabel} berisi ${input.txCount} transaksi, total omzet ${input.weekly.length} minggu ` +
    `${spokenRupiah(total)}. Minggu tertinggi ${top.label} dengan omzet ${spokenRupiah(top.revenue)} ` +
    `dan laba kotor ${spokenRupiah(top.profit)}, dari ${top.count} transaksi.`
  );
}

function lineText(input: SpeechInput): string {
  const top = pickTop(input.daily);
  if (!top) return `Data live: belum ada penjualan dalam ${input.daily.length} hari terakhir.`;
  return (
    `Data live: ${input.daily.length} hari dengan total omzet ${spokenRupiah(input.summary.sales)} ` +
    `dan total laba kotor ${spokenRupiah(input.summary.grossProfit)}. Hari tertinggi ${top.label} dengan omzet ` +
    `${spokenRupiah(top.revenue)} dan laba kotor ${spokenRupiah(top.profit)}.`
  );
}

function diffText(input: SpeechInput): string {
  const totalDiff = input.summary.sales - input.summary.grossProfit;
  let widest = input.weekly[0] ?? null;
  input.weekly.forEach((row) => {
    if (!widest || row.revenue - row.profit > widest.revenue - widest.profit) widest = row;
  });
  const base =
    `Data live: total omzet ${spokenRupiah(input.summary.sales)}, total laba kotor ` +
    `${spokenRupiah(input.summary.grossProfit)}, selisih ${spokenRupiah(totalDiff)}.`;
  if (!widest || widest.revenue <= 0) return `${base} Belum ada omzet mingguan untuk dibandingkan.`;
  return (
    `${base} Selisih terbesar pada ${widest.label}, yaitu omzet ${spokenRupiah(widest.revenue)} dikurangi ` +
    `laba kotor ${spokenRupiah(widest.profit)} menjadi ${spokenRupiah(widest.revenue - widest.profit)}.`
  );
}

function pieText(input: SpeechInput): string {
  const total = input.methods.total;
  if (!(total > 0)) return 'Data live: belum ada transaksi pada rentang ini.';
  const parts = input.methods.rows
    .map(
      (row) =>
        `${row.label} ${spokenRupiah(row.value)} atau ${spokenPercent(row.value, total)} dari ${row.count} transaksi`,
    )
    .join(', ');
  const active = input.methods.rows[Math.min(input.methods.activeIndex, Math.max(0, input.methods.rows.length - 1))];
  return (
    `Data live: total omzet ${spokenRupiah(total)}. ${parts}. ` +
    (active ? `Metode aktif ${active.label} dengan porsi ${spokenPercent(active.value, total)}.` : '')
  );
}

function radialText(input: SpeechInput): string {
  const rows = input.categories.rows;
  if (!rows.length) return 'Data live: belum ada penjualan produk pada rentang ini.';
  const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
  const top = sorted[0];
  const second = sorted[1];
  const active = rows[Math.min(input.categories.activeIndex, Math.max(0, rows.length - 1))];
  return (
    `Data live: ${rows.length} kategori dengan total omzet ${spokenRupiah(input.categories.total)}. ` +
    `Kategori terbesar ${top.category} sebesar ${spokenRupiah(top.revenue)} atau ` +
    `${spokenPercent(top.revenue, input.categories.total)}.` +
    (second ? ` Peringkat kedua ${second.category} sebesar ${spokenRupiah(second.revenue)}.` : '') +
    (active ? ` Kategori aktif ${active.category} dengan porsi ${spokenPercent(active.revenue, input.categories.total)}.` : '')
  );
}

function radarText(input: SpeechInput): string {
  const total = input.radar.reduce((sum, row) => sum + row.revenue, 0);
  const top = pickTop(input.radar);
  if (!top || total <= 0) return 'Data live: belum ada omzet dalam 7 hari terakhir.';
  const zeroDays = input.radar.filter((row) => row.revenue <= 0).length;
  return (
    `Data live: total omzet 7 hari terakhir ${spokenRupiah(total)}, puncak pada ${top.label} sebesar ` +
    `${spokenRupiah(top.revenue)}. ` +
    (zeroDays > 0 ? `${zeroDays} hari tanpa omzet.` : 'Semua hari ada omzet.')
  );
}

function gaugeText(input: SpeechInput): string {
  const active = input.gauge.rows[Math.min(input.gauge.activeIndex, Math.max(0, input.gauge.rows.length - 1))];
  const top = pickTop(input.gauge.rows);
  if (!active) return 'Data live: belum ada data omzet minggu ini.';
  return (
    `Data live: hari aktif ${timeWord(active)} dengan omzet ${spokenRupiah(active.revenue)} dari ${active.count} transaksi. ` +
    `Total omzet minggu ini ${spokenRupiah(input.gauge.weekTotal)}.` +
    (top ? ` Hari tertinggi ${timeWord(top)} sebesar ${spokenRupiah(top.revenue)}.` : ' Belum ada omzet minggu ini.')
  );
}

function sankeyText(input: SpeechInput): string {
  const { flow } = input;
  if (!(flow.total > 0)) return 'Data live: belum ada dana masuk pada rentang ini.';
  const sources = flow.sources
    .map((row) => `${row.name} ${spokenRupiah(row.value)} atau ${spokenPercent(row.value, flow.total)}`)
    .join(', ');
  const targets = flow.targets
    .map((row) => `${row.name} ${spokenRupiah(row.value)} atau ${spokenPercent(row.value, flow.total)}`)
    .join(', ');
  return (
    `Data live: total dana masuk ${spokenRupiah(flow.total)}, dari omzet ${spokenRupiah(input.summary.sales)} ` +
    `dan pemasukan lain ${spokenRupiah(flow.manualIncome)}. Sumber dana: ${sources}. Alokasi: ${targets}.` +
    (flow.expenseCapped
      ? ` Catatan: pengeluaran tercatat ${spokenRupiah(flow.expense)} lebih besar dari dana tersisa, jadi beban usaha dipotong menjadi ${spokenRupiah(flow.spend)}.`
      : '')
  );
}

function summaryText(input: SpeechInput): string {
  const s = input.summary;
  return (
    `Ringkasan pembukuan rentang ${input.rangeLabel}. Terdapat ${input.txCount} transaksi. ` +
    `Omzet ${spokenRupiah(s.sales)}. HPP ${spokenRupiah(s.cogs)}. Laba kotor ${spokenRupiah(s.grossProfit)}. ` +
    `Pemasukan lain ${spokenRupiah(s.manualIncome)} dari ${s.incomeCount} catatan. ` +
    `Pengeluaran ${spokenRupiah(s.expense)} dari ${s.expenseCount} catatan. ` +
    `Laba bersih ${spokenRupiah(s.netProfit)}.`
  );
}

/** Data live yang cocok dengan chart, siap dibacakan setelah penjelasan. */
export function chartDataSpeech(key: Exclude<SpeechKey, 'summary'>, input: SpeechInput): string {
  switch (key) {
    case 'bar':
      return barText(input);
    case 'line':
      return lineText(input);
    case 'diff':
      return diffText(input);
    case 'pie':
      return pieText(input);
    case 'radial':
      return radialText(input);
    case 'radar':
      return radarText(input);
    case 'gauge':
      return gaugeText(input);
    case 'sankey':
      return sankeyText(input);
    default:
      return '';
  }
}

/** Naskah lengkap satu chart: penjelasan layar + data live. */
export function chartSpeech(
  key: Exclude<SpeechKey, 'summary'>,
  explanation: string,
  input: SpeechInput,
): string {
  return `${explanation} ${chartDataSpeech(key, input)}`;
}

/** Naskah tombol "Bacakan ringkasan" pada kartu ringkasan pembukuan. */
export function bookkeepingSummarySpeech(input: SpeechInput): string {
  return summaryText(input);
}
