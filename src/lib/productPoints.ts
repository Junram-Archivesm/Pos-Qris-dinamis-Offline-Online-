/**
 * Pengenalan produk lewat titik-titik warna (point-grid) tanpa model Deteksi
 * Objek. Foto produk (atau emoji bila belum ada foto) diubah menjadi peta
 * 10×10 titik warna; bingkai kamera / gambar yang diunggah dicari bagian yang
 * pola titik warnanya paling mirip dengan tiap produk aktif.
 *
 * Skor dicocokkan per sel (warna + susunan) lalu dikalibrasi memakai contoh
 * foto produk nyata: warna produk harus mirip, bentuk latar harus mirip, dan
 * latar polos (meja/dinding) tidak dianggap produk.
 *
 * Semua proses berjalan di perangkat. Hasilnya memakai bentuk `Detection`
 * supaya bisa dicocokkan dan ditampilkan dengan daftar kandidat yang sama.
 */
import type { Product } from '../types';
import type { Detection, DetectionBox } from './teachableModel';

const GRID = 10;
const CELLS = GRID * GRID;
const REF_SIZE = 128;
const ANALYSIS_MAX = 160;
const WINDOW_FRACTIONS = [0.42, 0.6, 0.8];
const WINDOW_ASPECTS = [1, 0.72, 1.38, 0.56];
/** Ambang skor mentah hasil kalibrasi (0–1). */
const DEFAULT_THRESHOLD = 0.45;
/** Kandidat yang jauh di bawah kandidat terbaik dianggap salah cocok. */
const RELATIVE_CUTOFF = 0.8;
/** Jarak warna piksel dari warna latar lokal agar dianggap bagian produk. */
const BG_DISTANCE = 34;
/** Porsi minimum piksel produk dalam satu sel 10×10. */
const CELL_FG_COVERAGE = 0.34;
/** Toleransi beda warna dan terang antar sel saat mencocokkan. */
const CHROMA_SIGMA = 0.07;
const LUMA_SIGMA = 0.55;

type ProductRef = {
  productId: string;
  label: string;
  features: Float32Array;
  mask: Uint8Array;
  maskCount: number;
};

type WindowDesc = {
  features: Float32Array;
  mask: Uint8Array;
};

type RawDetection = {
  productId: string;
  label: string;
  raw: number;
  box: DetectionBox;
};

const refCache = new Map<string, Promise<ProductRef | null>>();
const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function cacheKey(product: Product): string {
  const image = product.image ?? '';
  const tail = image.length > 48 ? image.slice(-48) : image;
  return `${product.id}:${product.name}:${product.emoji}:${image.length}:${tail}`;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(src);
  if (cached) return cached;
  const pending = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
  imageCache.set(src, pending);
  return pending;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function median(values: number[]): number {
  if (!values.length) return 255;
  values.sort((a, b) => a - b);
  return values[values.length >> 1];
}

/**
 * Pisahkan latar dari produk. Latar dianggap area yang tersambung ke tepi
 * gambar dan warnanya mirip warna latar di tepi (putih, abu, atau warna polos
 * lain) atau transparan. Latar yang tidak polos tetap dianggap bagian gambar.
 */
function foregroundMask(data: Uint8ClampedArray, size: number): Uint8Array {
  const borderR: number[] = [];
  const borderG: number[] = [];
  const borderB: number[] = [];
  for (let i = 0; i < size; i += 1) {
    const edge = [i, (size - 1) * size + i, i * size, i * size + (size - 1)];
    for (const index of edge) {
      const offset = index * 4;
      borderR.push(data[offset]);
      borderG.push(data[offset + 1]);
      borderB.push(data[offset + 2]);
    }
  }
  const bgR = median(borderR);
  const bgG = median(borderG);
  const bgB = median(borderB);

  const isBackground = (r: number, g: number, b: number, a: number) => {
    if (a < 30) return true;
    if (r > 232 && g > 232 && b > 232) return true;
    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    return dr * dr + dg * dg + db * db < BG_DISTANCE * BG_DISTANCE;
  };

  const bg = new Uint8Array(size * size);
  const stack: number[] = [];
  const push = (index: number) => {
    if (bg[index]) return;
    const offset = index * 4;
    if (!isBackground(data[offset], data[offset + 1], data[offset + 2], data[offset + 3])) return;
    bg[index] = 1;
    stack.push(index);
  };
  for (let x = 0; x < size; x += 1) {
    push(x);
    push((size - 1) * size + x);
  }
  for (let y = 0; y < size; y += 1) {
    push(y * size);
    push(y * size + size - 1);
  }
  let head = 0;
  while (head < stack.length) {
    const index = stack[head];
    head += 1;
    const y = Math.floor(index / size);
    const x = index % size;
    if (y > 0) push(index - size);
    if (y < size - 1) push(index + size);
    if (x > 0) push(index - 1);
    if (x < size - 1) push(index + 1);
  }
  const mask = new Uint8Array(size * size);
  for (let index = 0; index < size * size; index += 1) mask[index] = bg[index] ? 0 : 1;
  return mask;
}

/** Normalisasi warna sel: kroma (r,g) dan terang relatif terhadap rata-rata. */
function normalizeCells(
  raw: Float32Array,
  mask: Uint8Array,
): { features: Float32Array; maskCount: number } {
  // Hitung rata-rata terang dari sel yang termasuk produk.
  let totalL = 0;
  let count = 0;
  for (let cell = 0; cell < CELLS; cell += 1) {
    if (!mask[cell]) continue;
    const i = cell * 3;
    const l = 0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2];
    totalL += l;
    count += 1;
  }
  const meanL = count ? totalL / count : 1;
  const features = new Float32Array(CELLS * 3);
  for (let cell = 0; cell < CELLS; cell += 1) {
    if (!mask[cell]) continue;
    const i = cell * 3;
    const r = raw[i];
    const g = raw[i + 1];
    const b = raw[i + 2];
    const sum = r + g + b;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (sum > 24) {
      features[i] = r / sum - 1 / 3;
      features[i + 1] = g / sum - 1 / 3;
    }
    features[i + 2] = Math.max(-1.5, Math.min(1.5, (l - meanL) / Math.max(20, meanL))) * 0.6;
  }
  return { features, maskCount: count };
}

/** Ubah gambar referensi (foto/emoji) menjadi vektor ciri titik warna 10×10. */
async function buildReference(product: Product): Promise<ProductRef | null> {
  const canvas = makeCanvas(REF_SIZE, REF_SIZE);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.clearRect(0, 0, REF_SIZE, REF_SIZE);
  let drawn = false;
  if (product.image) {
    const image = await loadImage(product.image);
    if (image && image.naturalWidth && image.naturalHeight) {
      const scale = Math.min(REF_SIZE / image.naturalWidth, REF_SIZE / image.naturalHeight);
      const w = image.naturalWidth * scale;
      const h = image.naturalHeight * scale;
      ctx.drawImage(image, (REF_SIZE - w) / 2, (REF_SIZE - h) / 2, w, h);
      drawn = true;
    }
  }
  if (!drawn) {
    ctx.font = '96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(product.emoji || '📦', REF_SIZE / 2, REF_SIZE / 2 + 4);
  }
  const data = ctx.getImageData(0, 0, REF_SIZE, REF_SIZE).data;
  const fgMask = foregroundMask(data, REF_SIZE);
  let minX = REF_SIZE;
  let minY = REF_SIZE;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < REF_SIZE; y += 1) {
    for (let x = 0; x < REF_SIZE; x += 1) {
      if (!fgMask[y * REF_SIZE + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) {
    minX = 0;
    minY = 0;
    maxX = REF_SIZE - 1;
    maxY = REF_SIZE - 1;
    fgMask.fill(1);
  }
  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  const cellW = boxW / GRID;
  const cellH = boxH / GRID;
  const raw = new Float32Array(CELLS * 3);
  const mask = new Uint8Array(CELLS);
  let cells = 0;
  for (let gy = 0; gy < GRID; gy += 1) {
    for (let gx = 0; gx < GRID; gx += 1) {
      const cell = gy * GRID + gx;
      const sx0 = Math.floor(minX + gx * cellW);
      const sy0 = Math.floor(minY + gy * cellH);
      const sx1 = Math.max(sx0 + 1, Math.floor(minX + (gx + 1) * cellW));
      const sy1 = Math.max(sy0 + 1, Math.floor(minY + (gy + 1) * cellH));
      let r = 0;
      let g = 0;
      let b = 0;
      let total = 0;
      let fg = 0;
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 4));
      const stepY = Math.max(1, Math.floor((sy1 - sy0) / 4));
      for (let y = sy0; y < sy1; y += stepY) {
        for (let x = sx0; x < sx1; x += stepX) {
          total += 1;
          if (!fgMask[y * REF_SIZE + x]) continue;
          const offset = (y * REF_SIZE + x) * 4;
          r += data[offset];
          g += data[offset + 1];
          b += data[offset + 2];
          fg += 1;
        }
      }
      if (!total || fg / total < CELL_FG_COVERAGE) continue;
      raw[cell * 3] = r / fg;
      raw[cell * 3 + 1] = g / fg;
      raw[cell * 3 + 2] = b / fg;
      mask[cell] = 1;
      cells += 1;
    }
  }
  if (cells < 8) return null;
  const { features, maskCount } = normalizeCells(raw, mask);
  return { productId: product.id, label: product.name, features, mask, maskCount };
}

function referenceFor(product: Product): Promise<ProductRef | null> {
  const key = cacheKey(product);
  const cached = refCache.get(key);
  if (cached) return cached;
  const pending = buildReference(product).catch(() => null);
  refCache.set(key, pending);
  return pending;
}

/**
 * Deskripsi jendela gambar uji. Latar lokal diambil dari warna di tepi
 * jendela; piksel yang cukup beda dari latar dianggap bagian produk.
 */
function windowDescriptor(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  box: { x: number; y: number; w: number; h: number },
): WindowDesc | null {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width, Math.floor(box.x + box.w));
  const y1 = Math.min(height, Math.floor(box.y + box.h));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 8 || h < 8) return null;

  // Warna latar: median dari cincin 2 px di tepi jendela.
  const ringR: number[] = [];
  const ringG: number[] = [];
  const ringB: number[] = [];
  const step = Math.max(1, Math.floor((w + h) / 70));
  const sample = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const offset = (y * width + x) * 4;
    ringR.push(pixels[offset]);
    ringG.push(pixels[offset + 1]);
    ringB.push(pixels[offset + 2]);
  };
  for (let x = x0; x < x1; x += step) {
    sample(x, y0);
    sample(x, y0 + 1);
    sample(x, y1 - 1);
    sample(x, y1 - 2);
  }
  for (let y = y0; y < y1; y += step) {
    sample(x0, y);
    sample(x0 + 1, y);
    sample(x1 - 1, y);
    sample(x1 - 2, y);
  }
  const bgR = median(ringR);
  const bgG = median(ringG);
  const bgB = median(ringB);
  const bgDist2 = BG_DISTANCE * BG_DISTANCE;

  /** Bagi area persegi panjang menjadi grid 10×10; sel berisi piksel produk. */
  const buildGrid = (gx0: number, gy0: number, gx1: number, gy1: number) => {
    const gw = Math.max(1, gx1 - gx0);
    const gh = Math.max(1, gy1 - gy0);
    const cellW = gw / GRID;
    const cellH = gh / GRID;
    const raw = new Float32Array(CELLS * 3);
    const mask = new Uint8Array(CELLS);
    let cells = 0;
    for (let gy = 0; gy < GRID; gy += 1) {
      for (let gx = 0; gx < GRID; gx += 1) {
        const cell = gy * GRID + gx;
        const sx0 = gx0 + Math.floor(gx * cellW);
        const sy0 = gy0 + Math.floor(gy * cellH);
        const sx1 = Math.max(sx0 + 1, gx0 + Math.floor((gx + 1) * cellW));
        const sy1 = Math.max(sy0 + 1, gy0 + Math.floor((gy + 1) * cellH));
        let r = 0;
        let g = 0;
        let b = 0;
        let total = 0;
        let fg = 0;
        const stepX = Math.max(1, Math.floor((sx1 - sx0) / 4));
        const stepY = Math.max(1, Math.floor((sy1 - sy0) / 4));
        for (let y = sy0; y < sy1; y += stepY) {
          for (let x = sx0; x < sx1; x += stepX) {
            total += 1;
            const offset = (y * width + x) * 4;
            const pr = pixels[offset];
            const pg = pixels[offset + 1];
            const pb = pixels[offset + 2];
            const dr = pr - bgR;
            const dg = pg - bgG;
            const db = pb - bgB;
            if (dr * dr + dg * dg + db * db <= bgDist2) continue;
            r += pr;
            g += pg;
            b += pb;
            fg += 1;
          }
        }
        if (total && fg / total >= CELL_FG_COVERAGE) {
          raw[cell * 3] = r / fg;
          raw[cell * 3 + 1] = g / fg;
          raw[cell * 3 + 2] = b / fg;
          mask[cell] = 1;
          cells += 1;
        }
      }
    }
    return { raw, mask, cells };
  };

  // Grid kasar dulu: cari sebaran sel produk untuk memotong jendela ke
  // kotak pembatas produk (sama seperti foto referensi yang juga dipotong ke
  // kotak produk). Dengan begitu ukuran/posisi jendela tidak menggeser grid
  // dan warna produk dibandingkan pada sel yang sejajar.
  const coarse = buildGrid(x0, y0, x1, y1);
  if (coarse.cells < CELLS * 0.12) return null;
  let minGx = GRID;
  let maxGx = -1;
  let minGy = GRID;
  let maxGy = -1;
  for (let gy = 0; gy < GRID; gy += 1) {
    for (let gx = 0; gx < GRID; gx += 1) {
      if (!coarse.mask[gy * GRID + gx]) continue;
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;
    }
  }
  if (maxGx < minGx || maxGy < minGy) return null;
  if (maxGx - minGx + 1 < 2 || maxGy - minGy + 1 < 2) return null;
  const coarseW = w / GRID;
  const coarseH = h / GRID;
  const bx0 = Math.max(x0, x0 + Math.floor(minGx * coarseW));
  const by0 = Math.max(y0, y0 + Math.floor(minGy * coarseH));
  const bx1 = Math.min(x1, x0 + Math.floor((maxGx + 1) * coarseW));
  const by1 = Math.min(y1, y0 + Math.floor((maxGy + 1) * coarseH));
  const tight = buildGrid(bx0, by0, Math.max(bx0 + 2, bx1), Math.max(by0 + 2, by1));
  // Butuh cukup banyak sel produk supaya latar polos tidak ikut cocok.
  if (tight.cells < CELLS * 0.25) return null;
  const { features } = normalizeCells(tight.raw, tight.mask);
  return { features, mask: tight.mask };
}

function compareWindow(ref: ProductRef, win: WindowDesc): number {
  let similarity = 0;
  let intersection = 0;
  let union = 0;
  for (let cell = 0; cell < CELLS; cell += 1) {
    const rm = ref.mask[cell];
    const qm = win.mask[cell];
    if (rm || qm) union += 1;
    if (!rm) continue;
    if (!qm) continue;
    intersection += 1;
    const i = cell * 3;
    const dcR = ref.features[i] - win.features[i];
    const dcG = ref.features[i + 1] - win.features[i + 1];
    const dl = ref.features[i + 2] - win.features[i + 2];
    const distance =
      (dcR * dcR + dcG * dcG) / (2 * CHROMA_SIGMA * CHROMA_SIGMA) +
      (dl * dl) / (2 * LUMA_SIGMA * LUMA_SIGMA);
    similarity += Math.exp(-distance);
  }
  if (!ref.maskCount) return 0;
  const colorScore = similarity / ref.maskCount;
  const iou = union ? intersection / union : 0;
  return colorScore * (0.7 + 0.3 * iou);
}

/**
 * Ubah skor mentah pencocokan (0–1) menjadi persentase keyakinan yang wajar.
 * Skor mentah 0,45 (batas terima) → sekitar 44%; 0,60 → sekitar 76%;
 * 0,80 → sekitar 94%. Tidak pernah 100% karena selalu ada ketidakpastian foto.
 */
export function calibratedPointConfidence(raw: number): number {
  const logistic = 1 / (1 + Math.exp(-(raw - 0.48) / 0.09));
  return Math.max(0.05, Math.min(0.97, 0.05 + 0.92 * logistic));
}

export type PointMatchResult = { detections: Detection[]; ms: number };

/**
 * Kenali produk pada bingkai kamera atau gambar lewat pencocokan titik warna.
 * `threshold` 0–1: makin tinggi makin ketat (default 0.45).
 */
export async function recognizeProductsByPoints(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  products: Product[],
  options: { threshold?: number } = {},
): Promise<PointMatchResult> {
  const started = performance.now();
  const active = products.filter((product) => product.active);
  if (!active.length) return { detections: [], ms: 0 };

  const refs = (await Promise.all(active.slice(0, 80).map((product) => referenceFor(product)))).filter(
    (item): item is ProductRef => Boolean(item),
  );
  if (!refs.length) return { detections: [], ms: performance.now() - started };

  let srcW = 0;
  let srcH = 0;
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    srcW = source.videoWidth;
    srcH = source.videoHeight;
  } else if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    srcW = source.naturalWidth;
    srcH = source.naturalHeight;
  } else {
    srcW = source.width;
    srcH = source.height;
  }
  if (!(srcW > 0) || !(srcH > 0)) return { detections: [], ms: performance.now() - started };

  const scale = Math.min(1, ANALYSIS_MAX / Math.max(srcW, srcH));
  const aw = Math.max(16, Math.round(srcW * scale));
  const ah = Math.max(16, Math.round(srcH * scale));
  const canvas = makeCanvas(aw, ah);
  const ctx = canvas?.getContext('2d', { willReadFrequently: true });
  if (!canvas || !ctx) return { detections: [], ms: performance.now() - started };
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, aw, ah);
  ctx.drawImage(source, 0, 0, aw, ah);
  const image = ctx.getImageData(0, 0, aw, ah);
  const pixels = image.data;

  const threshold = Math.max(0.3, Math.min(0.95, options.threshold ?? DEFAULT_THRESHOLD));
  const minDim = Math.min(aw, ah);
  const rawDetections: RawDetection[] = [];

  for (const fraction of WINDOW_FRACTIONS) {
    for (const aspect of WINDOW_ASPECTS) {
      const base = Math.max(12, minDim * fraction);
      const winW = aspect >= 1 ? base : base * aspect;
      const winH = aspect >= 1 ? base / aspect : base;
      if (winW > aw || winH > ah) continue;
      const strideX = Math.max(4, Math.round(winW / 6));
      const strideY = Math.max(4, Math.round(winH / 6));
      for (let y = 0; y + winH <= ah + 0.01; y += strideY) {
        for (let x = 0; x + winW <= aw + 0.01; x += strideX) {
          const box = { x, y, w: winW, h: winH };
          const win = windowDescriptor(pixels, aw, ah, box);
          if (!win) continue;
          let best = -1;
          let bestRef: ProductRef | null = null;
          for (const ref of refs) {
            const score = compareWindow(ref, win);
            if (score > best) {
              best = score;
              bestRef = ref;
            }
          }
          if (!bestRef || best < threshold) continue;
          const mapped: DetectionBox = {
            x: (x / aw) * srcW,
            y: (y / ah) * srcH,
            w: (winW / aw) * srcW,
            h: (winH / ah) * srcH,
          };
          rawDetections.push({ productId: bestRef.productId, label: bestRef.label, raw: best, box: mapped });
        }
      }
    }
  }

  rawDetections.sort((a, b) => b.raw - a.raw);
  const bestRaw = rawDetections[0]?.raw ?? 0;
  const floor = Math.max(threshold, bestRaw * RELATIVE_CUTOFF);
  const picked: Detection[] = [];
  const pickedIds = new Set<string>();
  for (const detection of rawDetections) {
    if (detection.raw < floor) break;
    // Satu produk cukup tampil sekali dengan skor terbaiknya (berdasarkan id,
    // supaya dua produk bernama sama tidak saling menutupi).
    if (pickedIds.has(detection.productId)) continue;
    pickedIds.add(detection.productId);
    picked.push({
      label: detection.label,
      classIndex: -1,
      productId: detection.productId,
      score: calibratedPointConfidence(detection.raw),
      box: detection.box,
    });
    if (picked.length >= 4) break;
  }
  return { detections: picked, ms: performance.now() - started };
}
