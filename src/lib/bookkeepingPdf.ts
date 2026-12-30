/**
 * Laporan PDF halaman Pembukuan: ringkasan keuangan, delapan chart 3D (diambil
 * sebagai gambar dari chart di halaman), penjelasan tiap chart, dan semua tabel
 * data live. PDF 1.4 dirakit langsung tanpa library tambahan; gambar chart
 * ditanam sebagai JPEG (DCTDecode). Teks memakai font standar Helvetica.
 */
import type { StoreSettings } from '../types';

type Rgb = [number, number, number];

export type ChartImage = {
  /** Data URL JPEG hasil render chart. */
  dataUrl: string;
  width: number;
  height: number;
};

export type ReportTable = {
  columns: { label: string; align?: 'left' | 'right' }[];
  rows: string[][];
};

export type ReportSection = {
  title: string;
  kindLabel: string;
  description: string;
  explanation: string;
  image: ChartImage | null;
  tables: ReportTable[];
  notes: string[];
};

export type ReportSummaryTile = {
  label: string;
  value: string;
  note: string;
  tone: 'default' | 'green' | 'amber';
};

export type BookkeepingPdfData = {
  storeName: string;
  rangeBadge: string;
  intro: string;
  generatedAt: string;
  summary: ReportSummaryTile[];
  sections: ReportSection[];
};

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 36;
const CONTENT_W = PAGE_WIDTH - MARGIN * 2;
const FOOTER_H = 34;
const RIGHT = PAGE_WIDTH - MARGIN;

const NAVY: Rgb = [0.06, 0.09, 0.16];
const MUTED: Rgb = [0.39, 0.45, 0.55];
const WHITE: Rgb = [1, 1, 1];
const LINE: Rgb = [0.89, 0.91, 0.94];
const ZEBRA: Rgb = [0.97, 0.98, 0.99];
const GREEN: Rgb = [0.02, 0.47, 0.34];
const AMBER: Rgb = [0.71, 0.33, 0.04];
const SOFT: Rgb = [0.98, 0.98, 0.97];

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

function fillRgb(color: Rgb): string {
  return `${col(color[0])} ${col(color[1])} ${col(color[2])} rg`;
}

function strokeRgb(color: Rgb): string {
  return `${col(color[0])} ${col(color[1])} ${col(color[2])} RG`;
}

/** Teks PDF memakai WinAnsi; karakter di luar itu disederhanakan. */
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
  return pdfText(value).length * size * (bold ? 0.55 : 0.52);
}

function clipText(value: string, size: number, maxWidth: number, bold = false): string {
  if (textWidth(value, size, bold) <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && textWidth(`${out}...`, size, bold) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}

function wrapText(value: string, size: number, maxWidth: number, bold = false): string[] {
  const lines: string[] = [];
  let current = '';
  value.split(/\s+/).filter(Boolean).forEach((word) => {
    const next = current ? `${current} ${word}` : word;
    if (!current || textWidth(next, size, bold) <= maxWidth) current = next;
    else {
      lines.push(current);
      current = word;
    }
  });
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function roundRectPath(x: number, topY: number, w: number, h: number, radius: number): string {
  const y = PAGE_HEIGHT - topY - h;
  const r = Math.min(radius, w / 2, h / 2);
  const k = r * 0.5523;
  return (
    `${num(x + r)} ${num(y)} m ${num(x + w - r)} ${num(y)} l ` +
    `${num(x + w - r + k)} ${num(y)} ${num(x + w)} ${num(y + r - k)} ${num(x + w)} ${num(y + r)} c ` +
    `${num(x + w)} ${num(y + h - r)} l ` +
    `${num(x + w)} ${num(y + h - r + k)} ${num(x + w - r + k)} ${num(y + h)} ${num(x + w - r)} ${num(y + h)} c ` +
    `${num(x + r)} ${num(y + h)} l ` +
    `${num(x + r - k)} ${num(y + h)} ${num(x)} ${num(y + h - r + k)} ${num(x)} ${num(y + h - r)} c ` +
    `${num(x)} ${num(y + r)} l ` +
    `${num(x)} ${num(y + r - k)} ${num(x + r - k)} ${num(y)} ${num(x + r)} ${num(y)} c h`
  );
}

type TextOpts = {
  bold?: boolean;
  color?: Rgb;
  align?: 'left' | 'right';
  maxWidth?: number;
};

type Doc = {
  pages: string[];
  ops: string;
  top: number;
};

/** Rakit objek PDF menjadi byte (string biner 1 char = 1 byte). */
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

function jpegBinary(dataUrl: string): string | null {
  const match = /^data:image\/jpe?g;base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  try {
    return atob(match[1]);
  } catch {
    return null;
  }
}

function buildPdf(data: BookkeepingPdfData, accentHex: string): Uint8Array {
  const accent = hexRgb(accentHex);
  const softAccent: Rgb = [accent[0] + (1 - accent[0]) * 0.86, accent[1] + (1 - accent[1]) * 0.86, accent[2] + (1 - accent[2]) * 0.86];
  const doc: Doc = { pages: [], ops: '', top: MARGIN };

  const add = (ops: string) => {
    doc.ops += ops;
  };
  const rect = (x: number, topY: number, w: number, h: number, color: Rgb, radius = 0) => {
    const path = radius > 0 ? roundRectPath(x, topY, w, h, radius) : `${num(x)} ${num(PAGE_HEIGHT - topY - h)} ${num(w)} ${num(h)} re`;
    add(`${fillRgb(color)} ${path} f\n`);
  };
  const strokeCard = (x: number, topY: number, w: number, h: number, radius: number) => {
    add(`${fillRgb(WHITE)} ${strokeRgb(LINE)} 0.7 w ${roundRectPath(x, topY, w, h, radius)} B\n`);
  };
  const hline = (x1: number, x2: number, topY: number, color: Rgb, width = 0.6) => {
    add(`${strokeRgb(color)} ${num(width)} w ${num(x1)} ${num(PAGE_HEIGHT - topY)} m ${num(x2)} ${num(PAGE_HEIGHT - topY)} l S\n`);
  };
  const text = (value: string, x: number, topY: number, size: number, opts: TextOpts = {}) => {
    const bold = Boolean(opts.bold);
    const maxW = opts.maxWidth ?? 1000;
    const safe = clipText(value, size, maxW, bold);
    const width = textWidth(safe, size, bold);
    const drawX = opts.align === 'right' ? x - width : x;
    add(
      `BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${fillRgb(opts.color ?? NAVY)} 1 0 0 1 ${num(drawX)} ${num(
        PAGE_HEIGHT - topY - size,
      )} Tm (${pdfText(safe)}) Tj ET\n`,
    );
  };
  const newPage = () => {
    if (doc.ops) doc.pages.push(doc.ops);
    doc.ops = '';
    doc.top = MARGIN;
  };
  const ensure = (height: number) => {
    if (doc.top + height > PAGE_HEIGHT - FOOTER_H - 10) newPage();
  };

  // ---------- Kepala laporan ----------
  rect(0, 0, PAGE_WIDTH, 102, NAVY);
  rect(0, 0, 6, 102, accent);
  text(data.storeName || 'Toko', MARGIN, 18, 10.5, { bold: true, color: WHITE, maxWidth: CONTENT_W - 160 });
  text('LAPORAN PEMBUKUAN 3D', MARGIN, 38, 20, { bold: true, color: WHITE });
  text(`Rentang: ${data.rangeBadge || '-'}`, MARGIN, 70, 8.6, { color: [0.86, 0.9, 0.96], maxWidth: CONTENT_W - 150 });
  text('Kasir Pro Gen Z', RIGHT, 18, 8.5, { bold: true, color: accent, align: 'right' });
  text(`Dibuat ${data.generatedAt}`, RIGHT, 34, 8, { color: [0.8, 0.85, 0.92], align: 'right' });
  text(`${data.sections.length} chart 3D + penjelasan + data`, RIGHT, 48, 7.6, { color: [0.7, 0.77, 0.86], align: 'right' });
  doc.top = 118;

  // ---------- Ringkasan keuangan ----------
  if (data.summary.length) {
    text('Ringkasan Pembukuan', MARGIN, doc.top, 11, { bold: true });
    doc.top += 17;
    const gap = 10;
    const tileW = (CONTENT_W - gap) / 2;
    const tileH = 46;
    data.summary.forEach((tile, index) => {
      const colIndex = index % 2;
      const rowIndex = Math.floor(index / 2);
      const x = MARGIN + colIndex * (tileW + gap);
      const topY = doc.top + rowIndex * (tileH + 8);
      if (topY + tileH > PAGE_HEIGHT - FOOTER_H - 12) {
        newPage();
        return;
      }
      const tone: Rgb = tile.tone === 'green' ? GREEN : tile.tone === 'amber' ? AMBER : accent;
      rect(x, topY, tileW, tileH, WHITE, 8);
      add(`${strokeRgb(LINE)} 0.7 w ${roundRectPath(x, topY, tileW, tileH, 8)} S\n`);
      rect(x, topY + 8, 3, tileH - 16, tone, 1.5);
      text(tile.label, x + 12, topY + 6, 7.6, { color: MUTED, maxWidth: tileW - 20 });
      text(tile.value, x + 12, topY + 17, 12.5, { bold: true, color: tone, maxWidth: tileW - 20 });
      text(tile.note, x + 12, topY + 33, 7.2, { color: MUTED, maxWidth: tileW - 20 });
    });
    doc.top += Math.ceil(data.summary.length / 2) * (tileH + 8) + 4;
  }

  if (data.intro) {
    const lines = wrapText(data.intro, 8.4, CONTENT_W - 18);
    ensure(lines.length * 11 + 16);
    const boxH = lines.length * 11 + 12;
    rect(MARGIN, doc.top, CONTENT_W, boxH, SOFT, 7);
    add(`${strokeRgb(LINE)} 0.6 w ${roundRectPath(MARGIN, doc.top, CONTENT_W, boxH, 7)} S\n`);
    lines.forEach((line, index) => {
      text(line, MARGIN + 9, doc.top + 6 + index * 11, 8.4, { color: MUTED });
    });
    doc.top += boxH + 6;
  }

  // ---------- Gambar chart (XObject) ----------
  const images: { name: string; id: number; width: number; height: number; binary: string }[] = [];
  const imageObjects: string[] = [];
  data.sections.forEach((section, index) => {
    if (!section.image) return;
    const binary = jpegBinary(section.image.dataUrl);
    if (!binary) return;
    const name = `Im${index + 1}`;
    const id = 5 + images.length; // objek 1..4: katalog, pages, F1, F2
    images.push({ name, id, width: section.image.width, height: section.image.height, binary });
    imageObjects.push(
      `<< /Type /XObject /Subtype /Image /Width ${section.image.width} /Height ${section.image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${binary.length} >>\nstream\n${binary}\nendstream`,
    );
  });

  // ---------- Satu halaman per chart ----------
  data.sections.forEach((section, index) => {
    newPage();
    rect(MARGIN, doc.top + 2, 4, 20, accent, 2);
    text(`${index + 1}. ${section.title}`, MARGIN + 11, doc.top, 14, {
      bold: true,
      maxWidth: CONTENT_W - 140,
    });
    text(section.kindLabel, RIGHT, doc.top + 4, 8.4, { bold: true, color: accent, align: 'right' });
    doc.top += 23;
    wrapText(section.description, 8.6, CONTENT_W).forEach((line) => {
      text(line, MARGIN, doc.top, 8.6, { color: MUTED });
      doc.top += 11.5;
    });
    doc.top += 7;

    if (section.image) {
      const image = images.find((item) => item.name === `Im${index + 1}`);
      if (image) {
        const ratio = image.width / image.height;
        const maxW = CONTENT_W - 18;
        const maxH = 180;
        let w = maxW;
        let h = w / ratio;
        if (h > maxH) {
          h = maxH;
          w = h * ratio;
        }
        ensure(h + 26);
        strokeCard(MARGIN, doc.top, CONTENT_W, h + 14, 9);
        const x = MARGIN + (CONTENT_W - w) / 2;
        const imgTop = doc.top + 7;
        add(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(PAGE_HEIGHT - imgTop - h)} cm /${image.name} Do Q\n`);
        doc.top += h + 25;
      }
    } else {
      ensure(60);
      rect(MARGIN, doc.top, CONTENT_W, 54, SOFT, 8);
      text('Chart tidak dapat digambar untuk laporan ini.', MARGIN + 12, doc.top + 21, 8.6, { color: MUTED });
      doc.top += 64;
    }

    // Penjelasan
    ensure(36);
    const explLines = wrapText(section.explanation, 9, CONTENT_W);
    rect(MARGIN, doc.top, 3, Math.min(60, explLines.length * 12 + 2), accent, 1.5);
    text('Penjelasan chart', MARGIN + 10, doc.top, 8.2, { bold: true, color: accent });
    doc.top += 13;
    explLines.forEach((line) => {
      ensure(13);
      text(line, MARGIN + 10, doc.top, 9, { maxWidth: CONTENT_W - 10 });
      doc.top += 12.4;
    });
    doc.top += 9;

    // Tabel data live
    section.tables.forEach((table, tableIndex) => {
      if (!table.columns.length) return;
      ensure(52);
      text(
        section.tables.length > 1 ? `Data live - tabel ${tableIndex + 1}` : 'Data live',
        MARGIN,
        doc.top,
        8.2,
        { bold: true, color: accent },
      );
      doc.top += 13;
      const natural = table.columns.map((column, colIndex) => {
        const cellMax = table.rows
          .slice(0, 60)
          .reduce((max, row) => Math.max(max, (row[colIndex] ?? '').length), 0);
        return Math.max(column.label.length, cellMax, 4);
      });
      const totalNatural = natural.reduce((sum, value) => sum + value, 0) || 1;
      const widths = natural.map((value) => Math.max(44, (value / totalNatural) * CONTENT_W));
      const scale = CONTENT_W / widths.reduce((sum, value) => sum + value, 0);
      const colWidths = widths.map((value) => value * scale);

      ensure(40);
      rect(MARGIN, doc.top, CONTENT_W, 19, NAVY, 4);
      let x = MARGIN;
      table.columns.forEach((column, colIndex) => {
        const width = colWidths[colIndex];
        const cellW = width - 12;
        if (column.align === 'right') text(column.label, x + width - 6, doc.top + 5, 8.1, { bold: true, color: WHITE, align: 'right', maxWidth: cellW });
        else text(column.label, x + 6, doc.top + 5, 8.1, { bold: true, color: WHITE, maxWidth: cellW });
        x += width;
      });
      doc.top += 21;

      table.rows.forEach((row, rowIndex) => {
        ensure(17);
        if (rowIndex % 2 === 0) rect(MARGIN, doc.top, CONTENT_W, 16.5, ZEBRA);
        let cellX = MARGIN;
        table.columns.forEach((column, colIndex) => {
          const width = colWidths[colIndex];
          const value = row[colIndex] ?? '';
          const cellW = width - 12;
          const isTotal = /^total$/i.test(row[0] ?? '');
          if (column.align === 'right') {
            text(value, cellX + width - 6, doc.top + 4, 8.1, { bold: isTotal, align: 'right', maxWidth: cellW });
          } else {
            text(value, cellX + 6, doc.top + 4, 8.1, { bold: isTotal, maxWidth: cellW });
          }
          cellX += width;
        });
        doc.top += 16.5;
      });
      hline(MARGIN, RIGHT, doc.top, LINE, 0.6);
      doc.top += 10;
    });

    // Catatan tambahan (mis. pemotongan beban sankey)
    section.notes.forEach((note) => {
      const lines = wrapText(note, 8, CONTENT_W - 18);
      ensure(lines.length * 10.5 + 14);
      const boxH = lines.length * 10.5 + 10;
      rect(MARGIN, doc.top, CONTENT_W, boxH, softAccent, 6);
      lines.forEach((line, lineIndex) => {
        text(line, MARGIN + 9, doc.top + 5 + lineIndex * 10.5, 8, { color: MUTED });
      });
      doc.top += boxH + 6;
    });
  });

  // Simpan halaman terakhir.
  if (doc.ops) doc.pages.push(doc.ops);

  // ---------- Kaki halaman ----------
  const total = doc.pages.length;
  doc.pages = doc.pages.map((content, index) => {
    const pageLabel = `Halaman ${index + 1} / ${total}`;
    const pageLabelW = textWidth(pageLabel, 7.5) * 1.06;
    const footerLeft = clipText(`${data.storeName}  -  Laporan Pembukuan 3D`, 7.5, CONTENT_W - pageLabelW - 16);
    const footer =
      `${strokeRgb(LINE)} 0.6 w ${MARGIN} ${FOOTER_H - 6} m ${RIGHT} ${FOOTER_H - 6} l S\n` +
      `BT /F1 7.5 Tf ${fillRgb(MUTED)} 1 0 0 1 ${MARGIN} ${FOOTER_H - 20} Tm (${pdfText(footerLeft)}) Tj ET\n` +
      `BT /F1 7.5 Tf ${fillRgb(MUTED)} 1 0 0 1 ${num(RIGHT - pageLabelW)} ${FOOTER_H - 20} Tm (${pdfText(pageLabel)}) Tj ET\n`;
    return content + footer;
  });

  // ---------- Rakit objek PDF ----------
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ...imageObjects,
  ];
  const pageIdBase = objects.length + 1;
  objects[1] = `<< /Type /Pages /Kids [${doc.pages
    .map((_, index) => `${pageIdBase + index * 2} 0 R`)
    .join(' ')}] /Count ${doc.pages.length} >>`;
  const xObjects = images.map((image) => `/${image.name} ${image.id} 0 R`).join(' ');
  const resources = `<< /Font << /F1 3 0 R /F2 4 0 R >>${xObjects ? ` /XObject << ${xObjects} >>` : ''} >>`;
  doc.pages.forEach((content, index) => {
    const contentId = pageIdBase + index * 2 + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${resources} /Contents ${contentId} 0 R >>`,
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });
  return assemble(objects);
}

/* ---------- Ambil isi laporan dari halaman ---------- */

/** Gambar chart batang berbasis HTML (div) ke kanvas, karena tidak memakai SVG. */
function drawHtmlBarChart(container: HTMLElement, chart: HTMLElement): HTMLCanvasElement | null {
  const box = chart.getBoundingClientRect();
  if (box.width < 4 || box.height < 4) return null;
  const scale = Math.min(2.2, Math.max(1.5, 900 / box.width));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(box.width * scale));
  canvas.height = Math.max(2, Math.round(box.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, box.width, box.height);

  const chartStyle = window.getComputedStyle(chart);
  const labelFamily = chartStyle.fontFamily || 'system-ui, sans-serif';
  const rootStyle = window.getComputedStyle(document.documentElement);
  const brandColor = (rootStyle.getPropertyValue('--brand') || '#c2410c').trim();
  const cols = Array.from(container.querySelectorAll<HTMLElement>('.bar-col'));
  cols.forEach((col) => {
    const track = col.querySelector<HTMLElement>('.bar-track');
    const fill = col.querySelector<HTMLElement>('.bar-fill');
    if (!track || !fill) return;
    const trackRect = track.getBoundingClientRect();
    const fillRect = fill.getBoundingClientRect();
    const fillStyle = window.getComputedStyle(fill);
    const computedBg = fillStyle.backgroundColor;
    ctx.fillStyle = !computedBg || computedBg === 'rgba(0, 0, 0, 0)' || computedBg === 'transparent'
      ? fill.classList.contains('muted') ? '#64748b' : brandColor
      : computedBg;
    const radius = Math.min(4, fillRect.width / 2, fillRect.height / 2);
    ctx.beginPath();
    ctx.roundRect(fillRect.left - box.left, fillRect.top - box.top, Math.max(1, fillRect.width), Math.max(1, fillRect.height), radius);
    ctx.fill();
    const valueEl = col.querySelector<HTMLElement>('.bar-value');
    const valueText = cleanText(valueEl?.textContent);
    if (valueEl && valueText && valueEl.getBoundingClientRect().height > 0) {
      const style = window.getComputedStyle(valueEl);
      const rect = valueEl.getBoundingClientRect();
      ctx.fillStyle = style.color;
      ctx.font = `${style.fontWeight || '600'} ${parseFloat(style.fontSize || '10')}px ${style.fontFamily || labelFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(valueText, (fillRect.left - box.left) + fillRect.width / 2, rect.bottom - box.top - 1, rect.width + 18);
    }
    const labelEl = col.querySelector<HTMLElement>('.bar-label');
    const labelText = cleanText(labelEl?.textContent);
    if (labelEl && labelText) {
      const style = window.getComputedStyle(labelEl);
      const rect = labelEl.getBoundingClientRect();
      ctx.fillStyle = style.color;
      ctx.font = `${style.fontWeight || '500'} ${parseFloat(style.fontSize || '10')}px ${style.fontFamily || labelFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(labelText, (fillRect.left - box.left) + fillRect.width / 2, rect.top - box.top + parseFloat(style.fontSize || '10'), rect.width + 20);
    }
    void trackRect;
  });
  return canvas;
}

/** Ubah satu chart di halaman menjadi gambar JPEG untuk laporan. */
export async function captureChartImage(container: HTMLElement): Promise<ChartImage | null> {
  if (typeof document === 'undefined') return null;
  // Chart batang memakai elemen HTML (div), bukan SVG.
  const barChart = container.querySelector<HTMLElement>('.bar-chart');
  if (barChart) {
    const styleTag = document.createElement('style');
    styleTag.textContent =
      '.bookkeeping-visual *, .bookkeeping-visual { animation: none !important; transition: none !important; }';
    document.head.appendChild(styleTag);
    try {
      // Ukur ulang setelah animasi dimatikan supaya tinggi batang final.
      void barChart.offsetHeight;
      const canvas = drawHtmlBarChart(container, barChart);
      if (!canvas) return null;
      return { dataUrl: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height };
    } catch {
      return null;
    } finally {
      styleTag.remove();
    }
  }
  const svg = container.querySelector('svg');
  if (!svg) return null;
  const box = svg.getBoundingClientRect();
  if (box.width < 4 || box.height < 4) return null;

  // Matikan animasi sementara agar gaya yang diambil adalah keadaan akhir.
  const styleTag = document.createElement('style');
  styleTag.textContent =
    '.bookkeeping-visual *, .bookkeeping-visual { animation: none !important; transition: none !important; }';
  document.head.appendChild(styleTag);
  let url = '';
  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    const sourceEls = [svg, ...Array.from(svg.querySelectorAll('*'))];
    const cloneEls = [clone, ...Array.from(clone.querySelectorAll('*'))];
    const props = [
      'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
      'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family',
      'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline',
      'letter-spacing', 'stop-color', 'stop-opacity', 'visibility',
    ];
    sourceEls.forEach((sourceEl, index) => {
      const cloneEl = cloneEls[index] as SVGElement | undefined;
      if (!cloneEl || typeof cloneEl.style?.setProperty !== 'function') return;
      const computed = window.getComputedStyle(sourceEl);
      props.forEach((prop) => {
        const value = computed.getPropertyValue(prop);
        if (value) cloneEl.style.setProperty(prop, value);
      });
    });
    // Garis yang animasi gambar-masuknya memakai pathLength=1 dan dash 1px
    // harus tampil penuh di laporan, bukan putus-putus.
    clone.querySelectorAll('[pathLength="1"]').forEach((node) => {
      const styled = node as SVGElement;
      styled.style.removeProperty('stroke-dasharray');
      styled.style.removeProperty('stroke-dashoffset');
      node.removeAttribute('stroke-dasharray');
      node.removeAttribute('stroke-dashoffset');
    });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(box.width));
    clone.setAttribute('height', String(box.height));
    if (!clone.getAttribute('viewBox')) {
      clone.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    }
    const xml = new XMLSerializer().serializeToString(clone);
    url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Chart gagal dirender untuk laporan.'));
      img.src = url;
    });
    const scale = Math.min(2.2, Math.max(1.5, 900 / box.width));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(box.width * scale));
    canvas.height = Math.max(2, Math.round(box.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { dataUrl: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  } finally {
    if (url) URL.revokeObjectURL(url);
    styleTag.remove();
  }
}

function cleanText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/** Kumpulkan judul, penjelasan, ringkasan, dan tabel dari halaman Pembukuan. */
export function collectBookkeepingReport(
  root: HTMLElement,
  images: (ChartImage | null)[],
  storeName: string,
  generatedAt: string,
): BookkeepingPdfData {
  const cards = Array.from(root.querySelectorAll<HTMLElement>('.bookkeeping-card'));
  const sections: ReportSection[] = cards.map((card, index) => {
    const titleEl = card.querySelector<HTMLElement>('.bookkeeping-title');
    const badgeText = cleanText(titleEl?.querySelector('.badge')?.textContent);
    let title = 'Chart';
    if (titleEl) {
      const copy = titleEl.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.badge, .live-pill').forEach((node) => node.remove());
      title = cleanText(copy.textContent) || 'Chart';
    }
    const description = cleanText(card.querySelector('.page-sub')?.textContent);
    const explanation = cleanText(card.querySelector('.bookkeeping-explain')?.textContent);
    const tables: ReportTable[] = Array.from(card.querySelectorAll('table'))
      .map((table) => {
        const columns = Array.from(table.querySelectorAll('thead th')).map((th) => ({
          label: cleanText(th.textContent),
          align: th.classList.contains('num') ? ('right' as const) : ('left' as const),
        }));
        const rows = Array.from(table.querySelectorAll('tbody tr')).map((tr) =>
          Array.from(tr.querySelectorAll('td')).map((td) => cleanText(td.textContent)),
        );
        return { columns, rows };
      })
      .filter((table) => table.columns.length > 0);
    const notes = Array.from(card.querySelectorAll('.hint-box'))
      .map((node) => cleanText(node.textContent))
      .filter(Boolean);
    return {
      title,
      kindLabel: badgeText.replace(/^3D\s*[•·-]\s*/i, '') || 'Chart 3D',
      description,
      explanation,
      image: images[index] ?? null,
      tables,
      notes,
    };
  });

  const summary: ReportSummaryTile[] = Array.from(root.querySelectorAll<HTMLElement>('.dash-tile')).map((tile) => {
    const strong = tile.querySelector('strong');
    const tone = strong?.classList.contains('text-green')
      ? 'green'
      : strong?.classList.contains('text-amber')
        ? 'amber'
        : 'default';
    return {
      label: cleanText(tile.querySelector('span')?.textContent),
      value: cleanText(strong?.textContent),
      note: cleanText(tile.querySelector('small')?.textContent),
      tone,
    };
  });

  const rangeBadge = cleanText(root.querySelector('.top-toolbar .badge')?.textContent);
  const intro = cleanText(root.querySelector('.page-stack > .card .hint-box')?.textContent);
  return { storeName, rangeBadge, intro, generatedAt, summary, sections };
}

/** Ringkasan teks untuk berbagi laporan. */
export function bookkeepingShareText(data: BookkeepingPdfData): string {
  const lines = [
    `Laporan Pembukuan 3D - ${data.storeName}`,
    `Rentang: ${data.rangeBadge || '-'}`,
    data.summary.map((tile) => `${tile.label}: ${tile.value}`).join(' • '),
    `${data.sections.length} chart 3D lengkap dengan penjelasan dan data live.`,
  ];
  return lines.filter(Boolean).join('\n');
}

function reportFileName(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const clock = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `pembukuan-${stamp}-${clock}.pdf`;
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Susun byte PDF laporan Pembukuan (dipakai untuk unduh, bagikan, dan uji). */
export function buildBookkeepingPdf(settings: StoreSettings, data: BookkeepingPdfData): Uint8Array {
  return buildPdf(data, settings.accentColor);
}

/** Unduh laporan Pembukuan sebagai berkas PDF. */
export function downloadBookkeepingPdf(settings: StoreSettings, data: BookkeepingPdfData): string {
  const bytes = buildBookkeepingPdf(settings, data);
  const fileName = reportFileName();
  triggerDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), fileName);
  return fileName;
}

/**
 * Bagikan PDF lewat menu bagikan perangkat. Bila tidak didukung, PDF diunduh
 * dan teks ringkasan disalin ke clipboard sebagai cadangan.
 */
export async function shareBookkeepingPdf(
  settings: StoreSettings,
  data: BookkeepingPdfData,
): Promise<'shared' | 'downloaded' | 'cancelled' | 'failed'> {
  const bytes = buildBookkeepingPdf(settings, data);
  const fileName = reportFileName();
  const file = new File([bytes.buffer as ArrayBuffer], fileName, { type: 'application/pdf' });
  const text = bookkeepingShareText(data);

  if (typeof navigator.share === 'function') {
    const canFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    if (canFiles) {
      try {
        const timer = new Promise<'timeout'>((resolve) => window.setTimeout(() => resolve('timeout'), 8000));
        const attempt = navigator
          .share({ files: [file], title: 'Laporan Pembukuan 3D', text })
          .then(() => 'shared' as const)
          .catch((error: unknown): 'cancelled' | 'failed' =>
            error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'failed',
          );
        const outcome = await Promise.race([attempt, timer]);
        if (outcome === 'shared' || outcome === 'cancelled') return outcome;
      } catch {
        // Lanjut ke cadangan unduhan di bawah.
      }
    }
  }

  // Cadangan: unduh PDF lalu salin ringkasan teks.
  try {
    triggerDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), fileName);
  } catch {
    return 'failed';
  }
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // Clipboard bisa diblokir; unduhan PDF tetap berhasil.
  }
  return 'downloaded';
}

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Susun dokumen HTML siap cetak dari data laporan yang sama dengan PDF. */
function buildBookkeepingPrintHtml(settings: StoreSettings, data: BookkeepingPdfData): string {
  const accent = /^#[0-9a-f]{6}$/i.test((settings.accentColor || '').trim())
    ? settings.accentColor.trim()
    : '#a84e1c';
  const tiles = data.summary
    .map(
      (tile) =>
        `<div class="tile ${tile.tone === 'green' ? 'green' : tile.tone === 'amber' ? 'amber' : 'default'}">` +
        `<span>${htmlEscape(tile.label)}</span><strong>${htmlEscape(tile.value)}</strong>` +
        `<small>${htmlEscape(tile.note)}</small></div>`,
    )
    .join('');
  const sections = data.sections
    .map((section, index) => {
      const tables = section.tables
        .map((table) => {
          const head = table.columns
            .map((column) => `<th class="${column.align === 'right' ? 'num' : ''}">${htmlEscape(column.label)}</th>`)
            .join('');
          const rows = table.rows
            .map(
              (row) =>
                `<tr>${row
                  .map(
                    (cell, cellIndex) =>
                      `<td class="${table.columns[cellIndex]?.align === 'right' ? 'num' : ''}">${htmlEscape(cell)}</td>`,
                  )
                  .join('')}</tr>`,
            )
            .join('');
          return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
        })
        .join('');
      const notes = section.notes.map((note) => `<p class="note">${htmlEscape(note)}</p>`).join('');
      return (
        `<section class="report-card">` +
        `<header><h2>${index + 1}. ${htmlEscape(section.title)}</h2>` +
        (section.kindLabel ? `<span class="badge">3D • ${htmlEscape(section.kindLabel)}</span>` : '') +
        `</header>` +
        (section.description ? `<p class="desc">${htmlEscape(section.description)}</p>` : '') +
        (section.image
          ? `<div class="chart"><img src="${section.image.dataUrl}" alt="Chart ${htmlEscape(section.title)}" /></div>`
          : '') +
        (section.explanation
          ? `<div class="explain"><span class="mini">Penjelasan chart</span><p>${htmlEscape(section.explanation)}</p></div>`
          : '') +
        (tables ? `<div class="mini">Data live</div>${tables}` : '') +
        notes +
        `</section>`
      );
    })
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Laporan Pembukuan 3D - ${htmlEscape(data.storeName)}</title>
<style>
  @page { size: A4; margin: 12mm 12mm 14mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif;
    color: #1c1917;
    font-size: 10.5pt;
    line-height: 1.45;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .report-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    border-bottom: 2px solid ${accent};
    padding-bottom: 10px;
    margin-bottom: 12px;
  }
  .brand { font-size: 8.5pt; letter-spacing: 0.12em; text-transform: uppercase; color: #7a7167; }
  h1 { font-size: 20pt; margin: 4px 0 2px; }
  .meta { font-size: 9pt; color: #57534e; }
  .range {
    border: 1px solid ${accent};
    color: ${accent};
    border-radius: 999px;
    padding: 4px 10px;
    font-weight: 700;
    font-size: 9pt;
    white-space: nowrap;
  }
  .intro { background: #faf7f2; border: 1px solid #eadfd3; border-radius: 8px; padding: 8px 10px; margin: 0 0 12px; font-size: 9.5pt; }
  .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }
  .tile { border: 1px solid #e5ded5; border-radius: 8px; padding: 8px 10px; background: #fff; }
  .tile span { display: block; font-size: 8.5pt; color: #7a7167; text-transform: uppercase; letter-spacing: 0.06em; }
  .tile strong { display: block; font-size: 12pt; margin: 2px 0; }
  .tile.green strong { color: #2f7a56; }
  .tile.amber strong { color: #a16207; }
  .tile small { font-size: 8pt; color: #7a7167; }
  .report-card { border: 1px solid #e5ded5; border-radius: 10px; padding: 10px 12px; margin: 0 0 10px; break-inside: avoid; page-break-inside: avoid; }
  .report-card header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 4px; }
  .report-card h2 { font-size: 12pt; margin: 0; }
  .badge { border: 1px solid #d6e0f0; background: #edf3fb; color: #1d4ed8; border-radius: 999px; padding: 2px 8px; font-size: 8pt; font-weight: 700; }
  .desc { margin: 2px 0 8px; color: #57534e; font-size: 9.5pt; }
  .chart { border: 1px solid #eee8e0; border-radius: 8px; padding: 6px; margin: 0 0 8px; background: #fff; text-align: center; }
  .chart img { max-width: 100%; max-height: 300px; width: auto; height: auto; display: block; margin: 0 auto; }
  .explain { background: #faf7f2; border-left: 3px solid ${accent}; padding: 6px 9px; border-radius: 6px; margin: 0 0 8px; }
  .explain p { margin: 3px 0 0; font-size: 9.5pt; }
  .mini { display: block; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.08em; color: #7a7167; font-weight: 700; margin: 6px 0 3px; }
  table { width: 100%; border-collapse: collapse; margin: 0 0 6px; font-size: 8.8pt; }
  th, td { border: 1px solid #e2dbd2; padding: 4px 6px; text-align: left; }
  th { background: #f5f1eb; font-weight: 700; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tbody tr:nth-child(even) td { background: #faf8f5; }
  .note { font-size: 8.8pt; color: #57534e; margin: 4px 0 0; }
  .report-foot { margin-top: 10px; padding-top: 6px; border-top: 1px solid #e5ded5; font-size: 8pt; color: #7a7167; text-align: center; }
</style>
</head>
<body>
  <div class="report-head">
    <div>
      <div class="brand">${htmlEscape(data.storeName)}</div>
      <h1>Laporan Pembukuan 3D</h1>
      <div class="meta">Dibuat ${htmlEscape(data.generatedAt)}</div>
    </div>
    ${data.rangeBadge ? `<div class="range">${htmlEscape(data.rangeBadge)}</div>` : ''}
  </div>
  ${data.intro ? `<p class="intro">${htmlEscape(data.intro)}</p>` : ''}
  ${tiles ? `<div class="tiles">${tiles}</div>` : ''}
  ${sections}
  <div class="report-foot">Dicetak dari Kasir Pro Gen Z • ${htmlEscape(data.generatedAt)}</div>
</body>
</html>`;
}

/**
 * Cetak laporan Pembukuan langsung lewat dialog cetak browser memakai data
 * yang sama dengan PDF (ringkasan, gambar chart, penjelasan, dan tabel live).
 */
export async function printBookkeepingReport(settings: StoreSettings, data: BookkeepingPdfData): Promise<void> {
  const html = buildBookkeepingPrintHtml(settings, data);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('title', 'Laporan Pembukuan');
  frame.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error('Browser menolak dokumen cetak. Coba buka aplikasi di tab yang sama.');
  }
  doc.open();
  doc.write(html);
  doc.close();

  await new Promise((resolve) => window.setTimeout(resolve, 350));

  await Promise.all(
    Array.from(doc.images ?? []).map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
          window.setTimeout(resolve, 2500);
        }),
    ),
  );

  const win = frame.contentWindow;
  if (!win) {
    frame.remove();
    throw new Error('Jendela cetak tidak tersedia di browser ini.');
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.setTimeout(() => frame.remove(), 1000);
      resolve();
    };
    win.addEventListener('afterprint', finish, { once: true });
    try {
      win.focus();
      win.print();
    } catch (error) {
      frame.remove();
      reject(error instanceof Error ? error : new Error('Dialog cetak tidak tersedia di browser ini.'));
      return;
    }
    window.setTimeout(finish, 2200);
  });
}
