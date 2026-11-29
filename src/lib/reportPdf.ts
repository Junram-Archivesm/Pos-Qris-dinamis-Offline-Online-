/**
 * PDF laporan tanpa library tambahan: PDF 1.4 sederhana berisi ringkasan
 * penjualan, laba/rugi, metode pembayaran, produk terlaris, dan transaksi
 * terbaru. Semua teks memakai font standar Helvetica sehingga tidak perlu
 * menyematkan font.
 */
import type { StoreSettings } from '../types';
import { formatDateTime, rupiah } from './format';
import type { ReportShare } from './reportShare';

type RenderLine = {
  text: string;
  x: number;
  size: number;
  bold?: boolean;
  right?: number;
  gray?: number;
  rule?: boolean;
  gapBefore?: number;
};

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 48;
const BOTTOM = 56;

function pdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function textWidth(value: string, size: number): number {
  return pdfText(value).length * size * 0.52;
}

function renderPages(lines: RenderLine[]): string[] {
  const pages: string[] = [];
  let content = '';
  let y = PAGE_HEIGHT - MARGIN;

  const flush = () => {
    if (content.trim()) pages.push(content);
    content = '';
    y = PAGE_HEIGHT - MARGIN;
  };

  lines.forEach((line) => {
    const lead = line.size * 1.55;
    const needed = line.gapBefore ?? 0;
    if (y - lead - needed < BOTTOM) flush();
    y -= needed;
    if (line.rule) {
      content += `0.75 w 0.78 0.78 0.78 RG ${MARGIN} ${y.toFixed(2)} m ${PAGE_WIDTH - MARGIN} ${y.toFixed(
        2,
      )} l S\n`;
      y -= 6;
    }
    const font = line.bold ? 'F2' : 'F1';
    const gray = line.gray ?? 0;
    const x = line.right ? Math.max(MARGIN, line.right - textWidth(line.text, line.size)) : line.x;
    content += `BT /${font} ${line.size} Tf ${gray} g 1 0 0 1 ${x.toFixed(2)} ${(y - line.size).toFixed(2)} Tm (${pdfText(
      line.text,
    )}) Tj ET\n`;
    y -= lead;
  });
  flush();
  return pages.length ? pages : [''];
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

export function buildReportPdf(settings: StoreSettings, report: ReportShare): Uint8Array {
  const right = PAGE_WIDTH - MARGIN;
  const lines: RenderLine[] = [
    { text: 'Laporan Penjualan', x: MARGIN, size: 19, bold: true },
    { text: settings.name, x: MARGIN, size: 11, bold: true, gapBefore: 4 },
    { text: [settings.address, settings.phone].filter(Boolean).join(' • '), x: MARGIN, size: 8, gray: 0.4 },
    {
      text: `Dibuat ${formatDateTime(report.generatedAt)}`,
      x: MARGIN,
      size: 8,
      gray: 0.4,
      gapBefore: 2,
    },
    { text: '', x: MARGIN, size: 6, rule: true, gapBefore: 6 },

    { text: 'Ringkasan', x: MARGIN, size: 12, bold: true, gapBefore: 8 },
    { text: 'Omzet (semua transaksi)', x: MARGIN, size: 10, right, gapBefore: 6 },
    { text: rupiah(report.revenue), x: MARGIN, size: 10, bold: true, right },
    { text: 'Transaksi', x: MARGIN, size: 10 },
    { text: `${report.count} transaksi`, x: MARGIN, size: 10, right },
    { text: 'Item terjual', x: MARGIN, size: 10 },
    { text: `${report.items} item`, x: MARGIN, size: 10, right },
    { text: 'Rata-rata per transaksi', x: MARGIN, size: 10 },
    { text: rupiah(report.avgTicket), x: MARGIN, size: 10, right },
    { text: 'Diskon diberikan', x: MARGIN, size: 10 },
    { text: rupiah(report.discount), x: MARGIN, size: 10, right },
    { text: 'Pajak', x: MARGIN, size: 10 },
    { text: rupiah(report.tax), x: MARGIN, size: 10, right },
    { text: 'Tip kasir', x: MARGIN, size: 10 },
    { text: rupiah(report.tip), x: MARGIN, size: 10, right },

    { text: 'Laba / Rugi', x: MARGIN, size: 12, bold: true, gapBefore: 10 },
    { text: 'Laba kotor (omzet - modal)', x: MARGIN, size: 10, right, gapBefore: 4 },
    { text: rupiah(report.profit), x: MARGIN, size: 10, bold: true, right },
    { text: 'Pengeluaran tercatat', x: MARGIN, size: 10 },
    { text: rupiah(report.expense), x: MARGIN, size: 10, right },
    { text: 'Laba bersih', x: MARGIN, size: 10, right },
    { text: rupiah(report.netProfit), x: MARGIN, size: 11, bold: true, right },

    { text: 'Metode pembayaran', x: MARGIN, size: 12, bold: true, gapBefore: 10 },
    ...report.payments.flatMap((payment) => [
      { text: payment.label, x: MARGIN, size: 10, gapBefore: 4 },
      { text: `${payment.count} transaksi • ${rupiah(payment.amount)}`, x: MARGIN, size: 10, right },
    ]),

    { text: 'Tujuh hari terakhir', x: MARGIN, size: 12, bold: true, gapBefore: 10 },
    ...report.days.flatMap((day) => [
      { text: day.label, x: MARGIN, size: 10, gapBefore: 3 },
      { text: `${rupiah(day.revenue)} • laba ${rupiah(day.profit)}`, x: MARGIN, size: 10, right },
    ]),

    { text: 'Produk terlaris', x: MARGIN, size: 12, bold: true, gapBefore: 10 },
  ];

  if (report.top.length === 0) {
    lines.push({ text: 'Belum ada penjualan.', x: MARGIN, size: 10, gray: 0.4 });
  } else {
    report.top.forEach((product, index) => {
      lines.push({
        text: `${index + 1}. ${product.name}`,
        x: MARGIN,
        size: 10,
        gapBefore: index === 0 ? 4 : 2,
      });
      lines.push({
        text: `${product.qty} unit • ${rupiah(product.revenue)}`,
        x: MARGIN,
        size: 10,
        right,
      });
    });
  }

  lines.push({ text: 'Transaksi terbaru', x: MARGIN, size: 12, bold: true, gapBefore: 10 });
  if (report.recent.length === 0) {
    lines.push({ text: 'Belum ada transaksi.', x: MARGIN, size: 10, gray: 0.4 });
  } else {
    report.recent.forEach((tx, index) => {
      lines.push({
        text: `${tx.orderNo}${tx.unpaid ? ' (piutang)' : ''}`,
        x: MARGIN,
        size: 9,
        gapBefore: index === 0 ? 4 : 2,
      });
      lines.push({ text: `${tx.method} • ${rupiah(tx.total)}`, x: MARGIN, size: 9, right });
    });
  }

  lines.push({
    text: 'Dibuat otomatis oleh Kasir Pro.',
    x: MARGIN,
    size: 8,
    gray: 0.55,
    gapBefore: 12,
  });

  const pages = renderPages(lines);
  const fontBase = 3;
  const fontBold = 4;
  const pageIds = pages.map((_, index) => 5 + index * 2);
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];

  pages.forEach((content, index) => {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontBase} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });

  return assemble(objects);
}

export function downloadReportPdf(settings: StoreSettings, report: ReportShare): string {
  const bytes = buildReportPdf(settings, report);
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
