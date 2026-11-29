/**
 * Deteksi objek on-device untuk scan stok & kasir.
 *
 * Mendukung dua keluarga model DETR yang umum diekspor ke ONNX:
 * - RF-DETR (Roboflow): input "input" [1,3,H,W], normalisasi ImageNet,
 *   output "dets" (cxcywh ternormalisasi) + "labels" (logit mentah, harus sigmoid).
 * - RT-DETR (lyuwenyu): input "images" + "orig_target_sizes",
 *   output "labels" (id kelas) + "boxes" (xyxy piksel) + "scores".
 *
 * Model tidak dikirim ke server: file .onnx disimpan di IndexedDB perangkat dan
 * dijalankan lewat ONNX Runtime Web. Mesin WASM (~15 MB) dimuat dari /ort bila
 * tersedia, lalu dari CDN, dan disimpan di Cache Storage agar pemakaian
 * berikutnya tetap offline tanpa membengkakkan paket unggahan.
 */
import type { StoreSettings } from '../types';

export type DetectionBox = { x: number; y: number; w: number; h: number };

export type Detection = {
  /** Nama kelas berdasarkan daftar label di Pengaturan. */
  label: string;
  classIndex: number;
  score: number;
  box: DetectionBox;
};

export type DetectionModelMeta = {
  name: string;
  size: number;
  updatedAt: string;
};

export type DetectionRuntimeSettings = {
  threshold: number;
  normalize: StoreSettings['detectNormalize'];
  background: StoreSettings['detectBackground'];
  labels: string[];
};

export type DetectionResult = {
  detections: Detection[];
  imageWidth: number;
  imageHeight: number;
  inputWidth: number;
  inputHeight: number;
  ms: number;
  modelName: string;
};

type TensorLike = {
  name: string;
  dims: number[];
  data: ArrayLike<number | bigint>;
};

const DB_NAME = 'kasir-pro-deteksi';
const STORE = 'model';
const KEY = 'utama';
const MAX_MODEL_BYTES = 160 * 1024 * 1024;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Penyimpanan model tidak tersedia di browser ini.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Gagal membuka penyimpanan model.'));
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Penyimpanan model gagal.'));
    });
  } finally {
    db.close();
  }
}

type StoredModel = DetectionModelMeta & { bytes: ArrayBuffer };

export async function getDetectionMeta(): Promise<DetectionModelMeta | null> {
  try {
    const stored = await withStore<StoredModel | undefined>('readonly', (store) => store.get(KEY));
    if (!stored) return null;
    return { name: stored.name, size: stored.size, updatedAt: stored.updatedAt };
  } catch {
    return null;
  }
}

export async function saveDetectionModel(file: File): Promise<DetectionModelMeta> {
  if (!file.name.toLowerCase().endsWith('.onnx')) {
    throw new Error('Pilih file model ONNX (.onnx) hasil ekspor RF-DETR atau RT-DETR.');
  }
  if (file.size > MAX_MODEL_BYTES) {
    throw new Error('Ukuran model melebihi 160 MB. Ekspor model yang lebih kecil (mis. RF-DETR Nano/INT8).');
  }
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength < 64) throw new Error('File model tidak valid atau kosong.');
  const meta: DetectionModelMeta = {
    name: file.name,
    size: file.size,
    updatedAt: new Date().toISOString(),
  };
  await withStore<IDBValidKey>('readwrite', (store) => store.put({ ...meta, bytes }, KEY));
  resetDetector();
  return meta;
}

export async function deleteDetectionModel(): Promise<void> {
  try {
    await withStore<undefined>('readwrite', (store) => store.delete(KEY));
  } finally {
    resetDetector();
  }
}

async function readModelBytes(): Promise<ArrayBuffer | null> {
  const stored = await withStore<StoredModel | undefined>('readonly', (store) => store.get(KEY));
  return stored?.bytes ?? null;
}

type LoadedDetector = {
  // Tipe sesi ORT sengaja longgar supaya modul ini tidak menarik ORT ke bundle awal.
  session: {
    run: (feeds: Record<string, unknown>) => Promise<Record<string, { dims: readonly number[]; data: ArrayLike<number | bigint> }>>;
    release: () => Promise<void>;
  };
  meta: DetectionModelMeta;
  inputNames: string[];
  outputNames: string[];
  imageInput: string;
  inputWidth: number;
  inputHeight: number;
};

let cachedDetector: LoadedDetector | null = null;
let loadingDetector: Promise<LoadedDetector | null> | null = null;
let wasmBinaryPromise: Promise<ArrayBuffer> | null = null;

/** Versi harus sama dengan onnxruntime-web di package.json. */
const ORT_VERSION = '1.31.1';
const LOCAL_WASM = '/ort/ort-wasm-simd-threaded.wasm';
const CDN_WASM = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort-wasm-simd-threaded.wasm`;
const ENGINE_CACHE = 'kasir-pro-ort-engine';

/** Magic bytes "\0asm" — memastikan yang terunduh benar-benar WebAssembly. */
function isWasm(bytes: ArrayBuffer): boolean {
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  return head.length === 4 && head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d;
}

/** Mesin yang pernah diunduh disimpan lokal agar deteksi berikutnya offline. */
async function cachedEngine(): Promise<ArrayBuffer | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(ENGINE_CACHE);
    const hit = await cache.match(CDN_WASM);
    if (!hit) return null;
    const bytes = await hit.arrayBuffer();
    return isWasm(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

async function rememberEngine(bytes: ArrayBuffer): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(ENGINE_CACHE);
    await cache.put(CDN_WASM, new Response(bytes, { headers: { 'content-type': 'application/wasm' } }));
  } catch {
    // Cache Storage bisa diblokir (mode privat); deteksi tetap jalan tanpa cache.
  }
}

async function fetchEngine(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`status ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (!isWasm(bytes)) throw new Error('berkas bukan WebAssembly');
  return bytes;
}

/**
 * Urutan pemuatan: cache perangkat → berkas lokal /ort → CDN. Hosting statis
 * tidak menyertakan berkas 15 MB ini, jadi permintaan /ort bisa dibalas halaman
 * SPA; pemeriksaan magic bytes membuat kasus itu jatuh ke CDN.
 */
function getWasmBinary(): Promise<ArrayBuffer> {
  if (!wasmBinaryPromise) {
    wasmBinaryPromise = (async () => {
      const cached = await cachedEngine();
      if (cached) return cached;
      for (const url of [LOCAL_WASM, CDN_WASM]) {
        try {
          const bytes = await fetchEngine(url);
          void rememberEngine(bytes);
          return bytes;
        } catch {
          // Sumber berikutnya.
        }
      }
      throw new Error(`tidak tersedia di ${LOCAL_WASM} maupun CDN`);
    })().catch((error) => {
      wasmBinaryPromise = null;
      throw new Error(`Gagal memuat mesin deteksi: ${(error as Error).message}`);
    });
  }
  return wasmBinaryPromise;
}

export function resetDetector(): void {
  if (cachedDetector) void cachedDetector.session.release().catch(() => undefined);
  cachedDetector = null;
  loadingDetector = null;
}

export type DetectorInfo = {
  meta: DetectionModelMeta;
  inputWidth: number;
  inputHeight: number;
  inputNames: string[];
  outputNames: string[];
};

export async function getDetectorInfo(): Promise<DetectorInfo | null> {
  const detector = await getDetector();
  if (!detector) return null;
  return {
    meta: detector.meta,
    inputWidth: detector.inputWidth,
    inputHeight: detector.inputHeight,
    inputNames: detector.inputNames,
    outputNames: detector.outputNames,
  };
}

async function getDetector(): Promise<LoadedDetector | null> {
  if (cachedDetector) return cachedDetector;
  if (loadingDetector) return loadingDetector;
  loadingDetector = (async () => {
    const meta = await getDetectionMeta();
    if (!meta) return null;
    const bytes = await readModelBytes();
    if (!bytes) return null;

    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = await getWasmBinary();

    let session: unknown;
    try {
      session = await ort.InferenceSession.create(new Uint8Array(bytes), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
    } catch (error) {
      throw new Error(`Model ONNX gagal dimuat: ${(error as Error).message}`);
    }

    const typed = session as {
      inputNames: readonly string[];
      outputNames: readonly string[];
      inputMetadata: readonly { name: string; isTensor: boolean; shape?: ReadonlyArray<number | string> }[];
    };
    const inputNames = [...typed.inputNames];
    const outputNames = [...typed.outputNames];
    if (!inputNames.length) throw new Error('Model tidak memiliki input tensor.');

    const imageInput =
      inputNames.find((name) => /^(input|images?|image_tensor)$/i.test(name)) ?? inputNames[0];
    const imageMeta = typed.inputMetadata?.find((item) => item.name === imageInput);
    const shape = (imageMeta?.shape ?? []).map((value) => (typeof value === 'number' ? value : Number(value)));
    const height = shape.length === 4 && shape[2] > 0 ? shape[2] : 560;
    const width = shape.length === 4 && shape[3] > 0 ? shape[3] : height;

    const detector: LoadedDetector = {
      session: session as LoadedDetector['session'],
      meta,
      inputNames,
      outputNames,
      imageInput,
      inputWidth: width,
      inputHeight: height,
    };
    cachedDetector = detector;
    return detector;
  })();

  try {
    return await loadingDetector;
  } catch (error) {
    loadingDetector = null;
    throw error;
  }
}

function numeric(value: number | bigint): number {
  return typeof value === 'bigint' ? Number(value) : value;
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-Math.max(-60, Math.min(60, value))));
}

function clampBox(box: DetectionBox, width: number, height: number): DetectionBox {
  const x = Math.max(0, Math.min(width, box.x));
  const y = Math.max(0, Math.min(height, box.y));
  return {
    x,
    y,
    w: Math.max(0, Math.min(width - x, box.w)),
    h: Math.max(0, Math.min(height - y, box.h)),
  };
}

/**
 * Decoder murni (tanpa DOM) — juga dipakai oleh uji Node.
 * Memilih tensor berdasarkan NAMA, karena RF-DETR dapat memiliki bentuk `labels`
 * yang sama persis dengan `dets` saat jumlah kelas = 3.
 */
export function decodeDetections(
  tensors: TensorLike[],
  labels: string[],
  imageWidth: number,
  imageHeight: number,
  options: { threshold: number; background: StoreSettings['detectBackground'] },
): Detection[] {
  const find = (pattern: RegExp) => tensors.find((tensor) => pattern.test(tensor.name));
  const boxT = find(/dets|boxes|pred_boxes|bbox/i);
  const scoreT = find(/scores?$|confidence/i);
  const classT = scoreT ? find(/^labels$|classes?$|class_ids$/i) : undefined;
  const logitT = find(/logits|pred_logits/i) ?? (!classT ? find(/labels/i) : undefined);

  const detections: Detection[] = [];
  const threshold = Math.max(0, Math.min(1, options.threshold));

  const pushBox = (
    raw: number[],
    score: number,
    classIndex: number,
    label: string,
    normalized: boolean,
    format: 'cxcywh' | 'xyxy',
  ) => {
    if (!Number.isFinite(score) || score < threshold) return;
    let x: number;
    let y: number;
    let w: number;
    let h: number;
    if (format === 'cxcywh') {
      const cx = normalized ? raw[0] * imageWidth : raw[0];
      const cy = normalized ? raw[1] * imageHeight : raw[1];
      w = normalized ? raw[2] * imageWidth : raw[2];
      h = normalized ? raw[3] * imageHeight : raw[3];
      x = cx - w / 2;
      y = cy - h / 2;
    } else {
      const scaleX = normalized ? imageWidth : 1;
      const scaleY = normalized ? imageHeight : 1;
      x = raw[0] * scaleX;
      y = raw[1] * scaleY;
      w = (raw[2] - raw[0]) * scaleX;
      h = (raw[3] - raw[1]) * scaleY;
    }
    if (!(w > 0) || !(h > 0)) return;
    detections.push({
      label,
      classIndex,
      score,
      box: clampBox({ x, y, w, h }, imageWidth, imageHeight),
    });
  };

  // RT-DETR hasil postprocess: labels (id kelas), boxes (xyxy piksel), scores.
  if (boxT && classT && scoreT) {
    const queries = Math.floor(boxT.data.length / 4);
    const scoreCount = scoreT.data.length;
    const perQuery = scoreCount === queries;
    const classCount = perQuery ? 1 : Math.max(1, Math.round(scoreCount / Math.max(1, queries)));
    for (let q = 0; q < queries; q += 1) {
      const classIndex = Math.trunc(numeric(classT.data[q] ?? -1));
      if (classIndex < 0) continue;
      let score = 0;
      if (perQuery) {
        score = numeric(scoreT.data[q] ?? 0);
      } else {
        const offset = q * classCount + Math.min(classIndex, classCount - 1);
        score = numeric(scoreT.data[offset] ?? 0);
      }
      const box = [0, 1, 2, 3].map((offset) => numeric(boxT.data[q * 4 + offset] ?? 0));
      const maxAbs = Math.max(...box.map((value) => Math.abs(value)));
      const normalized = maxAbs <= 2.5;
      const label = labels[classIndex] ?? `kelas ${classIndex + 1}`;
      pushBox(box, score, classIndex, label, normalized, 'xyxy');
    }
    return finish(detections);
  }

  // RF-DETR: logit mentah [1,Q,C], box cxcywh ternormalisasi.
  if (boxT && logitT) {
    const queries = Math.floor(boxT.data.length / 4);
    const lastDim = logitT.dims[logitT.dims.length - 1];
    const classCount =
      typeof lastDim === 'number' && lastDim > 0
        ? lastDim
        : Math.floor(logitT.data.length / Math.max(1, queries));
    if (classCount < 1) return [];
    // Slot background: RF-DETR custom/Roboflow memakai slot terakhir (num_classes + 1).
    let backgroundIndex = -1;
    if (classCount > labels.length) {
      backgroundIndex =
        options.background === 'last' ? classCount - 1 : options.background === 'first' ? 0 : -1;
    }
    const classIds = Array.from({ length: classCount }, (_, index) => index).filter(
      (index) => index !== backgroundIndex,
    );

    for (let q = 0; q < queries; q += 1) {
      let bestScore = -1;
      let bestSlot = -1;
      for (const slot of classIds) {
        const raw = numeric(logitT.data[q * classCount + slot] ?? 0);
        const score = sigmoid(raw);
        if (score > bestScore) {
          bestScore = score;
          bestSlot = slot;
        }
      }
      if (bestSlot < 0) continue;
      const classIndex = backgroundIndex >= 0 && bestSlot > backgroundIndex ? bestSlot - 1 : bestSlot;
      const label = labels[classIndex] ?? labels[bestSlot] ?? `kelas ${classIndex + 1}`;
      const box = [0, 1, 2, 3].map((offset) => numeric(boxT.data[q * 4 + offset] ?? 0));
      const maxAbs = Math.max(...box.map((value) => Math.abs(value)));
      pushBox(box, bestScore, classIndex, label, maxAbs <= 2.5, 'cxcywh');
    }
    return finish(detections);
  }

  // Fallback: satu tensor gabungan [1,Q,4+C] (boxes + skor).
  if (!boxT && tensors.length === 1 && tensors[0].dims.length === 3) {
    const tensor = tensors[0];
    const columns = tensor.dims[tensor.dims.length - 1];
    const queries = Math.floor(tensor.data.length / Math.max(1, columns));
    if (columns > 4) {
      const classes = columns - 4;
      const classIds = Array.from({ length: classes }, (_, index) => index);
      for (let q = 0; q < queries; q += 1) {
        let best = -1;
        let bestIndex = 0;
        for (const index of classIds) {
          const score = numeric(tensor.data[q * columns + 4 + index] ?? 0);
          if (score > best) {
            best = score;
            bestIndex = index;
          }
        }
        const box = [0, 1, 2, 3].map((offset) => numeric(tensor.data[q * columns + offset] ?? 0));
        const maxAbs = Math.max(...box.map((value) => Math.abs(value)));
        pushBox(box, best, bestIndex, labels[bestIndex] ?? `kelas ${bestIndex + 1}`, maxAbs <= 2.5, 'cxcywh');
      }
    }
  }

  return finish(detections);
}

function finish(detections: Detection[]): Detection[] {
  return detections.sort((a, b) => b.score - a.score).slice(0, 30);
}

async function sourceSize(source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageBitmap) {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    return { width: source.width, height: source.height };
  }
  return { width: source.width, height: source.height };
}

export async function detectObjects(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  settings: DetectionRuntimeSettings,
): Promise<DetectionResult> {
  if (!settings.labels.length) {
    throw new Error('Daftar label kelas masih kosong. Isi di Pengaturan → Deteksi Objek.');
  }
  const detector = await getDetector();
  if (!detector) {
    throw new Error('Belum ada model deteksi. Unggah file .onnx di Pengaturan → Deteksi Objek.');
  }
  const { width: imageWidth, height: imageHeight } = await sourceSize(source);
  if (!(imageWidth > 0) || !(imageHeight > 0)) throw new Error('Gambar belum siap untuk dideteksi.');

  const width = detector.inputWidth;
  const height = detector.inputHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas tidak tersedia untuk preprocessing.');
  ctx.drawImage(source, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;

  const mean = settings.normalize === 'imagenet' ? [0.485, 0.456, 0.406] : [0, 0, 0];
  const std = settings.normalize === 'imagenet' ? [0.229, 0.224, 0.225] : [1, 1, 1];
  const plane = width * height;
  const input = new Float32Array(plane * 3);
  for (let index = 0; index < plane; index += 1) {
    const r = pixels[index * 4] / 255;
    const g = pixels[index * 4 + 1] / 255;
    const b = pixels[index * 4 + 2] / 255;
    input[index] = (r - mean[0]) / std[0];
    input[plane + index] = (g - mean[1]) / std[1];
    input[plane * 2 + index] = (b - mean[2]) / std[2];
  }

  const ort = await import('onnxruntime-web/wasm');
  const feeds: Record<string, unknown> = {
    [detector.imageInput]: new ort.Tensor('float32', input, [1, 3, height, width]),
  };
  const sizeInput = detector.inputNames.find((name) => name !== detector.imageInput);
  if (sizeInput) {
    if (!/orig|size|shape/i.test(sizeInput)) {
      throw new Error(
        `Input model "${sizeInput}" belum didukung. Gunakan ekspor ONNX RF-DETR atau RT-DETR standar.`,
      );
    }
    feeds[sizeInput] = new ort.Tensor(
      'int64',
      BigInt64Array.from([BigInt(imageWidth), BigInt(imageHeight)]),
      [1, 2],
    );
  }

  const started = performance.now();
  let outputs: Awaited<ReturnType<LoadedDetector['session']['run']>>;
  try {
    outputs = await detector.session.run(feeds);
  } catch (error) {
    throw new Error(`Deteksi gagal dijalankan: ${(error as Error).message}`);
  }
  const ms = performance.now() - started;
  const tensors: TensorLike[] = detector.outputNames
    .filter((name) => outputs[name])
    .map((name) => ({
      name,
      dims: [...outputs[name].dims],
      data: outputs[name].data,
    }));

  const detections = decodeDetections(tensors, settings.labels, imageWidth, imageHeight, {
    threshold: settings.threshold,
    background: settings.background,
  });

  return {
    detections,
    imageWidth,
    imageHeight,
    inputWidth: width,
    inputHeight: height,
    ms,
    modelName: detector.meta.name,
  };
}

export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Pilih file gambar (JPG, PNG, atau WebP).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gambar tidak dapat dibaca.'));
    };
    image.src = url;
  });
}
