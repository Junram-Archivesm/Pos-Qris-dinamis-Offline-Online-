/**
 * Tahap 1 — sensor gerakan ringan (HTML5 Canvas Frame Difference).
 *
 * Tidak ada model AI di sini. Setiap 200 ms hanya area kotak fokus yang
 * digambar kecil ke canvas biasa, lalu dibandingkan dengan gambar sebelumnya.
 * Bila perubahan piksel melewati ambang, berarti ada objek/produk baru masuk.
 */
import type { DetectionBox } from './teachableModel';

/** Area kotak fokus scan relatif terhadap bingkai video (0–1). */
export const FOCUS_BOX: DetectionBox = { x: 0.18, y: 0.18, w: 0.64, h: 0.64 };

/** Perubahan kecerahan satu piksel yang dihitung sebagai gerakan (0–255). */
const PIXEL_DELTA = 26;

/** Porsi piksel berubah minimum agar dianggap ada objek baru (4%). */
export const MOTION_THRESHOLD = 0.04;

const SAMPLE_W = 80;
const SAMPLE_H = 60;

export type MotionGate = {
  /** Kembalikan porsi piksel yang berubah (0–1) dibanding pemeriksaan sebelumnya. */
  sample: (video: HTMLVideoElement) => number;
  /** Lupakan bingkai acuan, mis. setelah prediksi atau produk diambil. */
  reset: () => void;
};

/** Ambil kotak fokus dari video sesuai koordinat relatif `FOCUS_BOX`. */
function focusRect(video: HTMLVideoElement, box: DetectionBox) {
  const vw = video.videoWidth || 1;
  const vh = video.videoHeight || 1;
  const sx = Math.max(0, Math.min(vw - 1, box.x * vw));
  const sy = Math.max(0, Math.min(vh - 1, box.y * vh));
  const sw = Math.max(1, Math.min(vw - sx, box.w * vw));
  const sh = Math.max(1, Math.min(vh - sy, box.h * vh));
  return { sx, sy, sw, sh };
}

export function createMotionGate(): MotionGate {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_W;
  canvas.height = SAMPLE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let previous: Uint8ClampedArray | null = null;

  const reset = () => {
    previous = null;
  };

  const sample = (video: HTMLVideoElement): number => {
    if (!ctx || video.readyState < 2) return 0;
    const { sx, sy, sw, sh } = focusRect(video, FOCUS_BOX);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, SAMPLE_W, SAMPLE_H);
    const frame = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
    if (!previous) {
      previous = new Uint8ClampedArray(frame);
      return 0;
    }
    let changed = 0;
    const total = SAMPLE_W * SAMPLE_H;
    for (let index = 0; index < total; index += 1) {
      const offset = index * 4;
      const currentGray =
        (frame[offset] * 0.299 + frame[offset + 1] * 0.587 + frame[offset + 2] * 0.114);
      const previousGray =
        (previous[offset] * 0.299 +
          previous[offset + 1] * 0.587 +
          previous[offset + 2] * 0.114);
      if (Math.abs(currentGray - previousGray) >= PIXEL_DELTA) changed += 1;
    }
    previous.set(frame);
    return changed / total;
  };

  return { sample, reset };
}

/**
 * Ambil satu bingkai dari kotak fokus untuk prediksi single-shot TensorFlow.js.
 * Hasilnya canvas persegi dengan sisi `size` piksel (bawaan 224).
 */
export function captureFocusFrame(
  video: HTMLVideoElement,
  box: DetectionBox = FOCUS_BOX,
  size = 224,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia untuk mengambil bingkai scan.');
  const { sx, sy, sw, sh } = focusRect(video, box);
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, size, size);
  return canvas;
}
