/**
 * Model Teachable Machine (TensorFlow.js) untuk Scan Stok & Scan Kasir.
 *
 * ============ KONFIGURASI MODEL (GANTI DI SINI) ============
 * 1. Buka https://teachablemachine.withgoogle.com → Image Project → Export Model
 *    → pilih TensorFlow.js → Download. Anda akan mendapat folder berisi:
 *      model.json, metadata.json, weights.bin (bisa lebih dari satu).
 * 2. Salin SEMUA file itu ke folder lokal proyek: public/models/teachable/
 *      public/models/teachable/model.json
 *      public/models/teachable/metadata.json
 *      public/models/teachable/weights.bin
 * 3. Atau ganti dua alamat di bawah dengan URL penuh model Anda, misalnya:
 *      export const TEACHABLE_MODEL_URL =
 *        'https://teachablemachine.withgoogle.com/models/XXXXXXXX/model.json';
 *      export const TEACHABLE_METADATA_URL =
 *        'https://teachablemachine.withgoogle.com/models/XXXXXXXX/metadata.json';
 * ============================================================
 */
export const TEACHABLE_MODEL_URL = '/models/teachable/model.json';
export const TEACHABLE_METADATA_URL = '/models/teachable/metadata.json';

/** Keyakinan minimum agar produk otomatis masuk keranjang / stok (80%). */
export const AUTO_ADD_CONFIDENCE = 0.8;

/** Jeda setelah prediksi berhasil sebelum sensor memantau produk berikutnya. */
export const COOLDOWN_MS = 2500;

/** Sensor gerakan memeriksa piksel kotak fokus setiap 200 ms. */
export const MOTION_INTERVAL_MS = 200;

/** Objek harus diam selama 0,6 detik sebelum AI dipanggil sekali. */
export const STILL_WAIT_MS = 600;

export type DetectionBox = { x: number; y: number; w: number; h: number };

export type Detection = {
  /** Nama kelas dari metadata model, atau nama produk untuk pencocokan foto. */
  label: string;
  classIndex: number;
  score: number;
  box: DetectionBox;
  /** Terisi bila deteksi berasal dari pencocokan foto produk (point-grid). */
  productId?: string;
};

export type TeachablePrediction = {
  predictions: Detection[];
  ms: number;
  imageWidth: number;
  imageHeight: number;
};

export type TeachableModelInfo = {
  labels: string[];
  imageWidth: number;
  imageHeight: number;
  modelUrl: string;
  metadataUrl: string;
};

type TfModule = typeof import('@tensorflow/tfjs');

type Metadata = {
  labels?: unknown;
  imageSize?: unknown;
};

type LoadedModel = {
  tf: TfModule;
  model: import('@tensorflow/tfjs').LayersModel;
  info: TeachableModelInfo;
};

let cachedModel: LoadedModel | null = null;
let loadingModel: Promise<LoadedModel> | null = null;

/** Nama kelas latar yang tidak dianggap produk. */
export function isBackgroundLabel(label: string): boolean {
  return /^(background|latar|background class|kosong|none|tidak ada|other)$/i.test(label.trim());
}

function parseMetadata(raw: Metadata): TeachableModelInfo {
  const labels = Array.isArray(raw.labels)
    ? raw.labels.map((label) => String(label ?? '').trim()).filter(Boolean)
    : [];
  if (!labels.length) {
    throw new Error(
      'metadata.json tidak berisi daftar label. Pastikan file berasal dari Teachable Machine (Image Project).',
    );
  }
  const rawSize = Array.isArray(raw.imageSize) ? raw.imageSize : [224, 224];
  const height = Math.max(16, Math.round(Number(rawSize[0]) || 224));
  const width = Math.max(16, Math.round(Number(rawSize[1]) || 224));
  return {
    labels,
    imageWidth: width,
    imageHeight: height,
    modelUrl: TEACHABLE_MODEL_URL,
    metadataUrl: TEACHABLE_METADATA_URL,
  };
}

async function loadModel(): Promise<LoadedModel> {
  const tf = await import('@tensorflow/tfjs');
  let metadataResponse: Response;
  try {
    metadataResponse = await fetch(TEACHABLE_METADATA_URL);
  } catch {
    throw new Error(
      `metadata.json gagal diunduh dari ${TEACHABLE_METADATA_URL}. Periksa path/URL di src/lib/teachableModel.ts.`,
    );
  }
  if (!metadataResponse.ok) {
    throw new Error(
      `metadata.json tidak ditemukan di ${TEACHABLE_METADATA_URL} (kode ${metadataResponse.status}). Salin file dari Teachable Machine ke public/models/teachable/ atau ubah URL di src/lib/teachableModel.ts.`,
    );
  }
  const info = parseMetadata((await metadataResponse.json()) as Metadata);

  let model: import('@tensorflow/tfjs').LayersModel;
  try {
    model = await tf.loadLayersModel(TEACHABLE_MODEL_URL);
  } catch (error) {
    throw new Error(
      `Model TensorFlow.js gagal dimuat dari ${TEACHABLE_MODEL_URL}: ${(error as Error).message}. Pastikan model.json, metadata.json, dan weights.bin ada di folder yang sama.`,
    );
  }
  return { tf, model, info };
}

/** Muat model sekali saja (dimuat malas oleh layar scan / pengaturan). */
export function loadTeachableModel(): Promise<LoadedModel> {
  if (cachedModel) return Promise.resolve(cachedModel);
  if (!loadingModel) {
    loadingModel = loadModel()
      .then((loaded) => {
        cachedModel = loaded;
        return loaded;
      })
      .catch((error) => {
        loadingModel = null;
        throw error;
      });
  }
  return loadingModel;
}

/** Kosongkan model dari memori (dipakai saat menguji atau mengganti model). */
export function resetTeachableModel(): void {
  if (cachedModel) {
    try {
      cachedModel.model.dispose();
    } catch {
      /* model sudah dibuang */
    }
  }
  cachedModel = null;
  loadingModel = null;
}

export async function getTeachableModelInfo(): Promise<TeachableModelInfo> {
  const loaded = await loadTeachableModel();
  return loaded.info;
}

export type TeachableSource = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap;

function sourceSize(source: TeachableSource): { width: number; height: number } {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    return { width: source.width, height: source.height };
  }
  const sized = source as { width?: number; height?: number };
  return { width: sized.width ?? 0, height: sized.height ?? 0 };
}

/**
 * Prediksi SATU KALI JALAN (single-shot) dari satu gambar / potongan kotak scan.
 * Gambar diubah ke ukuran model, dinormalisasi ke rentang -1..1 seperti
 * Teachable Machine, lalu model dijalankan sekali dan tensor langsung dibuang.
 */
export async function predictTeachable(
  source: TeachableSource,
  options: { box?: DetectionBox } = {},
): Promise<TeachablePrediction> {
  const loaded = await loadTeachableModel();
  const { tf, model, info } = loaded;
  const { width: imageWidth, height: imageHeight } = sourceSize(source);
  if (!(imageWidth > 0) || !(imageHeight > 0)) {
    throw new Error('Gambar belum siap untuk diprediksi.');
  }

  const started = performance.now();
  const box = options.box ?? { x: 0, y: 0, w: imageWidth, h: imageHeight };
  const pixels = tf.browser.fromPixels(source).slice([
    Math.round(box.y),
    Math.round(box.x),
    Math.max(1, Math.round(box.h)),
    Math.max(1, Math.round(box.w)),
  ]);

  let probs: Float32Array;
  const resized = tf.image.resizeBilinear(pixels, [info.imageHeight, info.imageWidth], true);
  const input = resized.toFloat().div(127.5).sub(1).expandDims(0);
  try {
    const output = model.predict(input) as import('@tensorflow/tfjs').Tensor;
    try {
      probs = new Float32Array(await output.data());
    } finally {
      output.dispose();
    }
  } finally {
    input.dispose();
    resized.dispose();
    pixels.dispose();
  }

  const count = Math.min(info.labels.length, probs.length);
  const predictions: Detection[] = [];
  for (let index = 0; index < count; index += 1) {
    predictions.push({
      label: info.labels[index],
      classIndex: index,
      score: Math.max(0, Math.min(1, probs[index])),
      box,
    });
  }
  predictions.sort((a, b) => b.score - a.score);

  return {
    predictions,
    ms: performance.now() - started,
    imageWidth,
    imageHeight,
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
