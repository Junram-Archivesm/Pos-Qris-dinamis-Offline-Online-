/**
 * Membuat ikon PWA (192, 512, maskable 512, Apple touch 180) tanpa dependensi
 * tambahan. Gambarnya sama dengan favicon aplikasi: kotak biru membulat dengan
 * tiga garis putih. Jalankan `node scripts/make-pwa-icons.mjs` bila ikon perlu
 * dibuat ulang; hasilnya disimpan di public/icons.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Jarak bertanda ke kotak membulat; negatif berarti di dalam. */
function roundedBoxDistance(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - (halfW - radius);
  const dy = Math.abs(y - cy) - (halfH - radius);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return outside + Math.min(Math.max(dx, dy), 0) - radius;
}

function mix(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function renderIcon(size, { maskable }) {
  const pixels = Buffer.alloc(size * size * 4);
  const pad = maskable ? 0 : size * 0.02;
  const half = size / 2;
  const radius = maskable ? 0 : size * 0.22;
  // Area desain mengecil untuk ikon maskable agar aman di dalam safe zone 80%.
  const scale = maskable ? 0.78 : 1;
  const barHalfW = size * 0.26 * scale;
  const barHalfH = size * 0.038 * scale;
  const gap = size * 0.115 * scale;
  const barXs = half;
  const barYs = [half - gap, half, half + gap];
  const samples = 3;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let bgCover = 0;
      let barCover = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          if (roundedBoxDistance(px, py, half, half, half - pad, half - pad, radius) <= 0) bgCover += 1;
          for (const barY of barYs) {
            if (roundedBoxDistance(px, py, barXs, barY, barHalfW, barHalfH, barHalfH) <= 0) {
              barCover += 1;
              break;
            }
          }
        }
      }
      const total = samples * samples;
      const bgAlpha = bgCover / total;
      const barAlpha = Math.min(1, barCover / total);

      // Gradien vertikal biru muda → biru tua, sama seperti favicon.
      const t = y / size;
      const r = mix(37, 29, t);
      const g = mix(99, 78, t);
      const b = mix(235, 216, t);

      // Komposit garis putih di atas latar biru, lalu tetap di atas transparansi.
      const innerR = mix(r, 255, barAlpha);
      const innerG = mix(g, 255, barAlpha);
      const innerB = mix(b, 255, barAlpha);

      const idx = (y * size + x) * 4;
      pixels[idx] = innerR;
      pixels[idx + 1] = innerG;
      pixels[idx + 2] = innerB;
      pixels[idx + 3] = Math.round(bgAlpha * 255);
    }
  }

  return encodePng(size, pixels);
}

mkdirSync(outDir, { recursive: true });
const outputs = [
  ['icon-192.png', renderIcon(192, { maskable: false })],
  ['icon-512.png', renderIcon(512, { maskable: false })],
  ['maskable-512.png', renderIcon(512, { maskable: true })],
  ['apple-touch-icon.png', renderIcon(180, { maskable: true })],
];

for (const [name, data] of outputs) {
  writeFileSync(join(outDir, name), data);
  console.log(`public/icons/${name} — ${(data.length / 1024).toFixed(1)} kB`);
}
