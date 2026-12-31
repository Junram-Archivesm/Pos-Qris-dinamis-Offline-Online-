/**
 * Gesture recognition berbasis titik tangan (MediaPipe Hand Landmarker).
 *
 * Pustaka Tasks Vision dan mesin WASM (~14 MB) dimuat malas dari jsDelivr,
 * sedangkan model tangan (~7,8 MB) diunduh sekali lalu disimpan di Cache
 * Storage agar pemakaian berikutnya tidak perlu mengunduh ulang. Semua proses
 * berjalan di perangkat; gambar kamera tidak dikirim ke server.
 *
 * Setiap tangan menghasilkan 21 titik sendi (normalisasi 0–1 terhadap bingkai
 * kamera). Dari titik-titik itu kita mengenali gestur sederhana: telunjuk
 * (menunjuk), cubit (pinch), telapak terbuka, dan kepalan.
 */

export type HandPoint = { x: number; y: number; z: number };

export type GestureKind = 'point' | 'pinch' | 'open' | 'fist' | 'other';

export type TrackedHand = {
  /** Label gestur mentah: telunjuk, cubit, telapak terbuka, kepalan. */
  kind: GestureKind;
  /** Nama gestur untuk ditampilkan. */
  name: string;
  /** "Kiri" / "Kanan" menurut model. */
  side: string;
  score: number;
  /** 21 titik sendi, koordinat ternormalisasi terhadap bingkai kamera. */
  landmarks: HandPoint[];
  /** Titik fokus gestur: ujung telunjuk saat menunjuk, atau titik tengah cubitan. */
  tip: { x: number; y: number } | null;
};

export type GestureFrame = {
  hands: TrackedHand[];
  ms: number;
};

type MpPoint = { x: number; y: number; z?: number };
type MpCategory = { categoryName?: string; score?: number };
type MpResult = {
  landmarks?: MpPoint[][];
  handedness?: MpCategory[][];
  handednesses?: MpCategory[][];
};
type MpLandmarker = {
  detectForVideo: (video: HTMLVideoElement, timestamp: number) => MpResult;
  close?: () => void;
};

const MP_VERSION = '1.5.0';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL_CACHE = 'kasir-pro-gesture-model';

/** Hubungan antar sendi untuk menggambar kerangka tangan. */
export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const GESTURE_NAME: Record<GestureKind, string> = {
  point: 'Telunjuk',
  pinch: 'Cubit',
  open: 'Telapak terbuka',
  fist: 'Kepalan',
  other: 'Tangan terdeteksi',
};

export const GESTURE_HINT =
  'Produk dikenali lewat titik-titik warnanya (tanpa model Deteksi Objek). Arahkan telunjuk ke kisi titik produk, lalu cubit (jempol + telunjuk) untuk memilihnya.';

let landmarkerPromise: Promise<MpLandmarker> | null = null;

async function loadModelBytes(): Promise<Uint8Array> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE);
      const hit = await cache.match(MODEL_URL);
      if (hit) return new Uint8Array(await hit.arrayBuffer());
    } catch {
      // Cache Storage bisa diblokir (mode privat); lanjut unduh langsung.
    }
  }
  let response: Response;
  try {
    response = await fetch(MODEL_URL);
  } catch {
    throw new Error('Model gesture tidak dapat diunduh. Sambungkan internet sekali untuk menyimpan modelnya.');
  }
  if (!response.ok) throw new Error(`Model gesture gagal diunduh (kode ${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE);
      await cache.put(MODEL_URL, new Response(bytes.slice().buffer, { headers: { 'content-type': 'application/octet-stream' } }));
    } catch {
      // Tanpa cache pun gesture tetap jalan selama internet tersedia.
    }
  }
  return bytes;
}

async function createLandmarker(): Promise<MpLandmarker> {
  let mod: {
    FilesetResolver: { forVisionTasks: (path: string) => Promise<unknown> };
    HandLandmarker: {
      createFromOptions: (
        fileset: unknown,
        options: Record<string, unknown>,
      ) => Promise<MpLandmarker>;
    };
  };
  try {
    mod = (await import(/* @vite-ignore */ `${MP_BASE}/vision_bundle.mjs`)) as typeof mod;
  } catch {
    throw new Error('Pustaka gesture gagal dimuat. Periksa koneksi internet lalu coba lagi.');
  }
  const fileset = await mod.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
  const modelAssetBuffer = await loadModelBytes();
  const baseOptions = { modelAssetBuffer, delegate: 'CPU' };
  try {
    return await mod.HandLandmarker.createFromOptions(fileset, {
      baseOptions,
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  } catch (error) {
    throw new Error(`Gesture gagal dimulai: ${(error as Error).message}`);
  }
}

function getLandmarker(): Promise<MpLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker().catch((error) => {
      landmarkerPromise = null;
      throw error;
    });
  }
  return landmarkerPromise;
}

/** Muat pustaka + model gesture lebih awal saat tombol Gesture ditekan. */
export async function warmUpGesture(): Promise<void> {
  await getLandmarker();
}

function dist(a: MpPoint, b: MpPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function classify(points: MpPoint[]): {
  kind: GestureKind;
  tip: { x: number; y: number } | null;
} {
  const wrist = points[0];
  const palm = Math.max(0.001, dist(wrist, points[9]));
  const extended = (tip: number, pip: number) => dist(points[tip], wrist) > dist(points[pip], wrist) * 1.12;
  const index = extended(8, 6);
  const middle = extended(12, 10);
  const ring = extended(16, 14);
  const pinky = extended(20, 18);
  const thumbOut = dist(points[4], points[17]) > dist(points[2], points[17]) * 1.15;
  const pinchGap = dist(points[4], points[8]);

  // Cubit: ujung jempol dan telunjuk berdekatan, tetapi ujung telunjuk masih
  // menjauh dari pangkalnya. Syarat kedua mencegah kepalan tangan terbaca cubit.
  // Tiga jari lain boleh terbuka (gaya "OK") karena itu juga gestur cubit.
  const indexReach = dist(points[8], points[5]);
  if (pinchGap < palm * 0.45 && indexReach > palm * 0.42) {
    return { kind: 'pinch', tip: { x: (points[4].x + points[8].x) / 2, y: (points[4].y + points[8].y) / 2 } };
  }
  if (index && !middle && !ring && !pinky) {
    return { kind: 'point', tip: { x: points[8].x, y: points[8].y } };
  }
  if ((index && middle && ring) || (index && middle && ring && pinky)) {
    return { kind: 'open', tip: { x: points[9].x, y: points[9].y } };
  }
  if (!index && !middle && !ring && !pinky && !thumbOut) {
    return { kind: 'fist', tip: { x: points[9].x, y: points[9].y } };
  }
  return { kind: 'other', tip: { x: points[9].x, y: points[9].y } };
}

/** Kenali tangan pada satu bingkai kamera. */
export async function recognizeHands(video: HTMLVideoElement, timestamp: number): Promise<GestureFrame> {
  const started = performance.now();
  const landmarker = await getLandmarker();
  const result = landmarker.detectForVideo(video, timestamp);
  const list = result.landmarks ?? [];
  const handed = result.handedness ?? result.handednesses ?? [];
  const hands: TrackedHand[] = list.map((raw, index) => {
    const landmarks: HandPoint[] = raw.map((point) => ({
      x: point.x,
      y: point.y,
      z: point.z ?? 0,
    }));
    const { kind, tip } = classify(landmarks);
    const category = handed[index]?.[0];
    const side = category?.categoryName === 'Left' ? 'Kiri' : category?.categoryName === 'Right' ? 'Kanan' : '';
    return {
      kind,
      name: GESTURE_NAME[kind],
      side,
      score: category?.score ?? 0,
      landmarks,
      tip,
    };
  });
  return { hands, ms: performance.now() - started };
}
