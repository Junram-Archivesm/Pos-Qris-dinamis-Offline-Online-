/**
 * Barcode Code 39 tanpa library tambahan: cukup angka, huruf besar, dan
 * beberapa tanda baca (semua barcode produk toko memakai angka). Hasilnya SVG
 * sehingga tajam saat dicetak di label harga maupun struk.
 */
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';

const ENCODINGS = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064, // 0-9
  0x109, 0x049, 0x148, 0x019, 0x118, 0x058, 0x00d, 0x10c, 0x04c, 0x01c, // A-J
  0x103, 0x043, 0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016, // K-T
  0x181, 0x0c1, 0x1c0, 0x091, 0x190, 0x0d0, 0x085, 0x184, 0x0c4, 0x0a8, // U-$
  0x0a2, 0x08a, 0x02a, // / + %
];

const START_STOP = 0x094;
const NARROW = 1;
const WIDE = 2.4;

/** Buang karakter yang tidak didukung Code 39 supaya barcode tetap valid. */
export function barcodeValue(raw: string): string {
  return (raw || '')
    .toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, '')
    .slice(0, 32);
}

function elementsOf(code: number): number[] {
  const widths: number[] = [];
  for (let bit = 8; bit >= 0; bit -= 1) {
    widths.push((code >> bit) & 1 ? WIDE : NARROW);
  }
  return widths;
}

export type BarcodeSvg = { svg: string; modules: number; text: string };

/** Barcode Code 39 sebagai string SVG (viewBox mengikuti jumlah modul). */
export function barcode39(value: string, height = 34): BarcodeSvg {
  const text = barcodeValue(value) || '000';
  const codes = [START_STOP, ...text.split('').map((char) => ENCODINGS[ALPHABET.indexOf(char)] ?? 0), START_STOP];
  const bars: string[] = [];
  let x = 0;

  codes.forEach((code, codeIndex) => {
    elementsOf(code).forEach((width, index) => {
      const isBar = index % 2 === 0;
      if (isBar) {
        bars.push(`<rect x="${x.toFixed(2)}" y="0" width="${width}" height="${height}" />`);
      }
      x += width;
    });
    if (codeIndex < codes.length - 1) x += NARROW;
  });

  const modules = Math.max(1, x);
  return {
    text,
    modules,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${modules} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000">${bars.join('')}</svg>`,
  };
}
