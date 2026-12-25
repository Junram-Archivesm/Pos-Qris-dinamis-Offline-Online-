/**
 * Label harga + barcode EAN-8: susun label produk terpilih seperti struk
 * thermal (kertas roll, satu label per blok) lalu kirim ke dialog cetak lewat
 * iframe tersembunyi (tanpa library tambahan). Bukan lembar A4 / PDF.
 */
import type { Product, StoreSettings } from '../types';
import { productPrice } from './productPricing';
import { renderBarcodeSvg, type BarcodeKind } from './barcode';
import { rupiah } from './format';

export type LabelSize = '40x30' | '50x30' | '58x40';

/** Isi label yang dicetak: lengkap, harga saja, atau barcode saja. */
export type LabelMode = 'both' | 'price' | 'barcode';

/** Gaya garis potong di sekeliling tiap label. */
export type LabelCutStyle = 'dashed' | 'dotted' | 'perforation';

export const LABEL_CUT_STYLES: { value: LabelCutStyle; label: string; note: string }[] = [
  { value: 'dashed', label: 'Putus-putus', note: 'Garis potong putus-putus (dashed)' },
  { value: 'dotted', label: 'Titik-titik', note: 'Garis potong titik-titik (dotted)' },
  { value: 'perforation', label: 'Perforasi', note: 'Garis perforasi rapat seperti sobekan tiket' },
];

export const LABEL_CUT_INK = '#5c564e';

export const LABEL_MODES: { value: LabelMode; label: string; note: string }[] = [
  { value: 'both', label: 'Harga + barcode', note: 'Nama, harga, dan barcode EAN-8' },
  { value: 'price', label: 'Harga saja', note: 'Nama dan harga tanpa barcode' },
  { value: 'barcode', label: 'Barcode saja', note: 'Nama dan barcode tanpa harga' },
];

export const LABEL_BARCODES: { value: BarcodeKind; label: string; note: string }[] = [
  { value: 'ean8', label: 'EAN-8', note: 'Barcode 1D pendek 8 digit, cocok untuk label kecil' },
  { value: 'code128', label: 'CODE 128', note: 'Barcode 1D untuk kode produk huruf dan angka' },
  { value: 'pdf417', label: 'PDF417', note: 'Barcode 2D bertumpuk untuk data lebih banyak' },
];

export const LABEL_SIZES: { value: LabelSize; label: string; width: number; height: number; note: string }[] = [
  { value: '40x30', label: '40 × 30 mm', width: 40, height: 30, note: 'Kertas label roll 40 mm, satu baris harga' },
  { value: '50x30', label: '50 × 30 mm', width: 50, height: 30, note: 'Kertas label roll 50 mm, nama lebih lega' },
  { value: '58x40', label: '58 × 40 mm', width: 58, height: 40, note: 'Kertas label roll 58 mm untuk rak display' },
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Kode sumber barcode satu produk: barcode resmi, lalu SKU, lalu ID produk. */
export function labelBarcodeValue(product: Product): string {
  return product.barcode || product.sku || product.id;
}

/**
 * HTML label gaya struk thermal: lebar mengikuti pilihan (kertas roll),
 * tinggi otomatis seperti struk, dan barcode memakai EAN-8 yang pendek.
 */
export function buildLabelsHtml(
  settings: StoreSettings,
  products: Product[],
  size: LabelSize = '40x30',
  mode: LabelMode = 'both',
  cutStyle: LabelCutStyle = 'dashed',
  barcodeKind: BarcodeKind = 'ean8',
): string {
  const dims = LABEL_SIZES.find((item) => item.value === size) ?? LABEL_SIZES[0];
  const showPrice = mode !== 'barcode';
  const showBarcode = mode !== 'price';
  const labels = products
    .map((product) => {
      const barcode = showBarcode ? renderBarcodeSvg(barcodeKind, labelBarcodeValue(product), 34) : null;
      return `<article class="label barcode-${barcodeKind} mode-${mode} cut-${cutStyle}">
        <div class="store">${escapeHtml(settings.name)}</div>
        <div class="name">${escapeHtml(product.name)}</div>
        ${showPrice ? `<div class="price">${escapeHtml(rupiah(productPrice(product)))}</div>` : ''}
        ${
          barcode
            ? `<div class="code">${barcode.svg}</div>\n        <div class="digits">${escapeHtml(barcode.text)}</div>`
            : ''
        }
      </article>`;
    })
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Label harga ${escapeHtml(settings.name)}</title>
<style>
  /* Seperti cetak struk: kertas roll selebar label, tinggi mengikuti isi. */
  @page { size: ${dims.width}mm auto; margin: 0; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body {
    width: ${dims.width}mm;
    padding: 1.5mm 1.5mm 2mm;
    font-family: "Courier New", "JetBrains Mono", ui-monospace, monospace;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .label {
    position: relative;
    width: 100%;
    min-height: ${Math.max(18, dims.height - 4)}mm;
    padding: 2mm 1.6mm;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.8mm;
    text-align: center;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
    background: #fff;
  }
  .label + .label { margin-top: 1.5mm; }
  .label::after {
    content: ''; position: absolute; inset: 0; pointer-events: none;
  }
  .label.cut-dashed::after { border: 0.35mm dashed ${LABEL_CUT_INK}; }
  .label.cut-dotted::after { border: 0.45mm dotted ${LABEL_CUT_INK}; }
  .label.cut-perforation::after {
    background-image:
      repeating-linear-gradient(90deg, ${LABEL_CUT_INK} 0 1.1mm, transparent 1.1mm 2.2mm),
      repeating-linear-gradient(90deg, ${LABEL_CUT_INK} 0 1.1mm, transparent 1.1mm 2.2mm),
      repeating-linear-gradient(180deg, ${LABEL_CUT_INK} 0 1.1mm, transparent 1.1mm 2.2mm),
      repeating-linear-gradient(180deg, ${LABEL_CUT_INK} 0 1.1mm, transparent 1.1mm 2.2mm);
    background-size: 100% 0.35mm, 100% 0.35mm, 0.35mm 100%, 0.35mm 100%;
    background-position: left top, left bottom, left top, right top;
    background-repeat: no-repeat;
  }
  .store { font-size: 6.5pt; letter-spacing: 0.08em; text-transform: uppercase; color: #333; }
  .name { font-size: 8.5pt; font-weight: 700; line-height: 1.2; max-height: 9mm; overflow: hidden; word-break: break-word; }
  .price { font-size: 14pt; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; }
  .code { width: 100%; margin-top: 0.8mm; padding: 0 0.6mm; }
  .code svg { width: 100%; height: 9mm; display: block; }
  .label.barcode-pdf417 .code svg { height: auto; }
  .digits { font-size: 7pt; letter-spacing: 0.22em; text-align: center; }
  .label.mode-price { min-height: 14mm; }
  .label.mode-price .name { font-size: 10pt; max-height: 12mm; }
  .label.mode-price .price { font-size: 19pt; }
  .label.mode-barcode .name { max-height: 10mm; }
  .label.mode-barcode .code { margin-top: 1mm; }
  .label.mode-barcode .code svg { height: 12mm; }
  .label.mode-barcode .digits { font-size: 8pt; }
</style>
</head>
<body>${labels}</body>
</html>`;
}

/** Cetak label seperti struk lewat iframe tersembunyi agar halaman kasir tidak ikut tercetak. */
export function printPriceLabels(
  settings: StoreSettings,
  products: Product[],
  size: LabelSize = '40x30',
  mode: LabelMode = 'both',
  cutStyle: LabelCutStyle = 'dashed',
  barcodeKind: BarcodeKind = 'ean8',
): Promise<void> {
  const html = buildLabelsHtml(settings, products, size, mode, cutStyle, barcodeKind);
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('title', 'Label harga thermal');
    frame.style.cssText =
      'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(frame);

    const doc = frame.contentDocument;
    if (!doc) {
      frame.remove();
      reject(new Error('Browser menolak dokumen cetak. Coba buka aplikasi di tab yang sama.'));
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();

    window.setTimeout(() => {
      const win = frame.contentWindow;
      if (!win) {
        frame.remove();
        reject(new Error('Dialog cetak tidak tersedia di browser ini.'));
        return;
      }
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
        reject(error as Error);
        return;
      }
      // Beberapa browser tidak mengirim afterprint (mis. cetak lewat aplikasi lain).
      window.setTimeout(finish, 2200);
    }, 320);
  });
}

/** Label yang layak dicetak: produk aktif yang punya barcode, SKU, atau ID. */
export function printableLabelProducts(products: Product[]): Product[] {
  return products.filter((product) => product.active && Boolean(labelBarcodeValue(product).trim()));
}
