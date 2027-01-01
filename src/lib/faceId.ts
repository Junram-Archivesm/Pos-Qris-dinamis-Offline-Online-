/**
 * Face ID lokal: pendaftaran & verifikasi wajah di perangkat ini.
 *
 * - Template wajah disimpan lokal (localStorage), tidak dikirim ke server.
 * - Liveness (gesture recognition) memakai HTML5 Canvas: mendeteksi gerak
 *   mata (kedip) dan gerak bibir sebelum wajah dicocokkan.
 * - Kamera hanya dipakai saat mendaftar / verifikasi, lalu langsung dimatikan.
 */

export type FaceIdState = {
  registered: boolean;
  username: string;
  descriptor: number[];
  updatedAt: number;
};

const FACE_ID_KEY = 'kasir.auth.faceid.v1';

/** Ukuran grid descriptor wajah (16×16 = 256 angka). */
export const FACE_DESCRIPTOR_GRID = 16;

/** Batas kemiripan cosinus agar wajah dianggap sama. */
export const FACE_MATCH_THRESHOLD = 0.8;

/** Perubahan rata-rata kecerahan area mata/bibir agar dianggap bergerak (0–255). */
export const EYE_MOTION_THRESHOLD = 6;
export const LIP_MOTION_THRESHOLD = 7;

export function readFaceId(): FaceIdState | null {
  try {
    const raw = localStorage.getItem(FACE_ID_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FaceIdState>;
    if (!Array.isArray(parsed.descriptor) || parsed.descriptor.length === 0) return null;
    return {
      registered: Boolean(parsed.registered),
      username: String(parsed.username ?? ''),
      descriptor: parsed.descriptor.map((value) => Number(value) || 0),
      updatedAt: Number(parsed.updatedAt) || 0,
    };
  } catch {
    return null;
  }
}

export function saveFaceId(next: FaceIdState): void {
  try {
    localStorage.setItem(FACE_ID_KEY, JSON.stringify(next));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function clearFaceId(): void {
  try {
    localStorage.removeItem(FACE_ID_KEY);
  } catch {
    /* ignore */
  }
}

export function faceIdForUser(username: string): FaceIdState | null {
  const saved = readFaceId();
  if (!saved?.registered) return null;
  if (saved.username.toLowerCase() !== username.toLowerCase()) return null;
  return saved;
}

export function faceIdSupport(): { ok: boolean; reason: string } {
  if (typeof window === 'undefined') return { ok: false, reason: 'Face ID tidak tersedia di server.' };
  if (!window.isSecureContext) {
    return { ok: false, reason: 'Face ID butuh HTTPS atau localhost agar kamera bisa dibuka.' };
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, reason: 'Browser ini belum mendukung kamera untuk Face ID.' };
  }
  return { ok: true, reason: 'Kamera siap untuk Face ID.' };
}

export type FaceRegion = {
  /** Kotak wajah di dalam bingkai video (piksel video). */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

/** Area wajah di tengah bingkai kamera (mengikuti oval panduan di layar). */
export function faceRegionOf(video: HTMLVideoElement): FaceRegion {
  const vw = video.videoWidth || 1;
  const vh = video.videoHeight || 1;
  const side = Math.min(vw, vh) * 0.62;
  return {
    sx: Math.max(0, (vw - side) / 2),
    sy: Math.max(0, (vh - side) / 2 - side * 0.04),
    sw: Math.max(1, Math.min(side, vw)),
    sh: Math.max(1, Math.min(side, vh)),
  };
}

function normalizeVector(values: number[]): number[] {
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const centered = values.map((value) => value - mean);
  const norm = Math.sqrt(centered.reduce((sum, value) => sum + value * value, 0));
  if (norm < 0.0001) return centered.map(() => 0);
  return centered.map((value) => value / norm);
}

/** Ambil descriptor wajah dari bingkai video (grid kecerahan 16×16 ternormalisasi). */
export function extractFaceDescriptor(video: HTMLVideoElement): number[] | null {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const region = faceRegionOf(video);
  const canvas = document.createElement('canvas');
  const grid = FACE_DESCRIPTOR_GRID;
  canvas.width = grid;
  canvas.height = grid;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, region.sx, region.sy, region.sw, region.sh, 0, 0, grid, grid);
  const pixels = ctx.getImageData(0, 0, grid, grid).data;
  const gray: number[] = [];
  for (let index = 0; index < grid * grid; index += 1) {
    const offset = index * 4;
    gray.push(
      (pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114) / 255,
    );
  }
  return normalizeVector(gray);
}

/** Kemiripan cosinus dua descriptor (0–1, makin dekat 1 makin mirip). */
export function faceSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    na += a[index] * a[index];
    nb += b[index] * b[index];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom < 0.0001) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

/**
 * Hitung rata-rata perubahan piksel di area mata dan bibir antara dua bingkai
 * ROI wajah (grid 96×96). Dipakai sebagai gesture recognition: kedip mata dan
 * gerak bibir.
 */
const LIVENESS_SIZE = 96;
const EYE_BAND = { y0: 0.24, y1: 0.42, x0: 0.14, x1: 0.86 };
const LIP_BAND = { y0: 0.58, y1: 0.82, x0: 0.24, x1: 0.76 };

export type LivenessDeltas = { eye: number; lip: number };

export function createLivenessDetector(): {
  sample: (video: HTMLVideoElement) => LivenessDeltas;
  reset: () => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = LIVENESS_SIZE;
  canvas.height = LIVENESS_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let previous: Float32Array | null = null;

  return {
    reset() {
      previous = null;
    },
    sample(video: HTMLVideoElement): LivenessDeltas {
      if (!ctx || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        return { eye: 0, lip: 0 };
      }
      const region = faceRegionOf(video);
      ctx.drawImage(video, region.sx, region.sy, region.sw, region.sh, 0, 0, LIVENESS_SIZE, LIVENESS_SIZE);
      const pixels = ctx.getImageData(0, 0, LIVENESS_SIZE, LIVENESS_SIZE).data;
      const gray = new Float32Array(LIVENESS_SIZE * LIVENESS_SIZE);
      for (let index = 0; index < gray.length; index += 1) {
        const offset = index * 4;
        gray[index] = pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114;
      }
      if (!previous) {
        previous = gray;
        return { eye: 0, lip: 0 };
      }
      let eyeSum = 0;
      let eyeCount = 0;
      let lipSum = 0;
      let lipCount = 0;
      for (let y = 0; y < LIVENESS_SIZE; y += 1) {
        const ny = y / LIVENESS_SIZE;
        for (let x = 0; x < LIVENESS_SIZE; x += 1) {
          const nx = x / LIVENESS_SIZE;
          const diff = Math.abs(gray[y * LIVENESS_SIZE + x] - previous[y * LIVENESS_SIZE + x]);
          if (ny >= EYE_BAND.y0 && ny <= EYE_BAND.y1 && nx >= EYE_BAND.x0 && nx <= EYE_BAND.x1) {
            eyeSum += diff;
            eyeCount += 1;
          }
          if (ny >= LIP_BAND.y0 && ny <= LIP_BAND.y1 && nx >= LIP_BAND.x0 && nx <= LIP_BAND.x1) {
            lipSum += diff;
            lipCount += 1;
          }
        }
      }
      previous = gray;
      return {
        eye: eyeCount ? eyeSum / eyeCount : 0,
        lip: lipCount ? lipSum / lipCount : 0,
      };
    },
  };
}
