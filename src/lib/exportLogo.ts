/**
 * Menyiapkan logo toko untuk ekspor dashboard: versi kecil untuk kepala dokumen
 * dan versi besar yang dipudarkan sebagai watermark.
 *
 * Semua pengolahan di perangkat lewat canvas — tidak ada unggahan. PDF memakai
 * piksel RGB mentah (latar putih), sedangkan spreadsheet memakai PNG transparan
 * agar logo menyatu dengan sel di belakangnya.
 */

const LOGO_MAX = 240;
const WATERMARK_MAX = 720;
const WATERMARK_ALPHA = 0.1;

export type ExportLogo = {
  /** PNG transparan logo (maks 240 px). */
  png: Uint8Array;
  width: number;
  height: number;
  /** RGB mentah logo di atas latar putih, ASCII-hex untuk PDF. */
  rgbHex: string;
  /** PNG transparan logo yang sudah dipudarkan (maks 720 px). */
  watermarkPng: Uint8Array;
  watermarkWidth: number;
  watermarkHeight: number;
  /** RGB mentah watermark yang dipudarkan ke putih, ASCII-hex untuk PDF. */
  watermarkHex: string;
};

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Logo gagal dimuat untuk ekspor.'));
    image.src = dataUrl;
  });
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function scaledSize(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function draw(
  image: HTMLImageElement,
  width: number,
  height: number,
  options: { alpha?: number; whiteMatte?: boolean },
): HTMLCanvasElement {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia untuk menyiapkan logo.');
  if (options.whiteMatte) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalAlpha = options.alpha ?? 1;
  ctx.drawImage(image, 0, 0, width, height);
  return canvas;
}

function rgbHex(canvas: HTMLCanvasElement): string {
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const parts: string[] = [];
  for (let index = 0; index < data.length; index += 4) {
    parts.push(
      data[index].toString(16).padStart(2, '0'),
      data[index + 1].toString(16).padStart(2, '0'),
      data[index + 2].toString(16).padStart(2, '0'),
    );
  }
  return parts.join('').toUpperCase();
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('PNG tidak dapat dibuat di browser ini.'));
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('PNG logo gagal dibuat.'));
        return;
      }
      void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    }, 'image/png');
  });
}

/** Siapkan logo + watermark; mengembalikan null bila belum ada logo toko. */
export async function prepareExportLogo(dataUrl: string | undefined | null): Promise<ExportLogo | null> {
  if (typeof document === 'undefined' || !dataUrl) return null;
  try {
    const image = await loadImage(dataUrl);
    if (!(image.width > 0) || !(image.height > 0)) return null;
    // Foto besar tidak perlu: logo cukup 240 px untuk kepala dokumen.
    const logo = scaledSize(image.width, image.height, LOGO_MAX);
    const watermark = scaledSize(image.width, image.height, WATERMARK_MAX);

    const logoCanvas = draw(image, logo.width, logo.height, { whiteMatte: false });
    const logoRgb = draw(image, logo.width, logo.height, { whiteMatte: true });
    const watermarkCanvas = draw(image, watermark.width, watermark.height, {
      alpha: WATERMARK_ALPHA,
      whiteMatte: false,
    });
    const watermarkRgb = draw(image, watermark.width, watermark.height, {
      alpha: WATERMARK_ALPHA,
      whiteMatte: true,
    });

    const [png, watermarkPng] = await Promise.all([
      canvasToPng(logoCanvas),
      canvasToPng(watermarkCanvas),
    ]);

    return {
      png,
      width: logo.width,
      height: logo.height,
      rgbHex: rgbHex(logoRgb),
      watermarkPng,
      watermarkWidth: watermark.width,
      watermarkHeight: watermark.height,
      watermarkHex: rgbHex(watermarkRgb),
    };
  } catch {
    // Ekspor tetap berjalan tanpa logo bila berkasnya rusak.
    return null;
  }
}
