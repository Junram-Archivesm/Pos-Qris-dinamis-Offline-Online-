/**
 * Mengubah satu frame maskot `image_to_motion.png` (potongan dari
 * `karakter_motion.jpg`) menjadi ikon PNG (data URL) supaya notifikasi push
 * browser memakai potongan gambar yang sama dengan toast.
 * Kotak frame diambil dari `spriteFrames` agar tidak terpotong.
 */
import { SHEET_URL, frameById } from './spriteFrames';

const cache = new Map<string, Promise<string>>();

let sheet: Promise<HTMLImageElement | null> | null = null;

function loadSheet(): Promise<HTMLImageElement | null> {
  if (sheet) return sheet;
  sheet = new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(null);
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = SHEET_URL;
  });
  return sheet;
}

/** Ikon persegi (latar gelap) berisi satu frame maskot, id 1–26. */
export function mascotIconUrl(frameId = 10, size = 128): Promise<string> {
  const key = `${frameId}:${size}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const pending = loadSheet().then((image) => {
    if (!image) return '';
    const frame = frameById(frameId);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) return '';
    context.fillStyle = '#202127';
    context.fillRect(0, 0, size, size);
    const scale = Math.min(size / frame.w, size / frame.h);
    const width = frame.w * scale;
    const height = frame.h * scale;
    context.drawImage(
      image,
      frame.x,
      frame.y,
      frame.w,
      frame.h,
      (size - width) / 2,
      (size - height) / 2,
      width,
      height,
    );
    try {
      return canvas.toDataURL('image/png');
    } catch {
      return '';
    }
  });

  cache.set(key, pending);
  return pending;
}
