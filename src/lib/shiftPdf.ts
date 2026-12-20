/**
 * PDF rekap shift tanpa library tambahan: PDF 1.4 yang dirakit langsung,
 * memuat ringkasan shift dan rekonsiliasi laci (modal awal, tunai tercatat,
 * acuan laci, uang dihitung, selisih). Siap dicetak dan diarsipkan.
 */
import type { StoreSettings } from '../types';
import { formatDateTime, rupiah } from './format';
import { rasterizeLogo, type PdfLogo } from './reportPdf';

type Rgb = [number, number, number];

export type ShiftRecapPdfData = {
  status: 'active' | 'closed';
  cashier: string;
  startedAt: number;
  endedAt?: number;
  generatedAt: string;
  transactions: number;
  revenue: number;
  cash: number;
  qris: number;
  transfer: number;
  change: number;
  profit: number;
  expense: number;
  openingCash: number;
  expectedCash: number;
  countedCash?: number;
  difference?: number;
};

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 40;
const CONTENT_W = PAGE_WIDTH - MARGIN * 2;
const FOOTER_H = 48;

const NAVY: Rgb = [0.06, 0.09, 0.16];
const MUTED: Rgb = [0.39, 0.45, 0.55];
const WHITE: Rgb = [1, 1, 1];
const LINE: Rgb = [0.89, 0.91, 0.94];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function num(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2);
}

function col(value: number): string {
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
  return `${col(color[0])} ${col(color[1])} ${col(color[2])} rg`;
}

function strokeRgb(color: Rgb): string {
  return `${col(color[0])} ${col(color[1])} ${col(color[2])} RG`;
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

function textWidth(value: string, size: number): number {
  return pdfText(value).length * size * 0.52;
}

function clipText(value: string, size: number, maxWidth: number): string {
  if (textWidth(value, size) <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && textWidth(`${out}...`, size) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}

function roundRectPath(x: number, top: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, w / 2, h / 2);
  const k = radius * 0.5523;
  const left = x;
  const right = x + w;
  const bottom = top - h;
  return (
    `${left + radius} ${top} m ` +
    `${right - radius} ${top} l ` +
    `${right - radius + k} ${top} ${right} ${top - radius + k} ${right} ${top - radius} c ` +
    `${right} ${bottom + radius} l ` +
    `${right} ${bottom + radius - k} ${right - radius + k} ${bottom} ${right - radius} ${bottom} c ` +
    `${left + radius} ${bottom} l ` +
    `${left + radius - k} ${bottom} ${left} ${bottom + radius - k} ${left} ${bottom + radius} c ` +
    `${left} ${top - radius} l ` +
    `${left} ${top - radius + k} ${left + radius - k} ${top} ${left + radius} ${top} c h`
  );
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

function shiftDuration(from: number, to: number): string {
  const minutes = Math.max(0, Math.round((to - from) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${rest} menit`;
  return `${hours} jam ${rest} menit`;
}

function differenceLabel(difference: number | undefined): string {
  if (difference === undefined || !Number.isFinite(difference)) return 'Belum ada (shift masih aktif)';
  const rounded = Math.round(difference);
  if (rounded === 0) return 'Pas (Rp 0)';
  return rounded > 0 ? `Lebih ${rupiah(rounded)}` : `Kurang ${rupiah(Math.abs(rounded))}`;
}

export function buildShiftRecapPdf(
  settings: StoreSettings,
  data: ShiftRecapPdfData,
  logo: PdfLogo | null = null,
): Uint8Array {
  const accent = hexRgb(settings.accentColor);
  const accentSoft = mix(accent, WHITE, 0.9);
  const accentFaint = mix(accent, WHITE, 0.95);
  const zebra = mix(NAVY, WHITE, 0.965);
  const right = MARGIN + CONTENT_W;
  let ops = '';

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
    options: { bold?: boolean; color?: Rgb; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {},
  ) => {
    const color = options.color ?? NAVY;
    const safe = options.maxWidth ? clipText(value, size, options.maxWidth) : value;
    let drawX = x;
    if (options.align === 'right') drawX = x - textWidth(safe, size);
    if (options.align === 'center') drawX = x - textWidth(safe, size) / 2;
    add(
      `BT /${options.bold ? 'F2' : 'F1'} ${num(size)} Tf ${fillRgb(color)} 1 0 0 1 ${num(
        drawX,
      )} ${num(baseline)} Tm (${pdfText(safe)}) Tj ET\n`,
    );
  };
  const brandHeading = (title: string, top: number) => {
    rounded(MARGIN, top, 3.2, 12, 1.6, accent);
    text(title, MARGIN + 10, top - 9.6, 11.5, { bold: true });
  };

  // ---------- Kepala halaman ----------
  const HEADER_H = 112;
  rect(0, PAGE_HEIGHT, PAGE_WIDTH, HEADER_H, accent);
  rect(0, PAGE_HEIGHT, PAGE_WIDTH, 5, mix(accent, NAVY, 0.18));

  const plate = 48;
  const plateTop = PAGE_HEIGHT - 26;
  if (logo) {
    rounded(MARGIN, plateTop, plate, plate, 11, WHITE);
    const inset = 6;
    const area = plate - inset * 2;
    const scale = Math.min(area / logo.width, area / logo.height);
    const drawW = logo.width * scale;
    const drawH = logo.height * scale;
    const imgX = MARGIN + (plate - drawW) / 2;
    const imgTop = plateTop - (plate - drawH) / 2;
    add(`q ${num(drawW)} 0 0 ${num(drawH)} ${num(imgX)} ${num(imgTop - drawH)} cm /Logo Do Q\n`);
  } else {
    rounded(MARGIN, plateTop, plate, plate, 11, WHITE);
    text(settings.name.trim().charAt(0).toUpperCase() || 'K', MARGIN + plate / 2, plateTop - 31, 24, {
      bold: true,
      color: accent,
      align: 'center',
    });
  }

  const textX = MARGIN + plate + 14;
  const headerTextW = right - textX - 110;
  const storeName = settings.name.trim() || 'Kasir';
  // Nama toko panjang: perkecil ukuran huruf, lalu bungkus menjadi dua baris
  // supaya tidak terpotong dan tidak menabrak judul di kanan.
  let nameSize = 17;
  let nameLines: string[] = [storeName];
  if (textWidth(storeName, nameSize) > headerTextW) {
    const smaller = [16, 15, 14, 13, 12, 11].find((size) => textWidth(storeName, size) <= headerTextW);
    if (smaller) {
      nameSize = smaller;
    } else {
      nameSize = 12.5;
      const lines: string[] = [];
      let current = '';
      storeName.split(/\s+/).forEach((word) => {
        const next = current ? `${current} ${word}` : word;
        if (current && textWidth(next, nameSize) > headerTextW) {
          lines.push(current);
          current = word;
        } else {
          current = next;
        }
      });
      if (current) lines.push(current);
      nameLines = lines.slice(0, 2).map((line) => clipText(line, nameSize, headerTextW));
    }
  }
  const nameBaseline = PAGE_HEIGHT - 44;
  nameLines.forEach((line, index) => {
    text(line, textX, nameBaseline - index * (nameSize + 4), nameSize, {
      bold: true,
      color: WHITE,
      maxWidth: headerTextW,
    });
  });
  const subBaseline = nameBaseline - (nameLines.length - 1) * (nameSize + 4) - 19;
  const tagline = settings.tagline || settings.address || 'Point of Sale';
  let tagSize = 8.5;
  while (tagSize > 7 && textWidth(tagline, tagSize) > headerTextW) tagSize -= 0.5;
  text(clipText(tagline, tagSize, headerTextW), textX, subBaseline, tagSize, {
    color: mix(WHITE, accent, 0.28),
  });
  if (settings.phone) {
    text(settings.phone, textX, subBaseline - 15, 8, {
      color: mix(WHITE, accent, 0.28),
      maxWidth: headerTextW,
    });
  }
  text('LAPORAN REKAP SHIFT', right, PAGE_HEIGHT - 38, 8, {
    color: mix(WHITE, accent, 0.24),
    align: 'right',
  });
  text(formatDateTime(data.generatedAt), right, PAGE_HEIGHT - 56, 9.5, {
    bold: true,
    color: WHITE,
    align: 'right',
  });
  text(data.status === 'closed' ? 'Shift selesai' : 'Shift aktif', right, PAGE_HEIGHT - 74, 8.5, {
    color: WHITE,
    align: 'right',
  });

  let y = PAGE_HEIGHT - HEADER_H - 26;

  // ---------- Informasi shift ----------
  brandHeading('Informasi Shift', y);
  y -= 24;
  const info: [string, string][] = [
    ['Kasir', data.cashier || settings.cashier || 'Kasir'],
    ['Status shift', data.status === 'closed' ? 'Selesai (sudah ditutup)' : 'Masih berjalan'],
    ['Mulai', formatDateTime(new Date(data.startedAt).toISOString())],
  ];
  if (data.endedAt) info.push(['Selesai', formatDateTime(new Date(data.endedAt).toISOString())]);
  info.push([
    'Durasi',
    shiftDuration(data.startedAt, data.endedAt ?? new Date(data.generatedAt).getTime()),
  ]);
  info.push(['Jumlah transaksi', `${data.transactions} transaksi`]);

  info.forEach(([label, value], index) => {
    const rowTop = y;
    if (index % 2 === 0) rect(MARGIN, rowTop, CONTENT_W, 20, zebra);
    text(label, MARGIN + 10, rowTop - 13.5, 8.5, { color: MUTED });
    text(value, right - 10, rowTop - 13.5, 9, { bold: true, align: 'right', maxWidth: CONTENT_W - 170 });
    y -= 20;
  });

  y -= 18;

  // ---------- Kartu ringkasan ----------
  const netProfit = data.profit - data.expense;
  const cards: { label: string; value: string; sub: string }[] = [
    { label: 'Omzet shift', value: rupiah(data.revenue), sub: `${data.transactions} transaksi` },
    { label: 'Laba kotor', value: rupiah(data.profit), sub: 'Setelah harga modal' },
    {
      label: 'Laba bersih',
      value: rupiah(netProfit),
      sub: `Pengeluaran ${rupiah(data.expense)}`,
    },
    { label: 'Tunai tercatat', value: rupiah(data.cash), sub: 'Masuk laci kasir' },
  ];
  const gap = 10;
  const cardW = (CONTENT_W - gap * 3) / 4;
  const cardH = 56;
  cards.forEach((card, index) => {
    const x = MARGIN + index * (cardW + gap);
    rounded(x, y, cardW, cardH, 8, accentSoft);
    text(card.label, x + 9, y - 15, 7.3, { color: MUTED, maxWidth: cardW - 18 });
    text(card.value, x + 9, y - 32, 11, { bold: true, maxWidth: cardW - 18 });
    text(card.sub, x + 9, y - 46, 6.8, { color: MUTED, maxWidth: cardW - 18 });
  });
  y -= cardH + 22;

  // ---------- Rekap pembayaran ----------
  brandHeading('Rekap Pembayaran', y);
  y -= 23;
  const payments: [string, string][] = [
    ['Tunai', rupiah(data.cash)],
    ['QRIS', rupiah(data.qris)],
    ['Transfer', rupiah(data.transfer)],
    ['Kembalian diberikan', rupiah(data.change)],
  ];
  payments.forEach(([label, value], index) => {
    const rowTop = y;
    if (index % 2 === 0) rect(MARGIN, rowTop, CONTENT_W, 19, zebra);
    text(label, MARGIN + 10, rowTop - 13, 8.8);
    text(value, right - 10, rowTop - 13, 8.8, { bold: true, align: 'right' });
    y -= 19;
  });

  y -= 18;

  // ---------- Rekonsiliasi laci kasir ----------
  brandHeading('Rekonsiliasi Laci Kasir', y);
  y -= 22;
  const panelTop = y;
  const recRows: { label: string; value: string; strong?: boolean }[] = [
    {
      label: 'Modal awal laci (modal kembalian saat Buka Kasir)',
      value: rupiah(data.openingCash),
    },
    { label: 'Tunai tercatat (transaksi tunai shift)', value: rupiah(data.cash) },
    {
      label: 'Acuan tunai laci (modal awal + tunai)',
      value: rupiah(data.expectedCash),
      strong: true,
    },
    {
      label: 'Uang tunai dihitung saat Tutup Kasir',
      value:
        data.status === 'closed' && data.countedCash !== undefined
          ? rupiah(data.countedCash)
          : 'Belum dihitung',
      strong: data.status === 'closed',
    },
  ];
  const recRowH = 22;
  const recPanelH = 14 + recRows.length * recRowH + 34 + 30;
  rounded(MARGIN, panelTop, CONTENT_W, recPanelH, 10, accentFaint);
  let ry = panelTop - 10;
  recRows.forEach((row, index) => {
    const baseline = ry - 15;
    if (index === 2) rect(MARGIN + 8, ry, CONTENT_W - 16, recRowH - 3, accentSoft);
    text(row.label, MARGIN + 16, baseline, 8.8, {
      bold: row.strong,
      maxWidth: CONTENT_W - 160,
    });
    text(row.value, right - 16, baseline, 9.2, {
      bold: row.strong,
      align: 'right',
      maxWidth: 130,
    });
    ry -= recRowH;
  });

  const differenceText = differenceLabel(data.status === 'closed' ? data.difference : undefined);
  const diffValue =
    data.status === 'closed' &&
    data.difference !== undefined &&
    Number.isFinite(data.difference) &&
    Math.round(data.difference) === 0;
  const verdict =
    data.status !== 'closed'
      ? 'Rekonsiliasi tersedia setelah Tutup Kasir.'
      : diffValue
        ? 'Uang laci sesuai acuan (selisih Rp 0).'
        : 'Ada selisih antara uang dihitung dan acuan laci.';
  rounded(MARGIN + 8, ry + 2, CONTENT_W - 16, 27, 5, data.status !== 'closed' ? LINE : diffValue ? [0.86, 0.95, 0.89] : accent);
  text(
    'Selisih rekonsiliasi',
    MARGIN + 16,
    ry - 15,
    9.2,
    {
      bold: true,
      color: data.status !== 'closed' ? MUTED : diffValue ? NAVY : WHITE,
    },
  );
  text(differenceText, right - 16, ry - 15, 10, {
    bold: true,
    align: 'right',
    color: data.status !== 'closed' ? MUTED : diffValue ? NAVY : WHITE,
  });
  ry -= 34;
  text(verdict, MARGIN + 16, ry, 7.8, { color: MUTED, maxWidth: CONTENT_W - 32 });
  ry -= 13;
  text(
    'Rumus: selisih = uang tunai dihitung - acuan tunai laci (modal awal + tunai).',
    MARGIN + 16,
    ry,
    7.5,
    { color: MUTED, maxWidth: CONTENT_W - 32 },
  );

  // ---------- Kaki halaman ----------
  line(MARGIN, FOOTER_H + 8, right, FOOTER_H + 8, LINE, 0.6);
  text('Dibuat otomatis oleh Kasir Pro Gen Z POS.', MARGIN, FOOTER_H - 8, 7.5, { color: MUTED });
  text('Laporan Rekap Shift', right, FOOTER_H - 8, 7.5, {
    color: MUTED,
    align: 'right',
  });

  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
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

  const pageId = objects.length + 1;
  objects[1] = `<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`;
  const resources = `<< /Font << /F1 3 0 R /F2 4 0 R >>${
    logoId ? ` /XObject << /Logo ${logoId} 0 R >>` : ''
  } >>`;
  objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${resources} /Contents ${pageId + 1} 0 R >>`,
  );
  objects.push(`<< /Length ${ops.length} >>\nstream\n${ops}endstream`);

  return assemble(objects);
}

export async function downloadShiftRecapPdf(
  settings: StoreSettings,
  data: ShiftRecapPdfData,
): Promise<string> {
  let logo: PdfLogo | null = null;
  if (settings.qrisLogo) {
    try {
      logo = await rasterizeLogo(settings.qrisLogo);
    } catch {
      logo = null;
    }
  }
  const bytes = buildShiftRecapPdf(settings, data, logo);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const date = new Date(data.startedAt);
  const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
  const suffix = data.status === 'closed' && data.endedAt ? `-${new Date(data.endedAt).getTime()}` : '';
  const fileName = `rekap-shift-${stamp}${suffix}.pdf`;
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return fileName;
}
