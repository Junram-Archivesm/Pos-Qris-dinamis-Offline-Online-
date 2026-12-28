/**
 * Ekspor data detail Dashboard Real-Time: spreadsheet (.xlsx) dengan template
 * berdesain dan PDF bermodel modern. Keduanya dirakit sendiri tanpa library
 * tambahan — ZIP + XML untuk Excel, operator PDF langsung untuk dokumen cetak.
 */
import type { Product, StoreSettings, Transaction } from '../types';
import { dateKeyToLabel, formatDateTime, rupiah, todayKey } from './format';
import { transactionProfit } from './finance';
import { paymentLabel } from './payment';
import { isKitchenOrder } from './orders';
import { availableStock } from './catalog';
import { inRange, type CategoryRow, type DailyRow, type DateRange, type WeeklyRow } from './analytics';
import type { ScheduleStats } from './scheduleStats';
import type { ExportLogo } from './exportLogo';

export type DashboardExportData = {
  store: { name: string; tagline: string; address: string; accent: string };
  period: { label: string; from: string; to: string };
  generatedAt: string;
  kpis: { label: string; value: string; note: string }[];
  daily: { label: string; count: number; revenue: number; profit: number; avgTicket: number }[];
  weekly: { label: string; count: number; revenue: number; profit: number; avgTicket: number }[];
  categories: { category: string; qty: number; revenue: number; share: number }[];
  products: { name: string; qty: number; revenue: number; profit: number }[];
  transactions: {
    orderNo: string;
    at: string;
    method: string;
    status: string;
    customer: string;
    cashier: string;
    items: number;
    subtotal: number;
    discount: number;
    tax: number;
    tip: number;
    total: number;
    profit: number;
  }[];
  itemLines: {
    orderNo: string;
    at: string;
    name: string;
    category: string;
    qty: number;
    price: number;
    subtotal: number;
    profit: number;
  }[];
  /** Ringkasan count schedule & count accuracy (pesanan, gaji, WhatsApp, prediksi). */
  schedules: {
    total: number;
    due: number;
    onTime: number;
    accuracy: number | null;
    forecastAccuracy: number | null;
    sources: {
      label: string;
      total: number;
      due: number;
      onTime: number;
      accuracy: number | null;
      note: string;
    }[];
    timeline: { label: string; total: number; due: number; onTime: number; accuracy: number | null }[];
  };
};

const METHOD_LABEL: Record<string, string> = { qris: 'QRIS', cash: 'Tunai' };

/**
 * Tampilan ekspor opsional: warna aksen & latar dari Pengaturan → Tampilan &
 * Warna. Saat tidak aktif, template memakai warna bawaan (netral).
 */
export type DashboardAppearance = { accent: string; background: string };

function methodLabel(method: string): string {
  return METHOD_LABEL[method] ?? method.toUpperCase();
}

function statusLabel(tx: Transaction): string {
  if (tx.paymentStatus === 'unpaid') return 'Piutang';
  const status = tx.orderStatus ?? 'done';
  if (status === 'queued') return 'Antre';
  if (status === 'working') return 'Dimasak';
  if (status === 'ready') return 'Siap';
  return 'Lunas';
}

/** Kumpulkan angka dashboard + detail transaksi untuk kedua format ekspor. */
export function collectDashboardExport(input: {
  settings: Pick<StoreSettings, 'name' | 'tagline' | 'address' | 'accentColor'>;
  transactions: Transaction[];
  products: Product[];
  range: DateRange;
  daily: DailyRow[];
  weekly: WeeklyRow[];
  categories: CategoryRow[];
  schedules: ScheduleStats;
}): DashboardExportData {
  const { settings, transactions, products, range, daily, weekly, categories, schedules } = input;

  const todayTx = transactions.filter((tx) => todayKey(tx.createdAt) === todayKey());
  const todayRevenue = todayTx.reduce((sum, tx) => sum + tx.total, 0);
  const todayProfit = todayTx.reduce((sum, tx) => sum + transactionProfit(tx), 0);
  const todayCash = todayTx
    .filter((tx) => tx.method === 'cash')
    .reduce((sum, tx) => sum + tx.total, 0);
  const todayQris = todayTx
    .filter((tx) => tx.method === 'qris')
    .reduce((sum, tx) => sum + tx.total, 0);
  const todayItems = todayTx.reduce(
    (sum, tx) => sum + tx.items.reduce((qty, item) => qty + item.qty, 0),
    0,
  );
  const kitchenQueue = transactions.filter((tx) => {
    if (!isKitchenOrder(tx)) return false;
    const status = tx.orderStatus ?? 'done';
    return status === 'queued' || status === 'working';
  }).length;
  const unpaid = transactions.filter((tx) => tx.paymentStatus === 'unpaid');
  // Produk digital stoknya tanpa batas, jadi tidak dihitung sebagai stok kritis.
  const lowStock = products.filter((product) => !product.digital && availableStock(product, products) <= 10).length;
  const customersToday = new Set(
    todayTx.map((tx) => tx.customer.trim()).filter((name) => name.length > 0),
  ).size;

  const kpis = [
    {
      label: 'Omzet hari ini',
      value: rupiah(todayRevenue),
      note: `${todayTx.length} transaksi`,
    },
    {
      label: 'Laba kotor hari ini',
      value: rupiah(todayProfit),
      note: 'setelah harga modal',
    },
    {
      label: 'Rata-rata transaksi',
      value: rupiah(todayTx.length ? todayRevenue / todayTx.length : 0),
      note: `${todayItems} item terjual`,
    },
    {
      label: 'Tunai vs QRIS',
      value: `${rupiah(todayCash)} / ${rupiah(todayQris)}`,
      note: 'hari ini',
    },
    { label: 'Antrean dapur', value: `${kitchenQueue}`, note: 'pesanan diproses' },
    {
      label: 'Piutang belum lunas',
      value: rupiah(unpaid.reduce((sum, tx) => sum + tx.total, 0)),
      note: `${unpaid.length} pesanan`,
    },
    { label: 'Stok kritis', value: `${lowStock}`, note: 'stok ≤ 10 unit' },
    {
      label: 'Pelanggan hari ini',
      value: `${customersToday}`,
      note: 'nama pelanggan unik',
    },
  ];

  const categoryOf = new Map(products.map((product) => [product.id, product.category]));
  const inPeriod = transactions.filter((tx) => inRange(tx, range));
  const sorted = [...inPeriod].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const transactionsRows = sorted.map((tx) => ({
    orderNo: tx.orderNo,
    at: formatDateTime(tx.createdAt),
    method: methodLabel(tx.method),
    status: statusLabel(tx),
    customer: tx.customer || '-',
    cashier: tx.cashier || '-',
    items: tx.items.reduce((sum, item) => sum + item.qty, 0),
    subtotal: tx.subtotal,
    discount: tx.discount,
    tax: tx.tax,
    tip: tx.tip ?? 0,
    total: tx.total,
    profit: transactionProfit(tx),
  }));

  /** Laba per item setelah biaya platform dialokasikan proporsional ke omzet item. */
  const itemProfitRows = (tx: Transaction) => {
    const fee = Math.max(0, tx.platformFee ?? 0);
    const base = tx.items.reduce((sum, item) => sum + item.price * item.qty, 0);
    let allocated = 0;
    return tx.items.map((item, index) => {
      const subtotal = item.price * item.qty;
      let share = 0;
      if (fee > 0) {
        if (index === tx.items.length - 1) {
          share = fee - allocated;
        } else if (base > 0) {
          share = Math.round((fee * subtotal) / base);
        } else {
          share = Math.round(fee / tx.items.length);
        }
        allocated += share;
      }
      return { item, subtotal, share, profit: (item.price - (item.cost ?? 0)) * item.qty - share };
    });
  };

  const itemLines = sorted.flatMap((tx) =>
    itemProfitRows(tx).map(({ item, subtotal, profit }) => ({
      orderNo: tx.orderNo,
      at: formatDateTime(tx.createdAt),
      name: item.name,
      category: categoryOf.get(item.productId) || 'Lainnya',
      qty: item.qty,
      price: item.price,
      subtotal,
      profit,
    })),
  );

  const productMap = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
  inPeriod.forEach((tx) =>
    itemProfitRows(tx).forEach(({ item, subtotal, profit }) => {
      const current = productMap.get(item.productId) ?? {
        name: item.name,
        qty: 0,
        revenue: 0,
        profit: 0,
      };
      current.qty += item.qty;
      current.revenue += subtotal;
      current.profit += profit;
      productMap.set(item.productId, current);
    }),
  );

  return {
    store: {
      name: settings.name || 'Kasir Pro',
      tagline: settings.tagline || '',
      address: settings.address || '',
      accent: settings.accentColor || '#a84e1c',
    },
    period: { label: range.label, from: range.from, to: range.to },
    generatedAt: new Date().toISOString(),
    kpis,
    daily: daily.map((row) => ({
      label: `${row.weekday} ${row.date}`,
      count: row.count,
      revenue: row.revenue,
      profit: row.profit,
      avgTicket: row.avgTicket,
    })),
    weekly: weekly.map((row) => ({
      label: row.label,
      count: row.count,
      revenue: row.revenue,
      profit: row.profit,
      avgTicket: row.avgTicket,
    })),
    categories: categories.map((row) => ({
      category: row.category,
      qty: row.qty,
      revenue: row.revenue,
      share: row.share,
    })),
    products: [...productMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 15),
    transactions: transactionsRows,
    itemLines,
    schedules: {
      total: schedules.total,
      due: schedules.due,
      onTime: schedules.onTime,
      accuracy: schedules.accuracy,
      forecastAccuracy: schedules.forecastAccuracy,
      sources: schedules.sources.map((source) => ({
        label: source.label,
        total: source.total,
        due: source.due,
        onTime: source.onTime,
        accuracy: source.accuracy,
        note: source.note,
      })),
      timeline: schedules.timeline.map((point) => ({
        label: point.label,
        total: point.total,
        due: point.due,
        onTime: point.onTime,
        accuracy: point.accuracy,
      })),
    },
  };
}

export function dashboardFileName(data: DashboardExportData, extension: string): string {
  const slug =
    data.store.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'toko';
  return `dashboard-${slug}-${data.generatedAt.slice(0, 10)}.${extension}`;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ============================================================
 *  Spreadsheet (.xlsx) — ZIP + XML
 * ============================================================ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** ZIP tanpa kompresi (method 0) — cukup untuk pembaca .xlsx mana pun. */
function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const now = new Date();
  const dosTime =
    ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate =
    (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

  files.forEach((file) => {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, file.data.length, true);
    localView.setUint32(22, file.data.length, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);
    chunks.push(local, file.data);

    const entry = new Uint8Array(46 + name.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entryView.setUint16(6, 20, true);
    entryView.setUint16(8, 0x0800, true);
    entryView.setUint16(10, 0, true);
    entryView.setUint16(12, dosTime, true);
    entryView.setUint16(14, dosDate, true);
    entryView.setUint32(16, crc, true);
    entryView.setUint32(20, file.data.length, true);
    entryView.setUint32(24, file.data.length, true);
    entryView.setUint16(28, name.length, true);
    entryView.setUint32(42, offset, true);
    entry.set(name, 46);
    central.push(entry);

    offset += local.length + file.data.length;
  });

  const centralSize = central.reduce((sum, entry) => sum + entry.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);

  const all = [...chunks, ...central, end];
  const total = all.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(total);
  let position = 0;
  all.forEach((chunk) => {
    output.set(chunk, position);
    position += chunk.length;
  });
  return output;
}

function xmlEscape(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(index: number): string {
  let value = index + 1;
  let out = '';
  while (value > 0) {
    const rest = (value - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    value = Math.floor((value - 1) / 26);
  }
  return out;
}

type XCell = { v: string | number; s: number };
type XRow = { cells: (XCell | null)[]; height?: number };
type XSheet = {
  name: string;
  rows: XRow[];
  merges: string[];
  widths: number[];
  freezeRows?: number;
  filter?: string;
  /** Sematkan drawing (logo + watermark) ke lembar ini. */
  drawing?: boolean;
  /** Rentang data untuk grafik batang yang disematkan di lembar ini. */
  chart?: {
    dailyHead: number;
    dailyCount: number;
    weekHead: number;
    weekCount: number;
    schedHead?: number;
    schedCount?: number;
  };
};

/** Indeks gaya sel di styles.xml. */
const ST = {
  default: 0,
  title: 1,
  subtitle: 2,
  section: 3,
  head: 4,
  text: 5,
  textZ: 6,
  money: 7,
  moneyZ: 8,
  count: 9,
  countZ: 10,
  moneyTotal: 11,
  labelTotal: 12,
  muted: 13,
  center: 14,
  kpiLabel: 15,
  kpiValue: 16,
  percent: 17,
  countTotal: 18,
} as const;

function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return [168, 78, 28];
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mixHex(hex: string, target: [number, number, number], ratio: number): string {
  const [r, g, b] = hexToRgb(hex);
  const channel = (from: number, to: number) =>
    Math.round(from + (to - from) * ratio)
      .toString(16)
      .padStart(2, '0');
  return `${channel(r, target[0])}${channel(g, target[1])}${channel(b, target[2])}`.toUpperCase();
}

function sheetXml(sheet: XSheet): string {
  const rows = sheet.rows
    .map((row, rowIndex) => {
      const cells = row.cells
        .map((cell, colIndex) => {
          if (!cell) return '';
          const ref = `${colLetter(colIndex)}${rowIndex + 1}`;
          if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
            return `<c r="${ref}" s="${cell.s}"><v>${cell.v}</v></c>`;
          }
          const text = String(cell.v);
          // Sel kosong tetap ditulis agar garis & latar gabungan sel tampil penuh.
          if (!text) return `<c r="${ref}" s="${cell.s}"/>`;
          return `<c r="${ref}" s="${cell.s}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(
            text,
          )}</t></is></c>`;
        })
        .join('');
      const height = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      return `<row r="${rowIndex + 1}"${height}>${cells}</row>`;
    })
    .join('');

  const cols = sheet.widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
    )
    .join('');

  const lastCol = colLetter(sheet.widths.length - 1);
  const pane = sheet.freezeRows
    ? `<pane ySplit="${sheet.freezeRows}" topLeftCell="A${sheet.freezeRows + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${
        sheet.freezeRows + 1
      }" sqref="A${sheet.freezeRows + 1}"/>`
    : '';
  const filter = sheet.filter ? `<autoFilter ref="${sheet.filter}"/>` : '';
  const merges = sheet.merges.length
    ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
        .map((ref) => `<mergeCell ref="${ref}"/>`)
        .join('')}</mergeCells>`
    : '';

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<dimension ref="A1:${lastCol}${Math.max(1, sheet.rows.length)}"/>` +
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="18"/>' +
    `<cols>${cols}</cols>` +
    `<sheetData>${rows}</sheetData>` +
    filter +
    merges +
    '<pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.25" footer="0.25"/>' +
    '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0" paperSize="9"/>' +
    // Skema worksheet menaruh <drawing> setelah pageSetup.
    (sheet.drawing || sheet.chart ? '<drawing r:id="rId1"/>' : '') +
    '</worksheet>'
  );
}

function stylesXml(accentHex: string, backgroundHex?: string): string {
  const accentColor = accentHex.replace('#', '').toUpperCase();
  const darkColor = mixHex(accentHex, [15, 23, 42], 0.55);
  const softColor = mixHex(accentHex, [255, 255, 255], 0.88);
  // Latar kertas dari Tampilan & Warna dipudarkan supaya sel tetap terbaca.
  const sheetBg = backgroundHex ? mixHex(backgroundHex, [255, 255, 255], 0.72) : null;
  const bandBg = sheetBg ? mixHex(backgroundHex as string, [255, 255, 255], 0.62) : 'F6F7F9';
  const ink = '1F2937';

  const fonts = [
    '<font><sz val="11"/><color rgb="FF1F2937"/><name val="Calibri"/><family val="2"/></font>',
    '<font><b/><sz val="17"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>',
    '<font><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>',
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>`,
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    `<font><sz val="10"/><color rgb="FF${ink}"/><name val="Calibri"/></font>`,
    `<font><b/><sz val="10"/><color rgb="FF111827"/><name val="Calibri"/></font>`,
    '<font><sz val="9"/><color rgb="FF6B7280"/><name val="Calibri"/></font>',
    '<font><b/><sz val="9"/><color rgb="FF4B5563"/><name val="Calibri"/></font>',
    `<font><b/><sz val="12"/><color rgb="FF${ink}"/><name val="Calibri"/></font>`,
  ].join('');

  // Urutan fill wajib: 0 = none, 1 = gray125. Kalau ditukar, Excel menganggap
  // styles.xml rusak dan warna/latar sel bisa hilang saat file dibuka.
  const fillAccent = 3;
  const fillDark = 4;
  const fillSoft = 5;
  const fillBand = 6;
  const fillPaper = sheetBg ? 2 : 0;
  const solidFill = (hex: string) =>
    `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex}"/><bgColor indexed="64"/></patternFill></fill>`;
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    sheetBg ? solidFill(sheetBg) : '<fill><patternFill patternType="none"/></fill>',
    solidFill(accentColor),
    solidFill(darkColor),
    solidFill(softColor),
    solidFill(bandBg),
  ].join('');

  const borders =
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color rgb="FFDDE2E8"/></left><right style="thin"><color rgb="FFDDE2E8"/></right>' +
    '<top style="thin"><color rgb="FFDDE2E8"/></top><bottom style="thin"><color rgb="FFDDE2E8"/></bottom><diagonal/></border>';

  const center = 'horizontal="center" vertical="center"';
  const left = 'horizontal="left" vertical="center"';
  const right = 'horizontal="right" vertical="center"';
  const wrapCenter = 'horizontal="center" vertical="center" wrapText="1"';

  const xfs = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    `<xf numFmtId="0" fontId="1" fillId="${fillAccent}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment ${center}/></xf>`,
    `<xf numFmtId="0" fontId="2" fillId="${fillAccent}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment ${center}/></xf>`,
    `<xf numFmtId="0" fontId="3" fillId="${fillDark}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment ${left} indent="1"/></xf>`,
    `<xf numFmtId="0" fontId="4" fillId="${fillAccent}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${wrapCenter}/></xf>`,
    `<xf numFmtId="0" fontId="5" fillId="${fillPaper}" borderId="1" xfId="0" applyFont="1" applyFill="${sheetBg ? 1 : 0}" applyBorder="1" applyAlignment="1"><alignment ${left}/></xf>`,
    `<xf numFmtId="0" fontId="5" fillId="${fillBand}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${left}/></xf>`,
    `<xf numFmtId="164" fontId="5" fillId="${fillPaper}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="${sheetBg ? 1 : 0}" applyBorder="1" applyAlignment="1"><alignment ${right}/></xf>`,
    `<xf numFmtId="164" fontId="5" fillId="${fillBand}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${right}/></xf>`,
    `<xf numFmtId="3" fontId="5" fillId="${fillPaper}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="${sheetBg ? 1 : 0}" applyBorder="1" applyAlignment="1"><alignment ${right}/></xf>`,
    `<xf numFmtId="3" fontId="5" fillId="${fillBand}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${right}/></xf>`,
    `<xf numFmtId="164" fontId="6" fillId="${fillSoft}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${right}/></xf>`,
    `<xf numFmtId="0" fontId="6" fillId="${fillSoft}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${left}/></xf>`,
    `<xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment ${left}/></xf>`,
    `<xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment ${center}/></xf>`,
    `<xf numFmtId="0" fontId="8" fillId="${fillSoft}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${left}/></xf>`,
    `<xf numFmtId="0" fontId="9" fillId="${fillSoft}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${left}/></xf>`,
    `<xf numFmtId="10" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment ${right}/></xf>`,
    `<xf numFmtId="3" fontId="6" fillId="${fillSoft}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${right}/></xf>`,
  ].join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;Rp&quot; #,##0"/></numFmts>' +
    `<fonts count="10">${fonts}</fonts>` +
    `<fills count="7">${fills}</fills>` +
    `<borders count="2">${borders}</borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${19}">${xfs}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}

function dashboardSheet(data: DashboardExportData): XSheet {
  const width = 8;
  const rows: XRow[] = [];
  const merges: string[] = [];

  const addRow = (cells: (XCell | null)[], height?: number): number => {
    const padded = [...cells, ...Array.from({ length: Math.max(0, width - cells.length) }, () => null)];
    rows.push({ cells: padded, height });
    return rows.length;
  };
  const merge = (rowNumber: number, from: number, to: number) => {
    merges.push(`${colLetter(from)}${rowNumber}:${colLetter(to)}${rowNumber}`);
  };
  const blank = (height = 8) => {
    rows.push({ cells: [], height });
  };
  const section = (title: string) => {
    const rowNumber = addRow([{ v: title, s: ST.section }], 24);
    merge(rowNumber, 0, width - 1);
  };
  /** Baris tabel dengan lebar kolom gabungan supaya tabel mengisi penuh A–H. */
  const tableRow = (
    cells: { cell: XCell; span?: number }[],
    height?: number,
  ): number => {
    const out: (XCell | null)[] = [];
    const ranges: [number, number][] = [];
    cells.forEach(({ cell, span = 1 }) => {
      const start = out.length;
      out.push(cell);
      for (let i = 1; i < span; i += 1) out.push({ v: '', s: cell.s });
      ranges.push([start, start + span - 1]);
    });
    const rowNumber = addRow(out, height);
    ranges.forEach(([from, to]) => {
      if (to > from) merge(rowNumber, from, to);
    });
    return rowNumber;
  };
  const WIDTHS_5 = [2, 1, 2, 1, 2];
  const totalRow = (label: string, count: number, revenue: number, avg: number, profit: number) => {
    tableRow(
      [
        { cell: { v: label, s: ST.labelTotal }, span: WIDTHS_5[0] },
        { cell: { v: count, s: ST.countTotal }, span: WIDTHS_5[1] },
        { cell: { v: revenue, s: ST.moneyTotal }, span: WIDTHS_5[2] },
        { cell: { v: avg, s: ST.moneyTotal }, span: WIDTHS_5[3] },
        { cell: { v: profit, s: ST.moneyTotal }, span: WIDTHS_5[4] },
      ],
      20,
    );
  };

  addRow([{ v: 'DASHBOARD PENJUALAN', s: ST.title }], 38);
  merge(1, 0, width - 1);
  addRow(
    [
      {
        v: `${data.store.name} • ${data.period.label} • dibuat ${formatDateTime(data.generatedAt)}`,
        s: ST.subtitle,
      },
    ],
    22,
  );
  merge(2, 0, width - 1);
  blank(6);

  section('RINGKASAN DASHBOARD');
  for (let group = 0; group < 2; group += 1) {
    const slice = data.kpis.slice(group * 4, group * 4 + 4);
    const labels: (XCell | null)[] = [];
    const values: (XCell | null)[] = [];
    slice.forEach((kpi) => {
      labels.push({ v: kpi.label, s: ST.kpiLabel }, null);
      values.push({ v: kpi.value, s: ST.kpiValue }, null);
    });
    const labelRow = addRow(labels, 20);
    slice.forEach((_, index) => merge(labelRow, index * 2, index * 2 + 1));
    const valueRow = addRow(values, 28);
    slice.forEach((kpi, index) => {
      merge(valueRow, index * 2, index * 2 + 1);
      const cell = values[index * 2];
      if (cell) cell.v = `${kpi.value}  •  ${kpi.note}`;
    });
  }
  blank();

  section('REKAP HARIAN (MINGGU INI)');
  tableRow(
    [
      { cell: { v: 'Tanggal', s: ST.head }, span: WIDTHS_5[0] },
      { cell: { v: 'Transaksi', s: ST.head }, span: WIDTHS_5[1] },
      { cell: { v: 'Omzet', s: ST.head }, span: WIDTHS_5[2] },
      { cell: { v: 'Rata-rata', s: ST.head }, span: WIDTHS_5[3] },
      { cell: { v: 'Laba kotor', s: ST.head }, span: WIDTHS_5[4] },
    ],
    22,
  );
  data.daily.forEach((row, index) => {
    const zebra = index % 2 === 1;
    tableRow([
      { cell: { v: row.label, s: zebra ? ST.textZ : ST.text }, span: WIDTHS_5[0] },
      { cell: { v: row.count, s: zebra ? ST.countZ : ST.count }, span: WIDTHS_5[1] },
      { cell: { v: Math.round(row.revenue), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_5[2] },
      { cell: { v: Math.round(row.avgTicket), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_5[3] },
      { cell: { v: Math.round(row.profit), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_5[4] },
    ]);
  });
  totalRow(
    'Total minggu ini',
    data.daily.reduce((sum, row) => sum + row.count, 0),
    Math.round(data.daily.reduce((sum, row) => sum + row.revenue, 0)),
    Math.round(
      data.daily.reduce((sum, row) => sum + row.revenue, 0) /
        Math.max(1, data.daily.reduce((sum, row) => sum + row.count, 0)),
    ),
    Math.round(data.daily.reduce((sum, row) => sum + row.profit, 0)),
  );
  blank();

  section(`REKAP MINGGUAN (${data.period.label.toUpperCase()})`);
  tableRow(
    [
      { cell: { v: 'Minggu', s: ST.head }, span: WIDTHS_5[0] },
      { cell: { v: 'Transaksi', s: ST.head }, span: WIDTHS_5[1] },
      { cell: { v: 'Omzet', s: ST.head }, span: WIDTHS_5[2] },
      { cell: { v: 'Rata-rata', s: ST.head }, span: WIDTHS_5[3] },
      { cell: { v: 'Laba kotor', s: ST.head }, span: WIDTHS_5[4] },
    ],
    22,
  );
  data.weekly.forEach((row, index) => {
    const zebra = index % 2 === 1;
    tableRow([
      { cell: { v: row.label, s: zebra ? ST.textZ : ST.text }, span: WIDTHS_5[0] },
      { cell: { v: row.count, s: zebra ? ST.countZ : ST.count }, span: WIDTHS_5[1] },
      { cell: { v: Math.round(row.revenue), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_5[2] },
      { cell: { v: Math.round(row.avgTicket), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_5[3] },
      { cell: { v: Math.round(row.profit), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_5[4] },
    ]);
  });
  totalRow(
    'Total periode',
    data.weekly.reduce((sum, row) => sum + row.count, 0),
    Math.round(data.weekly.reduce((sum, row) => sum + row.revenue, 0)),
    Math.round(
      data.weekly.reduce((sum, row) => sum + row.revenue, 0) /
        Math.max(1, data.weekly.reduce((sum, row) => sum + row.count, 0)),
    ),
    Math.round(data.weekly.reduce((sum, row) => sum + row.profit, 0)),
  );
  blank();

  section('REKAP KATEGORI');
  const WIDTHS_4 = [3, 1, 2, 2];
  tableRow(
    [
      { cell: { v: 'Kategori', s: ST.head }, span: WIDTHS_4[0] },
      { cell: { v: 'Terjual', s: ST.head }, span: WIDTHS_4[1] },
      { cell: { v: 'Omzet', s: ST.head }, span: WIDTHS_4[2] },
      { cell: { v: 'Porsi omzet', s: ST.head }, span: WIDTHS_4[3] },
    ],
    22,
  );
  data.categories.forEach((row, index) => {
    const zebra = index % 2 === 1;
    tableRow([
      { cell: { v: row.category, s: zebra ? ST.textZ : ST.text }, span: WIDTHS_4[0] },
      { cell: { v: row.qty, s: zebra ? ST.countZ : ST.count }, span: WIDTHS_4[1] },
      { cell: { v: Math.round(row.revenue), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_4[2] },
      { cell: { v: Number((row.share / 100).toFixed(4)), s: ST.percent }, span: WIDTHS_4[3] },
    ]);
  });
  blank();

  section('PRODUK TERLARIS');
  const WIDTHS_PRODUCT = [1, 2, 1, 2, 2];
  tableRow(
    [
      { cell: { v: '#', s: ST.head }, span: WIDTHS_PRODUCT[0] },
      { cell: { v: 'Produk', s: ST.head }, span: WIDTHS_PRODUCT[1] },
      { cell: { v: 'Terjual', s: ST.head }, span: WIDTHS_PRODUCT[2] },
      { cell: { v: 'Omzet', s: ST.head }, span: WIDTHS_PRODUCT[3] },
      { cell: { v: 'Laba kotor', s: ST.head }, span: WIDTHS_PRODUCT[4] },
    ],
    22,
  );
  data.products.forEach((row, index) => {
    const zebra = index % 2 === 1;
    tableRow([
      { cell: { v: index + 1, s: zebra ? ST.countZ : ST.count }, span: WIDTHS_PRODUCT[0] },
      { cell: { v: row.name, s: zebra ? ST.textZ : ST.text }, span: WIDTHS_PRODUCT[1] },
      { cell: { v: row.qty, s: zebra ? ST.countZ : ST.count }, span: WIDTHS_PRODUCT[2] },
      { cell: { v: Math.round(row.revenue), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_PRODUCT[3] },
      { cell: { v: Math.round(row.profit), s: zebra ? ST.moneyZ : ST.money }, span: WIDTHS_PRODUCT[4] },
    ]);
  });
  blank(12);
  addRow([
    {
      v: `Detail per transaksi ada di sheet "Detail Transaksi" dan rincian item di "Item Terjual".`,
      s: ST.muted,
    },
  ]);

  return {
    name: 'Dashboard',
    rows,
    merges,
    widths: [16, 22, 14, 14, 14, 14, 14, 16],
    freezeRows: 2,
    drawing: true,
  };
}

function transactionSheet(data: DashboardExportData): XSheet {
  const width = 13;
  const rows: XRow[] = [];
  const merges: string[] = [];
  const addRow = (cells: (XCell | null)[], height?: number): number => {
    const padded = [...cells, ...Array.from({ length: Math.max(0, width - cells.length) }, () => null)];
    rows.push({ cells: padded, height });
    return rows.length;
  };

  addRow([{ v: 'DETAIL TRANSAKSI', s: ST.title }], 38);
  merges.push(`A1:${colLetter(width - 1)}1`);
  addRow(
    [
      {
        v: `${data.store.name} • ${data.period.label} • ${data.transactions.length} transaksi`,
        s: ST.subtitle,
      },
    ],
    22,
  );
  merges.push(`A2:${colLetter(width - 1)}2`);
  rows.push({ cells: [], height: 6 });

  addRow(
    [
      'No. Pesanan',
      'Waktu',
      'Metode',
      'Status',
      'Pelanggan',
      'Kasir',
      'Item',
      'Subtotal',
      'Diskon',
      'Pajak',
      'Tip',
      'Total',
      'Laba kotor',
    ].map((label) => ({ v: label, s: ST.head })),
    24,
  );

  data.transactions.forEach((tx, index) => {
    const zebra = index % 2 === 1;
    addRow([
      { v: tx.orderNo, s: zebra ? ST.textZ : ST.text },
      { v: tx.at, s: zebra ? ST.textZ : ST.text },
      { v: tx.method, s: ST.center },
      { v: tx.status, s: ST.center },
      { v: tx.customer, s: zebra ? ST.textZ : ST.text },
      { v: tx.cashier, s: zebra ? ST.textZ : ST.text },
      { v: tx.items, s: zebra ? ST.countZ : ST.count },
      { v: Math.round(tx.subtotal), s: zebra ? ST.moneyZ : ST.money },
      { v: Math.round(tx.discount), s: zebra ? ST.moneyZ : ST.money },
      { v: Math.round(tx.tax), s: zebra ? ST.moneyZ : ST.money },
      { v: Math.round(tx.tip), s: zebra ? ST.moneyZ : ST.money },
      { v: Math.round(tx.total), s: zebra ? ST.moneyZ : ST.money },
      { v: Math.round(tx.profit), s: zebra ? ST.moneyZ : ST.money },
    ]);
  });

  if (data.transactions.length === 0) {
    addRow([{ v: 'Belum ada transaksi pada periode ini.', s: ST.muted }]);
  }

  return {
    name: 'Detail Transaksi',
    rows,
    merges,
    widths: [17, 21, 9, 10, 18, 14, 7, 13, 11, 11, 11, 14, 14],
    freezeRows: 4,
    filter: `A4:M${Math.max(5, rows.length)}`,
  };
}

function itemSheet(data: DashboardExportData): XSheet {
  const width = 8;
  const rows: XRow[] = [];
  const merges: string[] = [];
  const addRow = (cells: (XCell | null)[], height?: number): number => {
    const padded = [...cells, ...Array.from({ length: Math.max(0, width - cells.length) }, () => null)];
    rows.push({ cells: padded, height });
    return rows.length;
  };

  addRow([{ v: 'RINCIAN ITEM TERJUAL', s: ST.title }], 38);
  merges.push(`A1:${colLetter(width - 1)}1`);
  addRow(
    [
      {
        v: `${data.store.name} • ${data.period.label} • ${data.itemLines.length} baris item`,
        s: ST.subtitle,
      },
    ],
    22,
  );
  merges.push(`A2:${colLetter(width - 1)}2`);
  rows.push({ cells: [], height: 6 });

  addRow(
    ['No. Pesanan', 'Waktu', 'Produk', 'Kategori', 'Qty', 'Harga', 'Subtotal', 'Laba'].map(
      (label) => ({ v: label, s: ST.head }),
    ),
    24,
  );

  data.itemLines.forEach((line, index) => {
    const zebra = index % 2 === 1;
    addRow([
      { v: line.orderNo, s: zebra ? ST.textZ : ST.text },
      { v: line.at, s: zebra ? ST.textZ : ST.text },
      { v: line.name, s: zebra ? ST.textZ : ST.text },
      { v: line.category, s: zebra ? ST.textZ : ST.text },
      { v: line.qty, s: zebra ? ST.countZ : ST.count },
      { v: Math.round(line.price), s: zebra ? ST.moneyZ : ST.money },
      { v: Math.round(line.subtotal), s: zebra ? ST.moneyZ : ST.money },
      { v: Math.round(line.profit), s: zebra ? ST.moneyZ : ST.money },
    ]);
  });

  if (data.itemLines.length === 0) {
    addRow([{ v: 'Belum ada item terjual pada periode ini.', s: ST.muted }]);
  }

  return {
    name: 'Item Terjual',
    rows,
    merges,
    widths: [17, 21, 30, 17, 6, 13, 14, 13],
    freezeRows: 4,
    filter: `A4:H${Math.max(5, rows.length)}`,
  };
}

/** Lembar angka untuk grafik: omzet & laba harian, lalu mingguan. */
function grafikSheet(data: DashboardExportData): XSheet {
  const rows: XRow[] = [];
  const addRow = (cells: (XCell | null)[], height?: number) => {
    rows.push({ cells, height });
    return rows.length;
  };

  addRow([{ v: 'GRAFIK PENJUALAN', s: ST.title }], 32);
  addRow([{ v: `${data.store.name} • ${data.period.label}`, s: ST.subtitle }], 20);
  addRow([{ v: '', s: ST.default }]);
  const dailyHead = addRow(
    [
      { v: 'Tanggal', s: ST.head },
      { v: 'Omzet', s: ST.head },
      { v: 'Laba kotor', s: ST.head },
    ],
    22,
  );
  data.daily.forEach((row) => {
    addRow([
      { v: row.label, s: ST.text },
      { v: Math.round(row.revenue), s: ST.money },
      { v: Math.round(row.profit), s: ST.money },
    ]);
  });
  addRow([{ v: '', s: ST.default }]);
  const weekHead = addRow(
    [
      { v: 'Minggu', s: ST.head },
      { v: 'Omzet', s: ST.head },
      { v: 'Laba kotor', s: ST.head },
    ],
    22,
  );
  data.weekly.forEach((row) => {
    addRow([
      { v: row.label, s: ST.text },
      { v: Math.round(row.revenue), s: ST.money },
      { v: Math.round(row.profit), s: ST.money },
    ]);
  });
  addRow([{ v: '', s: ST.default }]);
  const schedHead = addRow(
    [
      { v: 'Minggu', s: ST.head },
      { v: 'Jadwal', s: ST.head },
      { v: 'Tepat waktu', s: ST.head },
    ],
    22,
  );
  data.schedules.timeline.forEach((row) => {
    addRow([
      { v: row.label, s: ST.text },
      { v: row.total, s: ST.count },
      { v: row.onTime, s: ST.count },
    ]);
  });

  return {
    name: 'Grafik',
    rows,
    merges: [],
    widths: [22, 16, 16, 4, 4, 4, 4, 4],
    freezeRows: dailyHead,
    chart: {
      dailyHead,
      dailyCount: data.daily.length,
      weekHead,
      weekCount: data.weekly.length,
      schedHead,
      schedCount: data.schedules.timeline.length,
    },
  };
}

/** Lembar ringkasan count schedule & count accuracy. */
function scheduleSheet(data: DashboardExportData): XSheet {
  const rows: XRow[] = [];
  const addRow = (cells: (XCell | null)[], height?: number) => {
    rows.push({ cells, height });
    return rows.length;
  };
  const percentText = (value: number | null) => (value === null ? '—' : `${value.toFixed(1)}%`);

  addRow([{ v: 'COUNT SCHEDULE & COUNT ACCURACY', s: ST.title }], 32);
  addRow([{ v: `${data.store.name} • ${data.period.label}`, s: ST.subtitle }], 20);
  addRow([{ v: '', s: ST.default }]);

  addRow(
    [
      { v: 'Metrik', s: ST.head },
      { v: 'Nilai', s: ST.head },
      { v: 'Keterangan', s: ST.head },
    ],
    22,
  );
  addRow([
    { v: 'Count schedule', s: ST.text },
    { v: data.schedules.total, s: ST.count },
    { v: `${data.schedules.due} sudah jatuh tempo`, s: ST.muted },
  ]);
  addRow([
    { v: 'Tepat waktu', s: ST.text },
    { v: data.schedules.onTime, s: ST.count },
    { v: 'selesai/dibayar/terkirim tepat waktu', s: ST.muted },
  ]);
  addRow([
    { v: 'Count accuracy', s: ST.text },
    { v: percentText(data.schedules.accuracy), s: ST.percent },
    { v: 'tepat waktu dibanding jadwal jatuh tempo', s: ST.muted },
  ]);
  addRow([
    { v: 'Akurasi prediksi laba', s: ST.text },
    { v: percentText(data.schedules.forecastAccuracy), s: ST.percent },
    { v: 'prediksi bulanan vs laba aktual', s: ST.muted },
  ]);

  addRow([{ v: '', s: ST.default }]);
  addRow(
    [
      { v: 'Sumber jadwal', s: ST.head },
      { v: 'Jadwal', s: ST.head },
      { v: 'Jatuh tempo', s: ST.head },
      { v: 'Tepat waktu', s: ST.head },
      { v: 'Akurasi', s: ST.head },
    ],
    22,
  );
  data.schedules.sources.forEach((source) => {
    addRow([
      { v: source.label, s: ST.text },
      { v: source.total, s: ST.count },
      { v: source.due, s: ST.count },
      { v: source.onTime, s: ST.count },
      { v: percentText(source.accuracy), s: ST.percent },
    ]);
  });

  addRow([{ v: '', s: ST.default }]);
  addRow(
    [
      { v: 'Minggu', s: ST.head },
      { v: 'Jadwal', s: ST.head },
      { v: 'Tepat waktu', s: ST.head },
      { v: 'Akurasi', s: ST.head },
    ],
    22,
  );
  data.schedules.timeline.forEach((point) => {
    addRow([
      { v: point.label, s: ST.text },
      { v: point.total, s: ST.count },
      { v: point.onTime, s: ST.count },
      { v: percentText(point.accuracy), s: ST.percent },
    ]);
  });

  return {
    name: 'Jadwal',
    rows,
    merges: [],
    widths: [30, 14, 16, 16, 14],
    freezeRows: 2,
  };
}

/** XML grafik batang native Excel (dua seri: omzet & laba kotor). */
function barChartXml(
  title: string,
  catRef: string,
  series: { name: string; ref: string; color: string }[],
): string {
  const sers = series
    .map(
      (item, index) =>
        `<c:ser><c:idx val="${index}"/><c:order val="${index}"/>` +
        `<c:tx><c:strRef><c:f>${item.name}</c:f></c:strRef></c:tx>` +
        `<c:spPr><a:solidFill><a:srgbClr val="${item.color}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>` +
        `<c:cat><c:strRef><c:f>${catRef}</c:f></c:strRef></c:cat>` +
        `<c:val><c:numRef><c:f>${item.ref}</c:f></c:numRef></c:val></c:ser>`,
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<c:chart>' +
    `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="id-ID" sz="1100" b="1"/><a:t>${xmlEscape(
      title,
    )}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` +
    '<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>' +
    '<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>' +
    sers +
    '<c:gapWidth val="70"/><c:overlap val="-12"/>' +
    '<c:axId val="111111111"/><c:axId val="222222222"/></c:barChart>' +
    '<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling>' +
    '<c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="1"/>' +
    '<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>' +
    '<c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/>' +
    '<c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>' +
    '<c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling>' +
    '<c:delete val="0"/><c:axPos val="l"/><c:numFmt formatCode="General" sourceLinked="1"/>' +
    '<c:majorGridlines/><c:majorTickMark val="none"/><c:minorTickMark val="none"/>' +
    '<c:tickLblPos val="nextTo"/><c:crossAx val="111111111"/><c:crosses val="autoZero"/>' +
    '<c:crossBetween val="between"/></c:valAx>' +
    '</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>' +
    '<c:style val="2"/></c:chartSpace>'
  );
}

/** Drawing berisi dua bingkai grafik (harian & mingguan). */
function chartDrawingXml(
  anchors: { id: number; relId: string; name: string; from: [number, number]; to: [number, number] }[],
): string {
  const frames = anchors
    .map(
      (anchor) =>
        '<xdr:twoCellAnchor>' +
        `<xdr:from><xdr:col>${anchor.from[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${anchor.from[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
        `<xdr:to><xdr:col>${anchor.to[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${anchor.to[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
        '<xdr:graphicFrame macro="">' +
        `<xdr:nvGraphicFramePr><xdr:cNvPr id="${anchor.id}" name="${xmlEscape(
          anchor.name,
        )}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
        '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>' +
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">' +
        `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${anchor.relId}"/>` +
        '</a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>',
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    frames +
    '</xdr:wsDr>'
  );
}

const EMU_PER_PX = 9525;

/** Satu gambar jangkar sel: logo kecil di kepala atau watermark besar. */
function pictureAnchor(
  id: number,
  name: string,
  col: number,
  row: number,
  width: number,
  height: number,
  relId: string,
): string {
  const cx = Math.round(width * EMU_PER_PX);
  const cy = Math.round(height * EMU_PER_PX);
  return (
    '<xdr:oneCellAnchor>' +
    `<xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
    `<xdr:ext cx="${cx}" cy="${cy}"/>` +
    '<xdr:pic>' +
    `<xdr:nvPicPr><xdr:cNvPr id="${id}" name="${name}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
    `<xdr:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>` +
    '</xdr:pic><xdr:clientData/></xdr:oneCellAnchor>'
  );
}

/** Bangun berkas .xlsx bertemplate (judul, header berwarna, zebra, format Rupiah). */
export function buildDashboardXlsx(
  data: DashboardExportData,
  logo: ExportLogo | null = null,
  appearance: DashboardAppearance | null = null,
): Uint8Array {
  const encoder = new TextEncoder();
  const sheets = [
    dashboardSheet(data),
    transactionSheet(data),
    itemSheet(data),
    grafikSheet(data),
    scheduleSheet(data),
  ];
  const accentHex = appearance?.accent || data.store.accent;
  const grafik = sheets[3].chart!;
  const revenueColor = mixHex(accentHex, [15, 23, 42], 0.12);
  const profitColor = mixHex(accentHex, [255, 255, 255], 0.45);

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheets
      .map(
        (_, index) =>
          `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    (logo
      ? '<Default Extension="png" ContentType="image/png"/>' +
        '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>'
      : '') +
    '<Override PartName="/xl/drawings/drawing2.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' +
    '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' +
    '<Override PartName="/xl/charts/chart2.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' +
    '<Override PartName="/xl/charts/chart3.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' +
    '</Types>';

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView activeTab="0"/></bookViews>' +
    '<sheets>' +
    sheets
      .map(
        (sheet, index) =>
          `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
      )
      .join('') +
    '</sheets>' +
    '</workbook>';

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets
      .map(
        (_, index) =>
          `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
      )
      .join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';

  // Logo di kepala lembar + watermark pudar di belakang ringkasan.
  const drawingParts: { name: string; data: Uint8Array }[] = [];
  if (logo) {
    const logoScale = Math.min(34 / logo.width, 34 / logo.height);
    const logoW = Math.max(1, logo.width * logoScale);
    const logoH = Math.max(1, logo.height * logoScale);
    const wmScale = Math.min(360 / logo.watermarkWidth, 360 / logo.watermarkHeight);
    const wmW = Math.max(1, logo.watermarkWidth * wmScale);
    const wmH = Math.max(1, logo.watermarkHeight * wmScale);

    const drawing =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      pictureAnchor(1, 'Logo', 6, 0, logoW, logoH, 'rId1') +
      pictureAnchor(2, 'Watermark', 1, 9, wmW, wmH, 'rId2') +
      '</xdr:wsDr>';

    const drawingRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/watermark.png"/>' +
      '</Relationships>';

    const sheetRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>' +
      '</Relationships>';

    drawingParts.push(
      { name: 'xl/worksheets/_rels/sheet1.xml.rels', data: encoder.encode(sheetRels) },
      { name: 'xl/drawings/drawing1.xml', data: encoder.encode(drawing) },
      { name: 'xl/drawings/_rels/drawing1.xml.rels', data: encoder.encode(drawingRels) },
      { name: 'xl/media/logo.png', data: logo.png },
      { name: 'xl/media/watermark.png', data: logo.watermarkPng },
    );
  }

  // Grafik batang native di lembar "Grafik": omzet & laba harian, lalu mingguan.
  const dailyStart = grafik.dailyHead + 1;
  const dailyEnd = grafik.dailyHead + Math.max(1, grafik.dailyCount);
  const weekStart = grafik.weekHead + 1;
  const weekEnd = grafik.weekHead + Math.max(1, grafik.weekCount);
  const schedHead = grafik.schedHead ?? grafik.weekHead;
  const schedStart = schedHead + 1;
  const schedEnd = schedHead + Math.max(1, grafik.schedCount ?? 1);
  const charts = [
    barChartXml(`Omzet & laba harian — ${data.period.label}`, `Grafik!$A$${dailyStart}:$A$${dailyEnd}`, [
      {
        name: `Grafik!$B$${grafik.dailyHead}`,
        ref: `Grafik!$B$${dailyStart}:$B$${dailyEnd}`,
        color: revenueColor,
      },
      {
        name: `Grafik!$C$${grafik.dailyHead}`,
        ref: `Grafik!$C$${dailyStart}:$C$${dailyEnd}`,
        color: profitColor,
      },
    ]),
    barChartXml('Omzet & laba mingguan', `Grafik!$A$${weekStart}:$A$${weekEnd}`, [
      {
        name: `Grafik!$B$${grafik.weekHead}`,
        ref: `Grafik!$B$${weekStart}:$B$${weekEnd}`,
        color: revenueColor,
      },
      {
        name: `Grafik!$C$${grafik.weekHead}`,
        ref: `Grafik!$C$${weekStart}:$C$${weekEnd}`,
        color: profitColor,
      },
    ]),
    barChartXml('Jadwal & tepat waktu per minggu', `Grafik!$A$${schedStart}:$A$${schedEnd}`, [
      {
        name: `Grafik!$B$${schedHead}`,
        ref: `Grafik!$B$${schedStart}:$B$${schedEnd}`,
        color: revenueColor,
      },
      {
        name: `Grafik!$C$${schedHead}`,
        ref: `Grafik!$C$${schedStart}:$C$${schedEnd}`,
        color: profitColor,
      },
    ]),
  ];
  const chartDrawing = chartDrawingXml([
    {
      id: 2,
      relId: 'rId1',
      name: 'Grafik harian',
      from: [4, grafik.dailyHead - 1],
      to: [10, grafik.dailyHead + 14],
    },
    {
      id: 3,
      relId: 'rId2',
      name: 'Grafik mingguan',
      from: [4, grafik.weekHead + 1],
      to: [10, grafik.weekHead + 16],
    },
    {
      id: 4,
      relId: 'rId3',
      name: 'Grafik jadwal',
      from: [4, schedHead + 1],
      to: [10, schedHead + 14],
    },
  ]);
  const chartSheetRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing2.xml"/>' +
    '</Relationships>';
  const chartRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart2.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart3.xml"/>' +
    '</Relationships>';

  const files = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
    {
      name: 'xl/styles.xml',
      data: encoder.encode(stylesXml(accentHex, appearance?.background)),
    },
    ...sheets.map((sheet, index) => ({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      data: encoder.encode(sheetXml(sheet)),
    })),
    ...drawingParts,
    { name: 'xl/worksheets/_rels/sheet4.xml.rels', data: encoder.encode(chartSheetRels) },
    { name: 'xl/drawings/drawing2.xml', data: encoder.encode(chartDrawing) },
    { name: 'xl/drawings/_rels/drawing2.xml.rels', data: encoder.encode(chartRels) },
    { name: 'xl/charts/chart1.xml', data: encoder.encode(charts[0]) },
    { name: 'xl/charts/chart2.xml', data: encoder.encode(charts[1]) },
    { name: 'xl/charts/chart3.xml', data: encoder.encode(charts[2]) },
  ];

  return zipStore(files);
}

/* ============================================================
 *  Spreadsheet halaman Transaksi — template modern satu lembar
 * ============================================================ */

export type TransactionsXlsxInput = {
  store: { name: string; tagline: string; address: string; accent: string };
  periodLabel: string;
  generatedAt: string;
  transactions: Transaction[];
  appearance?: DashboardAppearance | null;
};

const TX_HEADER = [
  'No. Pesanan',
  'Waktu',
  'Kasir',
  'Pelanggan',
  'Metode',
  'Item',
  'Subtotal',
  'Diskon',
  'Pajak',
  'Tip',
  'Total',
  'Dibayar',
  'Kembalian',
  'Modal',
  'Laba Kotor',
];

/** Spreadsheet riwayat transaksi: judul, KPI, tabel banded, total, filter. */
export function buildTransactionsXlsx(input: TransactionsXlsxInput): Uint8Array {
  const encoder = new TextEncoder();
  const { transactions, store } = input;
  const columns = TX_HEADER.length;
  const blank = (): (XCell | null)[] => Array<XCell | null>(columns).fill(null);
  const rows: XRow[] = [];
  const push = (cells: (XCell | null)[], height?: number) => {
    rows.push(height ? { cells, height } : { cells });
  };

  const revenue = transactions.reduce((sum, tx) => sum + tx.total, 0);
  const profit = transactions.reduce((sum, tx) => sum + transactionProfit(tx), 0);

  const title = blank();
  title[0] = { v: `${store.name} — Riwayat Transaksi`, s: ST.title };
  push(title, 30);

  const subtitle = blank();
  subtitle[0] = {
    v: `${store.tagline}${store.address ? ` • ${store.address}` : ''} • ${input.periodLabel} • ${transactions.length} transaksi • dibuat ${input.generatedAt}`,
    s: ST.subtitle,
  };
  push(subtitle);
  push([], 8);

  const kpiHeads = blank();
  kpiHeads[0] = { v: 'TOTAL TRANSAKSI', s: ST.kpiLabel };
  kpiHeads[5] = { v: 'OMZET', s: ST.kpiLabel };
  kpiHeads[10] = { v: 'LABA KOTOR', s: ST.kpiLabel };
  push(kpiHeads);

  const kpiValues = blank();
  kpiValues[0] = { v: transactions.length, s: ST.kpiValue };
  kpiValues[5] = { v: revenue, s: ST.moneyTotal };
  kpiValues[10] = { v: profit, s: ST.moneyTotal };
  push(kpiValues);
  push([], 8);

  push(
    TX_HEADER.map((label) => ({ v: label, s: ST.head })),
    30,
  );

  const sums = {
    subtotal: 0,
    discount: 0,
    tax: 0,
    tip: 0,
    total: 0,
    paid: 0,
    change: 0,
    cost: 0,
    profit: 0,
  };

  transactions.forEach((tx, index) => {
    const banded = index % 2 === 1;
    const text = banded ? ST.textZ : ST.text;
    const money = banded ? ST.moneyZ : ST.money;
    const rowProfit = transactionProfit(tx);
    const cost = tx.costTotal ?? 0;
    sums.subtotal += tx.subtotal;
    sums.discount += tx.discount;
    sums.tax += tx.tax;
    sums.tip += tx.tip ?? 0;
    sums.total += tx.total;
    sums.paid += tx.paid;
    sums.change += tx.change;
    sums.cost += cost;
    sums.profit += rowProfit;
    push([
      { v: tx.orderNo, s: text },
      { v: formatDateTime(tx.createdAt), s: text },
      { v: tx.cashier, s: text },
      { v: tx.customer, s: text },
      { v: paymentLabel(tx.method), s: text },
      { v: tx.items.map((item) => `${item.qty}x ${item.name}`).join(' | '), s: text },
      { v: tx.subtotal, s: money },
      { v: tx.discount, s: money },
      { v: tx.tax, s: money },
      { v: tx.tip ?? 0, s: money },
      { v: tx.total, s: money },
      { v: tx.paid, s: money },
      { v: tx.change, s: money },
      { v: cost, s: money },
      { v: rowProfit, s: money },
    ]);
  });

  const totalRow = blank();
  totalRow[0] = { v: `TOTAL • ${transactions.length} TRANSAKSI`, s: ST.labelTotal };
  [
    sums.subtotal,
    sums.discount,
    sums.tax,
    sums.tip,
    sums.total,
    sums.paid,
    sums.change,
    sums.cost,
    sums.profit,
  ].forEach((value, index) => {
    totalRow[6 + index] = { v: value, s: ST.moneyTotal };
  });
  push(totalRow, 22);

  const lastRow = rows.length;
  const sheet: XSheet = {
    name: 'Transaksi',
    rows,
    merges: [
      'A1:O1',
      'A2:O2',
      'A4:E4',
      'F4:J4',
      'K4:O4',
      'A5:E5',
      'F5:J5',
      'K5:O5',
      `A${lastRow}:F${lastRow}`,
    ],
    widths: [17, 17, 12, 15, 9, 36, 12, 11, 10, 10, 12, 12, 11, 11, 12],
    freezeRows: 7,
    filter: `A7:O${7 + transactions.length}`,
  };

  // Switch tema nonaktif → template netral; aktif → ikut warna aksen & latar toko.
  const accentHex = input.appearance?.accent ?? '#475569';
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';
  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView activeTab="0"/></bookViews>' +
    '<sheets><sheet name="Transaksi" sheetId="1" r:id="rId1"/></sheets>' +
    '</workbook>';
  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';

  return zipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml(accentHex, input.appearance?.background)) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheetXml(sheet)) },
  ]);
}

export function downloadTransactionsXlsx(input: TransactionsXlsxInput): string {
  const bytes = buildTransactionsXlsx(input);
  const fileName = `transaksi-${todayKey()}.xlsx`;
  downloadBlob(
    new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
  return fileName;
}

export function downloadDashboardXlsx(
  data: DashboardExportData,
  logo: ExportLogo | null = null,
  appearance: DashboardAppearance | null = null,
): string {
  const bytes = buildDashboardXlsx(data, logo, appearance);
  const fileName = dashboardFileName(data, 'xlsx');
  downloadBlob(
    new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
  return fileName;
}

/* ============================================================
 *  PDF modern — operator PDF langsung
 * ============================================================ */

type Rgb = [number, number, number];

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 40;
const CONTENT_W = PAGE_WIDTH - MARGIN * 2;
const FOOTER_H = 46;

const WHITE: Rgb = [1, 1, 1];
const DARK: Rgb = [0.043, 0.071, 0.125];
const MUTED: Rgb = [0.39, 0.45, 0.55];
const LINE: Rgb = [0.87, 0.9, 0.93];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function num(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2);
}

function colorOf(value: number): string {
  return clamp01(value).toFixed(3);
}

function hexRgb(hex: string, fallback: Rgb = [0.66, 0.31, 0.11]): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!match) return fallback;
  const value = parseInt(match[1], 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function fillRgb(color: Rgb): string {
  return `${colorOf(color[0])} ${colorOf(color[1])} ${colorOf(color[2])} rg`;
}

function strokeRgb(color: Rgb): string {
  return `${colorOf(color[0])} ${colorOf(color[1])} ${colorOf(color[2])} RG`;
}

function pdfText(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function textWidth(value: string, size: number, bold = false): number {
  return pdfText(value).length * size * (bold ? 0.55 : 0.51);
}

function clipText(value: string, size: number, maxWidth: number, bold = false): string {
  if (textWidth(value, size, bold) <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && textWidth(`${out}...`, size, bold) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}

function roundRectPath(x: number, top: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, w / 2, h / 2);
  const k = radius * 0.5523;
  const left = x;
  const rightSide = x + w;
  const bottom = top - h;
  return (
    `${num(left + radius)} ${num(top)} m ` +
    `${num(rightSide - radius)} ${num(top)} l ` +
    `${num(rightSide - radius + k)} ${num(top)} ${num(rightSide)} ${num(top - radius + k)} ${num(
      rightSide,
    )} ${num(top - radius)} c ` +
    `${num(rightSide)} ${num(bottom + radius)} l ` +
    `${num(rightSide)} ${num(bottom + radius - k)} ${num(rightSide - radius + k)} ${num(bottom)} ${num(
      rightSide - radius,
    )} ${num(bottom)} c ` +
    `${num(left + radius)} ${num(bottom)} l ` +
    `${num(left + radius - k)} ${num(bottom)} ${num(left)} ${num(bottom + radius - k)} ${num(left)} ${num(
      bottom + radius,
    )} c ` +
    `${num(left)} ${num(top - radius)} l ` +
    `${num(left)} ${num(top - radius + k)} ${num(left + radius - k)} ${num(top)} ${num(left + radius)} ${num(
      top,
    )} c h`
  );
}

/** Satu gambar XObject RGB (ASCII-hex) untuk logo atau watermark PDF. */
function imageObject(hex: string, width: number, height: number): string {
  const stream = `${hex}>`;
  return `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
}

function assemble(objects: string[]): Uint8Array {
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefStart = body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((offset) => {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  body += `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const bytes = new Uint8Array(body.length);
  for (let index = 0; index < body.length; index += 1) bytes[index] = body.charCodeAt(index) & 0xff;
  return bytes;
}

function shortRupiah(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  if (Math.abs(value) >= 1_000) return `Rp ${Math.round(value / 1_000)} rb`;
  return rupiah(value);
}

type PdfColumn = { label: string; width: number; align?: 'left' | 'right' | 'center' };

/** PDF dashboard: pita gelap, kartu KPI, grafik batang, tabel detail berzebra. */
export function buildDashboardPdf(
  data: DashboardExportData,
  logo: ExportLogo | null = null,
  appearance: DashboardAppearance | null = null,
): Uint8Array {
  const accent = hexRgb(appearance?.accent || data.store.accent);
  const accentSoft = mix(accent, WHITE, 0.9);
  const accentFaint = mix(accent, WHITE, 0.94);
  const accentLine = mix(accent, WHITE, 0.75);
  // Kertas & kartu mengikuti latar Tampilan & Warna, dipudarkan agar tetap terbaca.
  const paper = appearance ? mix(hexRgb(appearance.background), WHITE, 0.86) : WHITE;
  const cardBg = appearance
    ? mix(hexRgb(appearance.background), WHITE, 0.78)
    : mix(DARK, WHITE, 0.975);
  const zebra = appearance
    ? mix(hexRgb(appearance.background), WHITE, 0.7)
    : mix(DARK, WHITE, 0.955);
  const right = MARGIN + CONTENT_W;

  let ops = '';
  const pages: string[] = [];
  let y = 0;

  const add = (chunk: string) => {
    ops += chunk;
  };

  const rect = (x: number, top: number, w: number, h: number, color: Rgb) => {
    add(`${fillRgb(color)} ${num(x)} ${num(top - h)} ${num(w)} ${num(h)} re f\n`);
  };

  const rounded = (x: number, top: number, w: number, h: number, r: number, color: Rgb) => {
    add(`${fillRgb(color)} ${roundRectPath(x, top, w, h, r)} f\n`);
  };

  const line = (x1: number, y1: number, x2: number, y2: number, color: Rgb, width = 0.6) => {
    add(`${num(width)} w ${strokeRgb(color)} ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S\n`);
  };

  const text = (
    value: string,
    x: number,
    baseline: number,
    size: number,
    options: {
      bold?: boolean;
      color?: Rgb;
      align?: 'left' | 'right' | 'center';
      maxWidth?: number;
    } = {},
  ) => {
    const color = options.color ?? DARK;
    const safe = options.maxWidth
      ? clipText(value, size, options.maxWidth, options.bold)
      : value;
    let drawX = x;
    if (options.align === 'right') drawX = x - textWidth(safe, size, options.bold);
    if (options.align === 'center') drawX = x - textWidth(safe, size, options.bold) / 2;
    add(
      `BT /${options.bold ? 'F2' : 'F1'} ${num(size)} Tf ${fillRgb(color)} 1 0 0 1 ${num(
        drawX,
      )} ${num(baseline)} Tm (${pdfText(safe)}) Tj ET\n`,
    );
  };

  const drawHeader = (slim: boolean) => {
    const height = slim ? 74 : 146;
    rect(0, PAGE_HEIGHT, PAGE_WIDTH, height, DARK);
    rect(0, PAGE_HEIGHT - height, PAGE_WIDTH, 4, accent);
    rounded(MARGIN, PAGE_HEIGHT - (slim ? 24 : 30), 42, 4, 2, accent);

    // Logo toko di piring putih pada kepala halaman pertama.
    const plate = 44;
    const plateTop = PAGE_HEIGHT - 26;
    if (logo && !slim) {
      rounded(MARGIN, plateTop, plate, plate, 11, WHITE);
      const inset = 6;
      const area = plate - inset * 2;
      const scale = Math.min(area / logo.width, area / logo.height);
      const drawW = logo.width * scale;
      const drawH = logo.height * scale;
      add(
        `q ${num(drawW)} 0 0 ${num(drawH)} ${num(MARGIN + (plate - drawW) / 2)} ${num(
          plateTop - (plate - drawH) / 2 - drawH,
        )} cm /Logo Do Q\n`,
      );
    }
    const titleX = logo && !slim ? MARGIN + plate + 14 : MARGIN;
    const titleMax = logo && !slim ? CONTENT_W - 200 - (plate + 14) : CONTENT_W - 200;

    text(slim ? 'DASHBOARD PENJUALAN' : data.store.name, titleX, PAGE_HEIGHT - (slim ? 50 : 64), slim ? 11 : 21, {
      bold: true,
      color: WHITE,
      maxWidth: titleMax,
    });
    if (!slim) {
      const subtitle = [data.store.tagline, data.store.address].filter(Boolean).join(' • ');
      text(subtitle || 'Point of Sale', titleX, PAGE_HEIGHT - 84, 8.5, {
        color: mix(WHITE, DARK, 0.35),
        maxWidth: titleMax,
      });
      text('DASHBOARD PENJUALAN', right, PAGE_HEIGHT - 52, 8, {
        bold: true,
        color: mix(WHITE, DARK, 0.2),
        align: 'right',
      });
      text(`Periode ${data.period.label}`, right, PAGE_HEIGHT - 70, 8.5, {
        color: mix(WHITE, DARK, 0.35),
        align: 'right',
      });
      text(formatDateTime(data.generatedAt), right, PAGE_HEIGHT - 88, 9, {
        bold: true,
        color: WHITE,
        align: 'right',
      });
      text(`${dateKeyToLabel(data.period.from)} - ${dateKeyToLabel(data.period.to)}`, right, PAGE_HEIGHT - 104, 8, {
        color: mix(WHITE, DARK, 0.35),
        align: 'right',
      });
    }
  };

  // Watermark logo transparan di tengah tiap halaman (sudah dipudarkan).
  const drawWatermark = () => {
    if (!logo) return;
    const area = 300;
    const scale = Math.min(area / logo.watermarkWidth, area / logo.watermarkHeight);
    const w = Math.max(1, logo.watermarkWidth * scale);
    const h = Math.max(1, logo.watermarkHeight * scale);
    const x = (PAGE_WIDTH - w) / 2;
    const top = PAGE_HEIGHT / 2 + h / 2;
    add(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(top - h)} cm /Wm Do Q\n`);
  };

  const startPage = (slim: boolean) => {
    if (appearance) rect(0, PAGE_HEIGHT, PAGE_WIDTH, PAGE_HEIGHT, paper);
    drawHeader(slim);
    drawWatermark();
    y = PAGE_HEIGHT - (slim ? 74 : 146) - 30;
  };

  const newPage = () => {
    pages.push(ops);
    ops = '';
    startPage(true);
  };

  const ensure = (height: number) => {
    if (y - height < FOOTER_H + 16) newPage();
  };

  const sectionTitle = (title: string, meta?: string) => {
    ensure(40);
    rounded(MARGIN, y, 3.4, 13, 1.7, accent);
    text(title, MARGIN + 10, y - 10, 11.5, { bold: true });
    if (meta) {
      text(meta, right, y - 10, 8, { color: MUTED, align: 'right' });
    }
    y -= 22;
  };

  const table = (
    columns: PdfColumn[],
    rows: { cells: string[]; bold?: boolean; tone?: 'normal' | 'total' }[],
  ) => {
    const drawHead = () => {
      ensure(28);
      rect(MARGIN, y, CONTENT_W, 21, DARK);
      let x = MARGIN;
      columns.forEach((column) => {
        const cx =
          column.align === 'right'
            ? x + column.width - 8
            : column.align === 'center'
              ? x + column.width / 2
              : x + 8;
        text(column.label, cx, y - 14, 7.6, {
          bold: true,
          color: WHITE,
          align: column.align ?? 'left',
          maxWidth: column.width - 14,
        });
        x += column.width;
      });
      y -= 21;
    };

    drawHead();
    if (rows.length === 0) {
      text('Belum ada data pada periode ini.', MARGIN + 8, y - 13, 8.5, { color: MUTED });
      y -= 22;
      return;
    }

    rows.forEach((row, index) => {
      if (y - 19 < FOOTER_H + 16) {
        newPage();
        drawHead();
      }
      const total = row.tone === 'total';
      if (total) rect(MARGIN, y, CONTENT_W, 19, accentSoft);
      else if (index % 2 === 1) rect(MARGIN, y, CONTENT_W, 19, zebra);
      line(MARGIN, y - 19, right, y - 19, total ? accentLine : LINE, 0.4);
      let x = MARGIN;
      columns.forEach((column, columnIndex) => {
        const value = row.cells[columnIndex] ?? '';
        const cx =
          column.align === 'right'
            ? x + column.width - 8
            : column.align === 'center'
              ? x + column.width / 2
              : x + 8;
        text(value, cx, y - 13, 8.2, {
          bold: Boolean(row.bold) || total,
          align: column.align ?? 'left',
          maxWidth: column.width - 14,
          color: total ? mix(accent, DARK, 0.3) : DARK,
        });
        x += column.width;
      });
      y -= 19;
    });
  };

  startPage(false);

  // ---------- Kartu KPI ----------
  const cardGap = 10;
  const cardW = (CONTENT_W - cardGap * 3) / 4;
  const cardH = 62;
  data.kpis.slice(0, 8).forEach((kpi, index) => {
    const row = Math.floor(index / 4);
    const column = index % 4;
    const x = MARGIN + column * (cardW + cardGap);
    const top = y - row * (cardH + cardGap);
    rounded(x, top, cardW, cardH, 10, accentFaint);
    rounded(x, top, cardW, 3, 1.5, accent);
    text(kpi.label.toUpperCase(), x + 11, top - 20, 6.4, {
      bold: true,
      color: mix(accent, DARK, 0.42),
      maxWidth: cardW - 20,
    });
    // Nilai panjang (mis. "Rp 15.000 / Rp 0") dikecilkan agar tidak terpotong.
    const valueSize = textWidth(kpi.value, 12.5, true) > cardW - 22 ? 9.6 : 12.5;
    text(kpi.value, x + 11, top - 40, valueSize, { bold: true, maxWidth: cardW - 20 });
    text(kpi.note, x + 11, top - 52, 6.4, { color: MUTED, maxWidth: cardW - 20 });
  });
  y -= (cardH + cardGap) * 2 - cardGap + 14;

  // ---------- Grafik omzet harian ----------
  sectionTitle('Tren omzet harian', 'minggu ini');
  const chartH = 108;
  ensure(chartH + 16);
  rounded(MARGIN, y, CONTENT_W, chartH, 12, cardBg);
  const chartTop = y - 26;
  const chartBaseline = y - chartH + 26;
  const chartAreaH = chartTop - chartBaseline;
  const maxDaily = Math.max(1, ...data.daily.map((row) => row.revenue));
  const slot = (CONTENT_W - 28) / Math.max(1, data.daily.length);
  const barW = Math.min(34, slot * 0.52);
  data.daily.forEach((row, index) => {
    const x = MARGIN + 14 + index * slot + (slot - barW) / 2;
    const ratio = row.revenue / maxDaily;
    const barH = Math.max(2, ratio * chartAreaH);
    // Batang tumbuh ke atas dari garis dasar (koordinat PDF naik ke atas).
    rounded(x, chartTop, barW, chartAreaH, barW / 2, mix(DARK, WHITE, 0.93));
    rounded(
      x,
      chartBaseline + barH,
      barW,
      barH,
      barW / 2,
      index === data.daily.length - 1 ? accent : mix(accent, WHITE, 0.35),
    );
    text(shortRupiah(row.revenue), x + barW / 2, chartBaseline + barH + 6, 6.4, {
      align: 'center',
      color: MUTED,
      bold: true,
      maxWidth: slot,
    });
    text(row.label.split(' ')[0], x + barW / 2, chartBaseline - 13, 6.6, {
      align: 'center',
      color: MUTED,
      maxWidth: slot,
    });
  });
  y -= chartH + 18;

  // ---------- Tabel harian ----------
  sectionTitle('Rekap harian', 'transaksi, omzet, dan laba minggu ini');
  table(
    [
      { label: 'Tanggal', width: 150 },
      { label: 'Transaksi', width: 80, align: 'right' },
      { label: 'Omzet', width: 110, align: 'right' },
      { label: 'Rata-rata', width: 90, align: 'right' },
      { label: 'Laba kotor', width: 85, align: 'right' },
    ],
    [
      ...data.daily.map((row) => ({
        cells: [
          row.label,
          String(row.count),
          rupiah(row.revenue),
          rupiah(row.avgTicket),
          rupiah(row.profit),
        ],
      })),
      {
        cells: [
          'Total minggu ini',
          String(data.daily.reduce((sum, row) => sum + row.count, 0)),
          rupiah(data.daily.reduce((sum, row) => sum + row.revenue, 0)),
          rupiah(
            data.daily.reduce((sum, row) => sum + row.revenue, 0) /
              Math.max(1, data.daily.reduce((sum, row) => sum + row.count, 0)),
          ),
          rupiah(data.daily.reduce((sum, row) => sum + row.profit, 0)),
        ],
        tone: 'total' as const,
      },
    ],
  );
  y -= 16;

  // ---------- Tabel mingguan ----------
  sectionTitle('Rekap mingguan', `periode ${data.period.label}`);
  table(
    [
      { label: 'Minggu', width: 190 },
      { label: 'Transaksi', width: 70, align: 'right' },
      { label: 'Omzet', width: 95, align: 'right' },
      { label: 'Rata-rata', width: 85, align: 'right' },
      { label: 'Laba kotor', width: 75, align: 'right' },
    ],
    data.weekly.map((row) => ({
      cells: [row.label, String(row.count), rupiah(row.revenue), rupiah(row.avgTicket), rupiah(row.profit)],
    })),
  );
  y -= 16;

  // ---------- Grafik laba mingguan ----------
  sectionTitle('Tren laba mingguan', 'laba kotor per minggu');
  const weekChartH = 104;
  ensure(weekChartH + 16);
  rounded(MARGIN, y, CONTENT_W, weekChartH, 12, cardBg);
  const weekTop = y - 26;
  const weekBase = y - weekChartH + 26;
  const weekArea = weekTop - weekBase;
  const maxWeek = Math.max(1, ...data.weekly.map((row) => row.profit));
  const weekSlot = (CONTENT_W - 28) / Math.max(1, data.weekly.length);
  const weekBar = Math.min(34, weekSlot * 0.52);
  data.weekly.forEach((row, index) => {
    const x = MARGIN + 14 + index * weekSlot + (weekSlot - weekBar) / 2;
    const barH = Math.max(2, (row.profit / maxWeek) * weekArea);
    rounded(x, weekTop, weekBar, weekArea, weekBar / 2, mix(DARK, WHITE, 0.93));
    rounded(
      x,
      weekBase + barH,
      weekBar,
      barH,
      weekBar / 2,
      index === data.weekly.length - 1 ? accent : mix(accent, WHITE, 0.4),
    );
    text(shortRupiah(row.profit), x + weekBar / 2, weekBase + barH + 6, 6.4, {
      align: 'center',
      color: MUTED,
      bold: true,
      maxWidth: weekSlot,
    });
    text(row.label, x + weekBar / 2, weekBase - 13, 6.2, {
      align: 'center',
      color: MUTED,
      maxWidth: weekSlot,
    });
  });
  y -= weekChartH + 18;

  // ---------- Kategori ----------
  sectionTitle('Rekap kategori', 'porsi omzet per kategori');
  table(
    [
      { label: 'Kategori', width: 200 },
      { label: 'Terjual', width: 90, align: 'right' },
      { label: 'Omzet', width: 130, align: 'right' },
      { label: 'Porsi', width: 95, align: 'right' },
    ],
    data.categories.map((row) => ({
      cells: [row.category, `${row.qty} unit`, rupiah(row.revenue), `${row.share.toFixed(1)}%`],
    })),
  );
  y -= 16;

  // ---------- Produk terlaris ----------
  sectionTitle('Produk terlaris', '15 produk teratas pada periode ini');
  table(
    [
      { label: '#', width: 30, align: 'center' },
      { label: 'Produk', width: 225 },
      { label: 'Terjual', width: 70, align: 'right' },
      { label: 'Omzet', width: 100, align: 'right' },
      { label: 'Laba kotor', width: 90, align: 'right' },
    ],
    data.products.map((row, index) => ({
      cells: [
        String(index + 1),
        row.name,
        `${row.qty} unit`,
        rupiah(row.revenue),
        rupiah(row.profit),
      ],
    })),
  );
  y -= 16;

  // ---------- Count schedule & count accuracy ----------
  sectionTitle('Count schedule & count accuracy', 'jadwal pesanan, gaji, WhatsApp, dan akurasi prediksi');
  const schedCards = [
    {
      label: 'Count schedule',
      value: String(data.schedules.total),
      note: `${data.schedules.due} sudah jatuh tempo`,
    },
    {
      label: 'Tepat waktu',
      value: String(data.schedules.onTime),
      note: 'selesai tepat waktu',
    },
    {
      label: 'Count accuracy',
      value:
        data.schedules.accuracy === null ? '—' : `${data.schedules.accuracy.toFixed(1)}%`,
      note: 'tepat waktu / jatuh tempo',
    },
    {
      label: 'Akurasi prediksi',
      value:
        data.schedules.forecastAccuracy === null
          ? '—'
          : `${data.schedules.forecastAccuracy.toFixed(1)}%`,
      note: 'prediksi vs laba aktual',
    },
  ];
  ensure(cardH + 16);
  schedCards.forEach((card, index) => {
    const x = MARGIN + index * (cardW + cardGap);
    rounded(x, y, cardW, cardH, 10, accentFaint);
    rounded(x, y, cardW, 3, 1.5, accent);
    text(card.label.toUpperCase(), x + 11, y - 20, 6.4, {
      bold: true,
      color: mix(accent, DARK, 0.42),
      maxWidth: cardW - 20,
    });
    text(card.value, x + 11, y - 40, 12.5, { bold: true, maxWidth: cardW - 20 });
    text(card.note, x + 11, y - 52, 6.4, { color: MUTED, maxWidth: cardW - 20 });
  });
  y -= cardH + 14;

  // Grafik akurasi per sumber jadwal (0–100%).
  if (data.schedules.sources.length > 0) {
    const schedChartH = 96;
    ensure(schedChartH + 16);
    rounded(MARGIN, y, CONTENT_W, schedChartH, 12, cardBg);
    const schedTop = y - 24;
    const schedBase = y - schedChartH + 24;
    const schedArea = schedTop - schedBase;
    const schedSlot = (CONTENT_W - 28) / Math.max(1, data.schedules.sources.length);
    const schedBar = Math.min(54, schedSlot * 0.46);
    data.schedules.sources.forEach((source, index) => {
      const x = MARGIN + 14 + index * schedSlot + (schedSlot - schedBar) / 2;
      const ratio = Math.max(0, Math.min(1, (source.accuracy ?? 0) / 100));
      const barH = Math.max(2, ratio * schedArea);
      rounded(x, schedTop, schedBar, schedArea, schedBar / 2, mix(DARK, WHITE, 0.93));
      rounded(x, schedBase + barH, schedBar, barH, schedBar / 2, accent);
      text(source.accuracy === null ? '—' : `${source.accuracy.toFixed(1)}%`, x + schedBar / 2, schedBase + barH + 6, 6.8, {
        align: 'center',
        bold: true,
        color: MUTED,
        maxWidth: schedSlot,
      });
      text(source.label, x + schedBar / 2, schedBase - 13, 6.6, {
        align: 'center',
        color: MUTED,
        maxWidth: schedSlot,
      });
    });
    y -= schedChartH + 16;
  }

  table(
    [
      { label: 'Sumber jadwal', width: 170 },
      { label: 'Jadwal', width: 70, align: 'right' },
      { label: 'Jatuh tempo', width: 90, align: 'right' },
      { label: 'Tepat waktu', width: 90, align: 'right' },
      { label: 'Akurasi', width: 85, align: 'right' },
    ],
    data.schedules.sources.map((source) => ({
      cells: [
        source.label,
        String(source.total),
        String(source.due),
        String(source.onTime),
        source.accuracy === null ? '—' : `${source.accuracy.toFixed(1)}%`,
      ],
    })),
  );
  y -= 16;

  // ---------- Detail transaksi ----------
  sectionTitle('Detail transaksi', `${data.transactions.length} transaksi pada periode ini`);
  table(
    [
      { label: 'No. Pesanan', width: 82 },
      { label: 'Waktu', width: 96 },
      { label: 'Metode', width: 40, align: 'center' },
      { label: 'Pelanggan', width: 70 },
      { label: 'Item', width: 34, align: 'right' },
      { label: 'Total', width: 97, align: 'right' },
      { label: 'Laba', width: 96, align: 'right' },
    ],
    data.transactions.map((tx) => ({
      cells: [tx.orderNo, tx.at, tx.method, tx.customer, String(tx.items), rupiah(tx.total), rupiah(tx.profit)],
    })),
  );

  y -= 16;
  ensure(30);
  line(MARGIN, y, right, y, LINE, 0.6);
  text('Dibuat otomatis oleh Kasir Pro Gen Z POS dari dashboard penjualan.', MARGIN, y - 14, 7.5, {
    color: MUTED,
  });

  pages.push(ops);

  const total = pages.length;
  const withFooter = pages.map((content, index) => {
    const footer =
      `${strokeRgb(LINE)} 0.6 w ${MARGIN} ${FOOTER_H - 6} m ${right} ${FOOTER_H - 6} l S\n` +
      `BT /F2 7.5 Tf ${fillRgb(mix(accent, DARK, 0.3))} 1 0 0 1 ${MARGIN} ${FOOTER_H - 22} Tm (${pdfText(
        'Kasir Pro Gen Z • Dashboard Penjualan',
      )}) Tj ET\n` +
      `BT /F1 7.5 Tf ${fillRgb(MUTED)} 1 0 0 1 ${MARGIN} ${FOOTER_H - 32} Tm (${pdfText(
        data.store.name,
      )}) Tj ET\n` +
      `BT /F1 7.5 Tf ${fillRgb(MUTED)} 1 0 0 1 ${right - 64} ${FOOTER_H - 22} Tm (${pdfText(
        `Halaman ${index + 1} / ${total}`,
      )}) Tj ET\n`;
    return content + footer;
  });

  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];

  let logoId = 0;
  let watermarkId = 0;
  if (logo) {
    logoId = objects.length + 1;
    objects.push(imageObject(logo.rgbHex, logo.width, logo.height));
    watermarkId = objects.length + 1;
    objects.push(
      imageObject(logo.watermarkHex, logo.watermarkWidth, logo.watermarkHeight),
    );
  }

  const pageIdBase = objects.length + 1;
  objects[1] = `<< /Type /Pages /Kids [${withFooter
    .map((_, index) => `${pageIdBase + index * 2} 0 R`)
    .join(' ')}] /Count ${withFooter.length} >>`;

  const resources = `<< /Font << /F1 3 0 R /F2 4 0 R >>${
    logo ? ` /XObject << /Logo ${logoId} 0 R /Wm ${watermarkId} 0 R >>` : ''
  } >>`;

  withFooter.forEach((content, index) => {
    const contentId = pageIdBase + index * 2 + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${resources} /Contents ${contentId} 0 R >>`,
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });

  return assemble(objects);
}

export function downloadDashboardPdf(
  data: DashboardExportData,
  logo: ExportLogo | null = null,
  appearance: DashboardAppearance | null = null,
): string {
  const bytes = buildDashboardPdf(data, logo, appearance);
  const fileName = dashboardFileName(data, 'pdf');
  downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), fileName);
  return fileName;
}
