import PDF417Common from '@zxing/library/esm/core/pdf417/PDF417Common';

/**
 * Barcode tanpa library encoder tambahan: Code 39, EAN-8, Code 128, dan PDF417.
 * Hasilnya SVG sehingga tajam saat dicetak di label harga maupun struk.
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

/** Pola L (odd parity) untuk digit kiri EAN-8. */
const EAN8_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];

/** Pola R (even parity) adalah kebalikan pola L. */
const EAN8_R = EAN8_L.map((bits) => bits.replace(/[01]/g, (bit) => (bit === '1' ? '0' : '1')));

/** Digit cek EAN-8 dari 7 digit awal. */
export function ean8CheckDigit(digits7: string): number {
  const seven = digits7.replace(/\D/g, '').padStart(7, '0').slice(0, 7);
  let sum = 0;
  for (let index = 0; index < 7; index += 1) {
    sum += Number(seven[index]) * (index % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Kode EAN-8 (8 digit) dari kode produk. Barcode 8 digit yang digit ceknya benar
 * dipakai apa adanya; angka 1–7 digit dilengkapi nol di depan; kode lain
 * (mis. SKU berhuruf) diubah menjadi 7 digit tetap dari hash teksnya.
 */
export function ean8Code(raw: string): string {
  const original = String(raw ?? '').trim();
  const digits = original.replace(/\D/g, '');
  if (digits.length === 8 && ean8CheckDigit(digits.slice(0, 7)) === Number(digits[7])) {
    return digits;
  }
  let seven: string;
  if (digits.length === 8) {
    seven = digits.slice(0, 7);
  } else if (digits.length >= 7) {
    seven = digits.slice(-7);
  } else if (digits.length > 0 && !/[a-z]/i.test(original)) {
    seven = digits.padStart(7, '0');
  } else {
    let hash = 2166136261;
    const text = original || '0';
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    seven = String(hash % 10000000).padStart(7, '0');
  }
  return `${seven}${ean8CheckDigit(seven)}`;
}

/** Barcode EAN-8 (67 modul + 7 modul quiet zone kiri/kanan) sebagai SVG pendek. */
export function barcodeEan8(value: string, height = 34): BarcodeSvg {
  const text = ean8Code(value);
  const quiet = 7;
  let bits = '101';
  for (const char of text.slice(0, 4)) bits += EAN8_L[Number(char)] ?? EAN8_L[0];
  bits += '01010';
  for (const char of text.slice(4)) bits += EAN8_R[Number(char)] ?? EAN8_R[0];
  bits += '101';

  const bars: string[] = [];
  let start = -1;
  for (let index = 0; index <= bits.length; index += 1) {
    const isBar = index < bits.length && bits[index] === '1';
    if (isBar && start < 0) start = index;
    if (!isBar && start >= 0) {
      const x = quiet + start;
      bars.push(`<rect x="${x}" y="0" width="${index - start}" height="${height}" />`);
      start = -1;
    }
  }

  const modules = bits.length + quiet * 2;
  return {
    text,
    modules,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${modules} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000">${bars.join('')}</svg>`,
  };
}

/** Format barcode yang bisa dipilih untuk label harga. */
export type BarcodeKind = 'ean8' | 'code128' | 'pdf417';

/** Pola 107 simbol Code 128 (0–105 + stop 106) sebagai bit 1 = bar hitam. */
const CODE128_PATTERNS = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
  '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
  '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
  '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
  '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
  '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
  '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
  '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
  '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
  '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
  '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
  '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
  '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
  '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
  '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
  '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
  '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
  '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
  '11010011100', '1100011101011',
];

function bitRuns(bits: string, xOffset: number, y: number, barHeight: number): string {
  const rects: string[] = [];
  let start = -1;
  for (let index = 0; index <= bits.length; index += 1) {
    const isBar = index < bits.length && bits[index] === '1';
    if (isBar && start < 0) start = index;
    if (!isBar && start >= 0) {
      rects.push(
        `<rect x="${xOffset + start}" y="${y}" width="${index - start}" height="${barHeight}" />`,
      );
      start = -1;
    }
  }
  return rects.join('');
}

/** Barcode Code 128B (teks ASCII 32–126) sebagai SVG. */
export function barcodeCode128(value: string, height = 34): BarcodeSvg {
  const text = (String(value ?? '').trim() || '0').replace(/[^\x20-\x7e]/g, '?');
  const codes = [104];
  for (const char of text) codes.push(char.charCodeAt(0) - 32);
  let checksum = 104;
  for (let index = 1; index < codes.length; index += 1) {
    checksum += codes[index] * index;
  }
  codes.push(checksum % 103, 106);
  const bits = codes.map((code) => CODE128_PATTERNS[code] ?? CODE128_PATTERNS[0]).join('');
  const quiet = 10;
  const modules = bits.length + quiet * 2;
  return {
    text,
    modules,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${modules} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000">${bitRuns(bits, quiet, 0, height)}</svg>`,
  };
}

type Pdf417Clusters = { 0: Uint32Array; 3: Uint32Array; 6: Uint32Array };
let pdf417ClustersCache: Pdf417Clusters | null = null;

/** Pola 17 modul tiap codeword PDF417 untuk cluster 0, 3, dan 6. */
function pdf417Clusters(): Pdf417Clusters {
  if (pdf417ClustersCache) return pdf417ClustersCache;
  const clusters: Pdf417Clusters = {
    0: new Uint32Array(929),
    3: new Uint32Array(929),
    6: new Uint32Array(929),
  };
  const symbols = PDF417Common.SYMBOL_TABLE;
  // CODEWORD_TABLE ada saat runtime, tetapi ditandai private di file deklarasi ZXing.
  const words = (PDF417Common as unknown as { CODEWORD_TABLE: Int32Array }).CODEWORD_TABLE;
  for (let index = 0; index < symbols.length; index += 1) {
    const symbol = symbols[index] & 0x1ffff;
    const widths: number[] = [];
    let current = 0;
    let run = 0;
    for (let bit = 16; bit >= 0; bit -= 1) {
      const value = (symbol >> bit) & 1;
      if (bit === 16) {
        current = value;
        run = 1;
      } else if (value === current) {
        run += 1;
      } else {
        widths.push(run);
        current = value;
        run = 1;
      }
    }
    widths.push(run);
    if (widths.length !== 8) continue;
    const cluster = (((widths[0] - widths[2] + widths[4] - widths[6]) % 9) + 9) % 9;
    if (cluster !== 0 && cluster !== 3 && cluster !== 6) continue;
    const word = (words[index] - 1) % 929;
    clusters[cluster][word] = symbol;
  }
  pdf417ClustersCache = clusters;
  return clusters;
}

/** Generator polynomial Reed-Solomon PDF417 di GF(929), koefisien menurun. */
function pdf417Generator(k: number): number[] {
  let poly = [1];
  let root = 1;
  for (let index = 1; index <= k; index += 1) {
    root = (root * 3) % 929;
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = (next[j] + poly[j]) % 929;
      next[j + 1] = (next[j + 1] - poly[j] * root) % 929;
    }
    poly = next.map((value) => ((value % 929) + 929) % 929);
  }
  return poly;
}

function pdf417ErrorCorrection(data: number[], k: number): number[] {
  // Koefisien konstanta dulu (sama dengan tabel EC_COEFFICIENTS PDF417).
  const table = pdf417Generator(k).slice(1).reverse();
  const ecc = new Array(k).fill(0);
  for (const codeword of data) {
    const t1 = (codeword + ecc[k - 1]) % 929;
    for (let j = k - 1; j >= 1; j -= 1) {
      const t2 = (t1 * table[j]) % 929;
      ecc[j] = (ecc[j - 1] + 929 - t2) % 929;
    }
    ecc[0] = (929 - (t1 * table[0]) % 929) % 929;
  }
  return ecc.map((value) => (value === 0 ? 0 : 929 - value)).reverse();
}

/** Data PDF417 dengan byte compaction (latch 901) untuk teks apa pun. */
function pdf417DataCodewords(text: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(text)).slice(0, 400);
  const out: number[] = [901];
  let index = 0;
  while (index + 6 <= bytes.length) {
    let value = 0;
    for (let j = 0; j < 6; j += 1) value = value * 256 + bytes[index + j];
    const group = new Array(5).fill(0);
    for (let j = 4; j >= 0; j -= 1) {
      group[j] = value % 900;
      value = Math.floor(value / 900);
    }
    out.push(...group);
    index += 6;
  }
  for (; index < bytes.length; index += 1) out.push(bytes[index] % 900);
  return out;
}

/** Barcode 2D PDF417 sebagai SVG (module persegi, tidak diregangkan). */
export function barcodePdf417(value: string): BarcodeSvg {
  const raw = String(value ?? '').trim() || '0';
  const data = pdf417DataCodewords(raw);
  const ecLevel = data.length < 41 ? 2 : data.length < 161 ? 3 : 4;
  const ecCount = 1 << (ecLevel + 1);
  // +1 untuk Symbol Length Descriptor yang wajib ada di codeword pertama.
  const needed = data.length + ecCount + 1;
  let cols = Math.min(30, Math.max(1, Math.round((Math.sqrt(4761 + 68 * 2 * 3 * needed) - 69) / 34)));
  let rows = Math.ceil(needed / cols);
  if (rows < 3 || rows > 90) {
    rows = Math.min(90, Math.max(3, rows));
    cols = Math.min(30, Math.max(1, Math.ceil(needed / rows)));
  }
  let capacity = cols * rows;
  if (capacity < needed) {
    rows = Math.ceil(needed / cols);
    capacity = cols * rows;
  }
  if (capacity - needed > 0 && capacity - rows === needed - 1) {
    rows -= 1;
    capacity = cols * rows;
  }
  const padCount = Math.max(0, capacity - needed);
  for (let index = 0; index < padCount; index += 1) data.push(900);
  const symbolLength = capacity - ecCount;
  data.unshift(symbolLength);
  const codewords = [...data, ...pdf417ErrorCorrection(data, ecCount)];

  const clusters = pdf417Clusters();
  const START = '11111111010101000';
  const STOP = '111111101000101001';
  const pattern = (table: Uint32Array, word: number) =>
    ((table[word] ?? 0) >>> 0).toString(2).padStart(17, '0');
  const rowBits: string[] = [];
  let cursor = 0;
  for (let y = 0; y < rows; y += 1) {
    const cluster = y % 3;
    const table = clusters[(cluster * 3) as 0 | 3 | 6];
    const base = 30 * Math.floor(y / 3);
    let left: number;
    let right: number;
    if (cluster === 0) {
      left = base + Math.floor((rows - 1) / 3);
      right = base + (cols - 1);
    } else if (cluster === 1) {
      left = base + ecLevel * 3 + ((rows - 1) % 3);
      right = base + Math.floor((rows - 1) / 3);
    } else {
      left = base + (cols - 1);
      right = base + ecLevel * 3 + ((rows - 1) % 3);
    }
    let bits = START + pattern(table, left);
    for (let x = 0; x < cols; x += 1) {
      bits += pattern(table, codewords[cursor] ?? 0);
      cursor += 1;
    }
    bits += pattern(table, right) + STOP;
    rowBits.push(bits);
  }

  const quietX = 8;
  const quietY = 2;
  const rowHeight = 3;
  const width = rowBits[0].length + quietX * 2;
  const height = rowBits.length * rowHeight + quietY * 2;
  const rects = rowBits
    .map((bits, row) => bitRuns(bits, quietX, quietY + row * rowHeight, rowHeight))
    .join('');
  const text = raw.length > 28 ? `${raw.slice(0, 28)}…` : raw;
  return {
    text,
    modules: width,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" fill="#000">${rects}</svg>`,
  };
}

/** Render barcode sesuai format pilihan label harga. */
export function renderBarcodeSvg(kind: BarcodeKind, value: string, height = 34): BarcodeSvg {
  if (kind === 'code128') return barcodeCode128(value, height);
  if (kind === 'pdf417') return barcodePdf417(value);
  return barcodeEan8(value, height);
}
