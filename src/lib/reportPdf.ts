/**
 * PDF laporan tanpa library tambahan: PDF 1.4 yang dirakit langsung. Tampilannya
 * mengikuti warna toko (sama seperti struk): pita header berwarna, kartu ringkasan,
 * diagram batang tujuh hari, tabel bergaris, dan logo unggahan di kepala halaman.
 * Semua teks memakai font standar Helvetica sehingga tidak perlu menyematkan font.
 */
import type { StoreSettings } from '../types';
import { formatDateTime, rupiah } from './format';
import type { ReportShare } from './reportShare';

type Rgb = [number, number, number];

/** Logo yang sudah dirasterkan ke RGB mentah agar bisa ditanam di PDF. */
export type PdfLogo = { width: number; height: number; hex: string };

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 40;
const CONTENT_W = PAGE_WIDTH - MARGIN * 2;
const HEADER_H = 122;
const HEADER_SLIM_H = 66;
const FOOTER_H = 52;

const NAVY: Rgb = [0.06, 0.09, 0.16];
const MUTED: Rgb = [0.39, 0.45, 0.55];
const WHITE: Rgb = [1, 1, 1];
const LINE: Rgb = [0.89, 0.91, 0.94];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Angka koordinat/ukuran untuk operator PDF. */
function num(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2);
}

/** Komponen warna 0–1. */
function col(value: number): string {
  return clamp01(value).toFixed(3);
}

function hexRgb(hex: string, fallback: Rgb = [0.66, 0.31, 0.11]): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!match) return fallback;
  const value = parseInt(match[1], 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/** Campur dua warna; `t` adalah porsi warna kedua (0–1). */
function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function fillRgb(color: Rgb): string {
  return `${col(color[0])} ${col(color[1])} ${col(color[2])} rg`;
}

function strokeRgb(color: Rgb): string {
  return `${col(color[0])} ${col(color[1])} ${col(color[2])} RG`;
}

/** Teks PDF hanya mendukung WinAnsi, jadi emoji & tanda khusus disederhanakan. */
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

/** Perkiraan lebar teks Helvetica (cukup akurat untuk rata kanan & pemotongan). */
function textWidth(value: string, size: number): number {
  return pdfText(value).length * size * 0.52;
}

function clipText(value: string, size: number, maxWidth: number): string {
  if (textWidth(value, size) <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && textWidth(`${out}...`, size) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}

/** Perkecil ukuran huruf sampai teks muat dalam lebar yang tersedia. */
function fitFontSize(value: string, size: number, maxWidth: number, minSize = 7, factor = 0.56): number {
  let next = size;
  while (next > minSize && value.length * next * factor > maxWidth) next -= 0.5;
  return Math.max(minSize, next);
}

function wrapWords(value: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  value.split(/\s+/).filter(Boolean).forEach((word) => {
    const next = current ? `${current} ${word}` : word;
    if (!current || next.length * size * 0.56 <= maxWidth) current = next;
    else {
      lines.push(current);
      current = word;
    }
  });
  if (current) lines.push(current);
  return lines;
}

/** Nama toko panjang: perkecil huruf, lalu bungkus maksimal dua baris. */
function layoutHeaderName(
  value: string,
  maxWidth: number,
  maxSize: number,
  minSize: number,
): { size: number; lines: string[] } {
  const clean = value.trim() || 'Kasir';
  for (let size = maxSize; size >= minSize - 0.01; size -= 0.5) {
    const lines = wrapWords(clean, size, maxWidth);
    if (lines.length <= 2) {
      return { size, lines: lines.map((line) => clipText(line, size, maxWidth)) };
    }
  }
  const lines = wrapWords(clean, minSize, maxWidth);
  return {
    size: minSize,
    lines: [lines[0] ?? clean, lines.slice(1).join(' ')]
      .filter(Boolean)
      .slice(0, 2)
      .map((line) => clipText(line, minSize, maxWidth)),
  };
}

function roundRectPath(x: number, top: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, w / 2, h / 2);
  const k = radius * 0.5523;
  const left = x;
  const right = x + w;
  const bottom = top - h;
  const topY = top;
  return (
    `${left + radius} ${topY} m ` +
    `${right - radius} ${topY} l ` +
    `${right - radius + k} ${topY} ${right} ${topY - radius + k} ${right} ${topY - radius} c ` +
    `${right} ${bottom + radius} l ` +
    `${right} ${bottom + radius - k} ${right - radius + k} ${bottom} ${right - radius} ${bottom} c ` +
    `${left + radius} ${bottom} l ` +
    `${left + radius - k} ${bottom} ${left} ${bottom + radius - k} ${left} ${bottom + radius} c ` +
    `${left} ${topY - radius} l ` +
    `${left} ${topY - radius + k} ${left + radius - k} ${topY} ${left + radius} ${topY} c h`
  );
}

/** Rasterkan logo unggahan menjadi RGB mentah (maks 160 px) untuk ditanam di PDF. */
export async function rasterizeLogo(dataUrl: string, maxSize = 160): Promise<PdfLogo | null> {
  if (typeof document === 'undefined' || !dataUrl) return null;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Logo gagal dimuat.'));
    img.src = dataUrl;
  });
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Latar putih agar PNG transparan tetap terbaca di atas pita berwarna.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const bytes: string[] = [];
  for (let index = 0; index < data.length; index += 4) {
    bytes.push(
      data[index].toString(16).padStart(2, '0'),
      data[index + 1].toString(16).padStart(2, '0'),
      data[index + 2].toString(16).padStart(2, '0'),
    );
  }
  return { width, height, hex: bytes.join('').toUpperCase() };
}

type Doc = {
  add: (ops: string) => void;
  pages: string[];
  y: number;
  logo: PdfLogo | null;
};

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

/** Warna medali peringkat: emas, perak, perunggu. */
const MEDAL_FILL: Rgb[] = [
  [0.8, 0.63, 0.13],
  [0.62, 0.66, 0.7],
  [0.66, 0.46, 0.28],
];
const MEDAL_RADIUS = 5.6;
const MEDAL_INDENT = 15;

export function buildReportPdf(
  settings: StoreSettings,
  report: ReportShare,
  logo: PdfLogo | null = null,
): Uint8Array {
  const accent = hexRgb(settings.accentColor);
  const accentSoft = mix(accent, WHITE, 0.88);
  const accentFaint = mix(accent, WHITE, 0.94);
  const zebra = mix(NAVY, WHITE, 0.965);
  const right = MARGIN + CONTENT_W;

  const doc: Doc = { add: () => {}, pages: [], y: 0, logo };
  let ops = '';
  doc.add = (chunk: string) => {
    ops += chunk;
  };

  const rect = (x: number, top: number, w: number, h: number, color: Rgb) => {
    doc.add(`${fillRgb(color)} ${num(x)} ${num(top - h)} ${num(w)} ${num(h)} re f\n`);
  };

  const rounded = (x: number, top: number, w: number, h: number, r: number, color: Rgb) => {
    doc.add(`${fillRgb(color)} ${roundRectPath(x, top, w, h, r)} f\n`);
  };

  const line = (x1: number, y1: number, x2: number, y2: number, color: Rgb, width = 0.6) => {
    doc.add(
      `${num(width)} w ${strokeRgb(color)} ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S\n`,
    );
  };

  const text = (
    value: string,
    x: number,
    baseline: number,
    size: number,
    options: { bold?: boolean; color?: Rgb; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {},
  ) => {
    const color = options.color ?? NAVY;
    const safe = options.maxWidth ? clipText(value, size, options.maxWidth) : value;
    let drawX = x;
    if (options.align === 'right') drawX = x - textWidth(safe, size);
    if (options.align === 'center') drawX = x - textWidth(safe, size) / 2;
    doc.add(
      `BT /${options.bold ? 'F2' : 'F1'} ${num(size)} Tf ${fillRgb(color)} 1 0 0 1 ${num(
        drawX,
      )} ${num(baseline)} Tm (${pdfText(safe)}) Tj ET\n`,
    );
  };

  const medal = (rank: number, cx: number, cy: number) => {
    const r = MEDAL_RADIUS;
    const k = 0.5523 * r;
    const color = MEDAL_FILL[rank - 1] ?? MEDAL_FILL[MEDAL_FILL.length - 1];
    const label = String(rank);
    const labelX = cx - (label.length * 7 * 0.52) / 2;
    doc.add(
      `${fillRgb(color)} ${num(cx)} ${num(cy + r)} m ` +
        `${num(cx + k)} ${num(cy + r)} ${num(cx + r)} ${num(cy + k)} ${num(cx + r)} ${num(cy)} c ` +
        `${num(cx + r)} ${num(cy - k)} ${num(cx + k)} ${num(cy - r)} ${num(cx)} ${num(cy - r)} c ` +
        `${num(cx - k)} ${num(cy - r)} ${num(cx - r)} ${num(cy - k)} ${num(cx - r)} ${num(cy)} c ` +
        `${num(cx - r)} ${num(cy + k)} ${num(cx - k)} ${num(cy + r)} ${num(cx)} ${num(cy + r)} c f\n`,
    );
    text(label, labelX, cy - 2.4, 7, { bold: true, color: WHITE });
  };

  const brandHeading = (title: string, top: number) => {
    rounded(MARGIN, top, 3.2, 12, 1.6, accent);
    text(title, MARGIN + 10, top - 9.6, 11.5, { bold: true });
  };

  // ---------- Kepala halaman ----------
  const drawHeader = (slim: boolean) => {
    const height = slim ? HEADER_SLIM_H : HEADER_H;
    rect(0, PAGE_HEIGHT, PAGE_WIDTH, height, accent);
    // Aksen lebih gelap di tepi atas supaya pita tidak terlihat datar.
    rect(0, PAGE_HEIGHT, PAGE_WIDTH, 5, mix(accent, NAVY, 0.18));

    const plate = slim ? 36 : 54;
    const plateTop = PAGE_HEIGHT - (slim ? 15 : 26);
    const plateX = MARGIN;
    if (logo && !slim) {
      rounded(plateX, plateTop, plate, plate, 12, WHITE);
      const inset = 7;
      const area = plate - inset * 2;
      const scale = Math.min(area / logo.width, area / logo.height);
      const drawW = logo.width * scale;
      const drawH = logo.height * scale;
      const imgX = plateX + (plate - drawW) / 2;
      const imgTop = plateTop - (plate - drawH) / 2;
      doc.add(
        `q ${num(drawW)} 0 0 ${num(drawH)} ${num(imgX)} ${num(imgTop - drawH)} cm /Logo Do Q\n`,
      );
    } else if (!slim) {
      rounded(plateX, plateTop, plate, plate, 12, WHITE);
      text(
        settings.name.trim().charAt(0).toUpperCase() || 'K',
        plateX + plate / 2,
        plateTop - plate / 2 - 9,
        26,
        { bold: true, color: accent, align: 'center' },
      );
    }

    const textX = slim ? MARGIN : plateX + plate + 16;
    const headerTextW = right - textX - 150;
    const nameLayout = layoutHeaderName(settings.name, headerTextW, slim ? 12 : 18, slim ? 8.5 : 11);
    const nameGap = nameLayout.size + (slim ? 2.5 : 4);
    const nameTop = slim
      ? nameLayout.lines.length > 1
        ? PAGE_HEIGHT - 28
        : PAGE_HEIGHT - 40
      : nameLayout.lines.length > 1
        ? PAGE_HEIGHT - 42
        : PAGE_HEIGHT - 54;
    nameLayout.lines.forEach((line, index) => {
      text(line, textX, nameTop - index * nameGap, nameLayout.size, {
        bold: true,
        color: WHITE,
      });
    });
    if (!slim) {
      const tagline = settings.tagline || settings.address || 'Point of Sale';
      const tagLayout = layoutHeaderName(tagline, headerTextW, 8.5, 7);
      const lastBaseline = nameTop - (nameLayout.lines.length - 1) * nameGap;
      const tagFirst = lastBaseline - (nameLayout.lines.length > 1 ? 15 : 20);
      const tagGap = tagLayout.size + 3;
      tagLayout.lines.forEach((line, index) => {
        text(line, textX, tagFirst - index * tagGap, tagLayout.size, {
          color: mix(WHITE, accent, 0.28),
        });
      });
    }

    text('LAPORAN PENJUALAN', right, PAGE_HEIGHT - (slim ? 30 : 42), 7.5, {
      color: mix(WHITE, accent, 0.24),
      align: 'right',
    });
    text(formatDateTime(report.generatedAt), right, PAGE_HEIGHT - (slim ? 46 : 60), 9, {
      bold: true,
      color: WHITE,
      align: 'right',
    });
  };

  const startPage = (slim: boolean) => {
    drawHeader(slim);
    doc.y = PAGE_HEIGHT - (slim ? HEADER_SLIM_H : HEADER_H) - 28;
  };

  const newPage = () => {
    doc.pages.push(ops);
    ops = '';
    startPage(true);
  };

  const ensure = (height: number) => {
    if (doc.y - height < FOOTER_H + 16) newPage();
  };

  startPage(false);

  // ---------- Kartu ringkasan ----------
  const cards: [string, string][] = [
    ['OMZET', rupiah(report.revenue)],
    ['TRANSAKSI', `${report.count}`],
    ['ITEM TERJUAL', `${report.items}`],
    ['RATA-RATA', rupiah(report.avgTicket)],
  ];
  const gap = 10;
  const cardW = (CONTENT_W - gap * (cards.length - 1)) / cards.length;
  const cardH = 62;
  cards.forEach(([label, value], index) => {
    const x = MARGIN + index * (cardW + gap);
    rounded(x, doc.y, cardW, cardH, 9, accentFaint);
    rounded(x, doc.y, 3, cardH, 1.5, accent);
    text(label, x + 12, doc.y - 20, 6.6, { color: MUTED });
    const valueSize = fitFontSize(value, 13, cardW - 20, 8, 0.56);
    text(value, x + 12, doc.y - 43, valueSize, { bold: true });
  });
  doc.y -= cardH + 26;

  // ---------- Laba / rugi ----------
  ensure(140);
  brandHeading('Laba / Rugi', doc.y);
  doc.y -= 16;

  const profitRows: [string, string][] = [
    ['Laba kotor (omzet - modal)', rupiah(report.profit)],
    ['Diskon diberikan', `-${rupiah(report.discount)}`],
    ['Pajak dipungut', rupiah(report.tax)],
    ['Tip kasir', rupiah(report.tip)],
    ['Pengeluaran tercatat', `-${rupiah(report.expense)}`],
  ];
  profitRows.forEach(([label, value], index) => {
    const rowTop = doc.y;
    if (index % 2 === 0) rect(MARGIN, rowTop, CONTENT_W, 19, zebra);
    text(label, MARGIN + 10, rowTop - 13, 9, { color: MUTED });
    const valueSize = fitFontSize(value, 9, CONTENT_W - 180, 7, 0.56);
    text(value, right - 10, rowTop - 13, valueSize, { bold: true, align: 'right' });
    doc.y -= 19;
  });
  doc.y -= 8;
  rounded(MARGIN, doc.y, CONTENT_W, 44, 9, accentSoft);
  text('LABA BERSIH', MARGIN + 14, doc.y - 19, 7.5, { color: mix(accent, NAVY, 0.35) });
  text('Setelah pengeluaran tercatat', MARGIN + 14, doc.y - 33, 8, { color: MUTED });
  const netText = rupiah(report.netProfit);
  text(netText, right - 14, doc.y - 29, fitFontSize(netText, 16, CONTENT_W - 230, 10, 0.56), {
    bold: true,
    color: mix(accent, NAVY, 0.25),
    align: 'right',
  });
  doc.y -= 44 + 26;

  // ---------- Metode pembayaran ----------
  ensure(90);
  brandHeading('Metode pembayaran', doc.y);
  doc.y -= 22;
  if (report.payments.length === 0) {
    text('Belum ada pembayaran.', MARGIN, doc.y, 9, { color: MUTED });
    doc.y -= 22;
  } else {
    report.payments.forEach((payment, index) => {
      const rowTop = doc.y;
      if (index % 2 === 0) rect(MARGIN, rowTop, CONTENT_W, 20, zebra);
      text(payment.label, MARGIN + 10, rowTop - 14, 9);
      const payText = `${payment.count} transaksi  •  ${rupiah(payment.amount)}`;
      text(
        clipText(payText, fitFontSize(payText, 9, CONTENT_W - 150, 7, 0.54), CONTENT_W - 150),
        right - 10,
        rowTop - 14,
        fitFontSize(payText, 9, CONTENT_W - 150, 7, 0.54),
        { color: MUTED, align: 'right' },
      );
      doc.y -= 20;
    });
  }
  doc.y -= 26;

  // ---------- Tujuh hari terakhir (diagram batang) ----------
  ensure(150);
  brandHeading('Tujuh hari terakhir', doc.y);
  doc.y -= 26;
  const maxDay = Math.max(1, ...report.days.map((day) => day.revenue));
  const chartTextW = 170;
  const barMaxW = CONTENT_W - 92 - chartTextW - 10;
  report.days.forEach((day) => {
    const rowTop = doc.y;
    text(day.label, MARGIN, rowTop - 9, 8.5, { color: MUTED, maxWidth: 86 });
    const barW = Math.max(2, (day.revenue / maxDay) * barMaxW);
    rounded(MARGIN + 92, rowTop, barMaxW, 9, 4.5, mix(NAVY, WHITE, 0.94));
    rounded(MARGIN + 92, rowTop, barW, 9, 4.5, accent);
    const chartText = `${rupiah(day.revenue)}  •  laba ${rupiah(day.profit)}`;
    const chartSize = fitFontSize(chartText, 8, chartTextW, 6.2, 0.56);
    text(clipText(chartText, chartSize, chartTextW), right, rowTop - 9, chartSize, {
      bold: true,
      align: 'right',
    });
    doc.y -= 20;
  });
  doc.y -= 16;

  // ---------- Produk terlaris ----------
  ensure(110);
  brandHeading('Produk terlaris', doc.y);
  doc.y -= 24;
  if (report.top.length === 0) {
    text('Belum ada penjualan.', MARGIN, doc.y, 9, { color: MUTED });
    doc.y -= 22;
  } else {
    report.top.forEach((product, index) => {
      const rowTop = doc.y;
      if (index % 2 === 0) rect(MARGIN, rowTop, CONTENT_W, 22, zebra);
      const rank = index + 1;
      if (rank <= 3) medal(rank, MARGIN + 16, rowTop - 11);
      else text(`${rank}.`, MARGIN + 12, rowTop - 14.5, 8.5, { color: MUTED });
      text(product.name, MARGIN + MEDAL_INDENT + 12, rowTop - 14.5, 9, {
        maxWidth: CONTENT_W - 230,
      });
      const topText = `${product.qty} unit  •  ${rupiah(product.revenue)}`;
      const topSize = fitFontSize(topText, 9, CONTENT_W - 330, 7, 0.56);
      text(topText, right - 10, rowTop - 14.5, topSize, {
        bold: true,
        align: 'right',
        maxWidth: CONTENT_W - 330,
      });
      doc.y -= 22;
    });
  }
  doc.y -= 24;

  // ---------- Transaksi terbaru ----------
  ensure(110);
  brandHeading('Transaksi terbaru', doc.y);
  doc.y -= 24;
  if (report.recent.length === 0) {
    text('Belum ada transaksi.', MARGIN, doc.y, 9, { color: MUTED });
    doc.y -= 22;
  } else {
    report.recent.forEach((tx, index) => {
      const rowTop = doc.y;
      if (index % 2 === 0) rect(MARGIN, rowTop, CONTENT_W, 20, zebra);
      text(`${tx.orderNo}${tx.unpaid ? '  (piutang)' : ''}`, MARGIN + 10, rowTop - 14, 8.5, {
        maxWidth: CONTENT_W - 210,
      });
      const recentText = `${tx.method}  •  ${rupiah(tx.total)}`;
      const recentSize = fitFontSize(recentText, 8.5, CONTENT_W - 340, 7, 0.56);
      text(recentText, right - 10, rowTop - 14, recentSize, {
        bold: true,
        align: 'right',
        maxWidth: CONTENT_W - 340,
      });
      doc.y -= 20;
    });
  }

  doc.y -= 18;
  ensure(34);
  line(MARGIN, doc.y, right, doc.y, LINE, 0.6);
  text('Dibuat otomatis oleh Kasir Pro Gen Z POS.', MARGIN, doc.y - 14, 7.5, { color: MUTED });
  doc.y -= 24;

  doc.pages.push(ops);

  // ---------- Kaki halaman & nomor halaman ----------
  const total = doc.pages.length;
  doc.pages = doc.pages.map((content, index) => {
    const pageLabel = `Halaman ${index + 1} / ${total}`;
    const pageLabelW = textWidth(pageLabel, 7.5) * 1.06;
    const footerLeft = clipText(
      `${settings.name}  •  Laporan Penjualan`,
      7.5,
      CONTENT_W - pageLabelW - 16,
    );
    const footer =
      `${strokeRgb(LINE)} 0.6 w ${MARGIN} ${FOOTER_H - 8} m ${right} ${FOOTER_H - 8} l S\n` +
      `BT /F1 7.5 Tf ${fillRgb(MUTED)} 1 0 0 1 ${MARGIN} ${FOOTER_H - 22} Tm (${pdfText(footerLeft)}) Tj ET\n` +
      `BT /F1 7.5 Tf ${fillRgb(MUTED)} 1 0 0 1 ${num(right - pageLabelW)} ${FOOTER_H - 22} Tm (${pdfText(
        pageLabel,
      )}) Tj ET\n`;
    return content + footer;
  });

  // ---------- Rakit objek PDF ----------
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '', // diisi setelah jumlah halaman diketahui
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];

  let logoId = 0;
  if (logo) {
    const stream = `${logo.hex}>`;
    logoId = objects.length + 1;
    objects.push(
      `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }

  const pageIdBase = objects.length + 1;
  objects[1] = `<< /Type /Pages /Kids [${doc.pages
    .map((_, index) => `${pageIdBase + index * 2} 0 R`)
    .join(' ')}] /Count ${doc.pages.length} >>`;

  const resources = `<< /Font << /F1 3 0 R /F2 4 0 R >>${
    logoId ? ` /XObject << /Logo ${logoId} 0 R >>` : ''
  } >>`;

  doc.pages.forEach((content, index) => {
    const contentId = pageIdBase + index * 2 + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${resources} /Contents ${contentId} 0 R >>`,
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });

  return assemble(objects);
}

export async function downloadReportPdf(settings: StoreSettings, report: ReportShare): Promise<string> {
  let logo: PdfLogo | null = null;
  if (settings.qrisLogo) {
    try {
      logo = await rasterizeLogo(settings.qrisLogo);
    } catch {
      logo = null;
    }
  }
  const bytes = buildReportPdf(settings, report, logo);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const fileName = `laporan-${report.generatedAt.slice(0, 10)}.pdf`;
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return fileName;
}
