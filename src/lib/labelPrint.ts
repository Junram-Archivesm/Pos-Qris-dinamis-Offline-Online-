/**
 * Label harga + barcode: susun lembar A4 berisi label produk terpilih lalu
 * kirim ke dialog cetak lewat iframe tersembunyi (tanpa library tambahan).
 */
import type { Product, StoreSettings } from '../types';
import { productPrice } from './productPricing';
import { barcode39, barcodeValue } from './barcode';
import { rupiah } from './format';

export type LabelSize = '40x30' | '50x30' | '58x40';

/** Isi label yang dicetak: lengkap, harga saja, atau barcode saja. */
export type LabelMode = 'both' | 'price' | 'barcode';

export const LABEL_MODES: { value: LabelMode; label: string; note: string }[] = [
  { value: 'both', label: 'Harga + barcode', note: 'Nama, harga, dan barcode' },
  { value: 'price', label: 'Harga saja', note: 'Nama dan harga tanpa barcode' },
  { value: 'barcode', label: 'Barcode saja', note: 'Nama dan barcode tanpa harga' },
];

export const LABEL_SIZES: { value: LabelSize; label: string; width: number; height: number; note: string }[] = [
  { value: '40x30', label: '40 × 30 mm', width: 40, height: 30, note: 'Label kecil, satu baris harga' },
  { value: '50x30', label: '50 × 30 mm', width: 50, height: 30, note: 'Label sedang, nama lebih lega' },
  { value: '58x40', label: '58 × 40 mm', width: 58, height: 40, note: 'Label besar untuk rak display' },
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

export function buildLabelsHtml(
  settings: StoreSettings,
  products: Product[],
  size: LabelSize = '40x30',
  mode: LabelMode = 'both',
): string {
  const dims = LABEL_SIZES.find((item) => item.value === size) ?? LABEL_SIZES[0];
  const showPrice = mode !== 'barcode';
  const showBarcode = mode !== 'price';
  const labels = products
    .map((product) => {
      const barcode = showBarcode ? barcode39(labelBarcodeValue(product), 26) : null;
      return `<article class="label mode-${mode}">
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
  @page { size: A4; margin: 8mm; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; color: #111; }
  /* Jarak 6 mm antar label memudahkan gunting; ruang putih di sekitar barcode
     menjaga barcode tetap terbaca jelas oleh mata dan scanner. */
  .sheet {
    display: grid; grid-template-columns: repeat(auto-fill, ${dims.width}mm);
    column-gap: 6mm; row-gap: 6mm; padding: 2mm 0; justify-content: start;
  }
  .label {
    width: ${dims.width}mm; height: ${dims.height}mm; border: 0.3mm dashed #b9b2a6; border-radius: 1.8mm;
    padding: 2.2mm 2.8mm; display: flex; flex-direction: column; justify-content: space-between;
    overflow: hidden; break-inside: avoid; page-break-inside: avoid; background: #fff;
  }
  .store { font-size: 6pt; letter-spacing: 0.04em; text-transform: uppercase; color: #7a6a58; }
  .name { font-size: 7.5pt; font-weight: 700; line-height: 1.15; max-height: 7.2mm; overflow: hidden; }
  .price { font-size: 11.5pt; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; }
  .code { margin: 1.2mm 0 0.8mm; padding: 0 1mm; }
  .code svg { width: 100%; height: 7mm; display: block; }
  .digits { font-size: 6pt; letter-spacing: 0.14em; text-align: center; font-family: 'Courier New', monospace; }
  .label.mode-price .name { font-size: 9pt; max-height: 11mm; }
  .label.mode-price .price { font-size: 16pt; }
  .label.mode-barcode .name { max-height: 9mm; }
  .label.mode-barcode .code { margin-top: auto; padding: 0 1.4mm; }
  .label.mode-barcode .code svg { height: 10mm; }
  .label.mode-barcode .digits { font-size: 7pt; }
</style>
</head>
<body><main class="sheet">${labels}</main></body>
</html>`;
}

/** Cetak label lewat iframe tersembunyi agar halaman kasir tidak ikut tercetak. */
export function printPriceLabels(
  settings: StoreSettings,
  products: Product[],
  size: LabelSize = '40x30',
  mode: LabelMode = 'both',
): Promise<void> {
  const html = buildLabelsHtml(settings, products, size, mode);
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    frame.srcdoc = html;

    const cleanup = () => {
      window.setTimeout(() => frame.remove(), 400);
      resolve();
    };

    frame.onload = () => {
      try {
        const win = frame.contentWindow;
        if (!win) throw new Error('Dialog cetak tidak tersedia di browser ini.');
        win.focus();
        win.print();
        cleanup();
      } catch (error) {
        frame.remove();
        reject(error as Error);
      }
    };
    frame.onerror = () => {
      frame.remove();
      reject(new Error('Label gagal disiapkan.'));
    };

    document.body.appendChild(frame);
    window.setTimeout(() => {
      if (document.body.contains(frame)) {
        frame.remove();
        resolve();
      }
    }, 12000);
  });
}

/** Label yang layak dicetak: produk aktif dengan barcode atau SKU. */
export function printableLabelProducts(products: Product[]): Product[] {
  return products.filter((product) => product.active && Boolean(barcodeValue(labelBarcodeValue(product))));
}
