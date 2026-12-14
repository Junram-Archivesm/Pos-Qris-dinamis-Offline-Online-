/**
 * Membaca barcode/QR dari satu bingkai kamera.
 *
 * `BarcodeDetector` bawaan browser cepat, tetapi sering gagal pada barcode
 * yang melengkung (mis. kemasan botol), kecil, atau miring. Karena itu setiap
 * bingkai juga dicoba dengan ZXing (TRY_HARDER) pada bingkai penuh dan pada
 * potongan tengah yang diperbesar.
 */

type DetectedBarcode = { rawValue: string; format?: string };
type BarcodeDetectorLike = { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> };
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export const BARCODE_FORMATS = [
  'qr_code',
  'ean_13',
  'ean_8',
  'code_128',
  'code_39',
  'upc_a',
  'upc_e',
  'itf',
  'codabar',
];

const FORMAT_NAME: Record<number, string> = {};

export type FrameHit = { code: string; format: string };

function nativeDetector(): BarcodeDetectorLike | null {
  const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!Detector) return null;
  try {
    return new Detector({ formats: BARCODE_FORMATS });
  } catch {
    return null;
  }
}

let cachedNative: BarcodeDetectorLike | null | undefined;

function getNativeDetector(): BarcodeDetectorLike | null {
  if (cachedNative === undefined) cachedNative = nativeDetector();
  return cachedNative;
}

let zxingPromise: Promise<typeof import('@zxing/library')> | null = null;
function loadZxing() {
  zxingPromise ??= import('@zxing/library');
  return zxingPromise;
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return ctx ? { canvas, ctx } : null;
}

/** Gambar bingkai kamera ke kanvas, diperkecil bila terlalu besar. */
function frameCanvas(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
) {
  const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
  const surface = makeCanvas(sourceWidth * scale, sourceHeight * scale);
  if (!surface) return null;
  surface.ctx.imageSmoothingQuality = 'high';
  surface.ctx.drawImage(source, 0, 0, surface.canvas.width, surface.canvas.height);
  return surface;
}

/** Potongan horizontal bingkai; barcode melengkung terbaca per pita. */
function bandCanvas(canvas: HTMLCanvasElement, top: number, bandHeight: number) {
  const height = Math.max(1, Math.round(bandHeight));
  const surface = makeCanvas(canvas.width, height);
  if (!surface) return null;
  surface.ctx.imageSmoothingQuality = 'high';
  surface.ctx.drawImage(canvas, 0, Math.round(top), canvas.width, height, 0, 0, canvas.width, height);
  return surface;
}

/** Potongan tengah bingkai, diperbesar agar barcode kecil ikut terbaca. */
function centerCropCanvas(canvas: HTMLCanvasElement, zoom: number) {
  const cropWidth = Math.round(canvas.width / zoom);
  const cropHeight = Math.round(canvas.height / zoom);
  const surface = makeCanvas(canvas.width, canvas.height);
  if (!surface) return null;
  const dx = (canvas.width - cropWidth) / 2;
  const dy = (canvas.height - cropHeight) / 2;
  surface.ctx.imageSmoothingQuality = 'high';
  surface.ctx.drawImage(canvas, dx, dy, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
  return surface;
}

async function decodeCanvas(canvas: HTMLCanvasElement): Promise<FrameHit | null> {
  const {
    MultiFormatReader,
    BarcodeFormat,
    DecodeHintType,
    RGBLuminanceSource,
    BinaryBitmap,
    HybridBinarizer,
    GlobalHistogramBinarizer,
  } = await loadZxing();

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (!width || !height) return null;

  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    gray[p] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
  }

  if (!Object.keys(FORMAT_NAME).length) {
    FORMAT_NAME[BarcodeFormat.EAN_13] = 'ean_13';
    FORMAT_NAME[BarcodeFormat.EAN_8] = 'ean_8';
    FORMAT_NAME[BarcodeFormat.UPC_A] = 'upc_a';
    FORMAT_NAME[BarcodeFormat.UPC_E] = 'upc_e';
    FORMAT_NAME[BarcodeFormat.CODE_128] = 'code_128';
    FORMAT_NAME[BarcodeFormat.CODE_39] = 'code_39';
    FORMAT_NAME[BarcodeFormat.ITF] = 'itf';
    FORMAT_NAME[BarcodeFormat.CODABAR] = 'codabar';
    FORMAT_NAME[BarcodeFormat.QR_CODE] = 'qr_code';
  }

  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
    BarcodeFormat.CODABAR,
    BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.ASSUME_GS1, false);

  const reader = new MultiFormatReader();
  reader.setHints(hints);
  try {
    const source = new RGBLuminanceSource(gray, width, height);
    for (const bitmapSource of [source, source.invert()]) {
      for (const Binarizer of [HybridBinarizer, GlobalHistogramBinarizer]) {
        try {
          const bitmap = new BinaryBitmap(new Binarizer(bitmapSource));
          const result = reader.decode(bitmap);
          const text = result.getText().trim();
          if (text) {
            return { code: text, format: FORMAT_NAME[result.getBarcodeFormat()] ?? 'barcode' };
          }
        } catch {
          /* coba binarizer / sumber berikutnya */
        }
      }
    }
  } finally {
    reader.reset();
  }
  return null;
}

/** Baca barcode dari bingkai kamera. Mengembalikan null bila tidak ada yang terbaca. */
export async function detectBarcodeInFrame(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): Promise<FrameHit | null> {
  if (!sourceWidth || !sourceHeight) return null;

  const full = frameCanvas(source, sourceWidth, sourceHeight, 900);
  if (!full) return null;

  const detector = getNativeDetector();
  if (detector) {
    try {
      const results = await detector.detect(full.canvas);
      const hit = results.find((item) => item.rawValue?.trim());
      if (hit) return { code: hit.rawValue.trim(), format: hit.format ?? 'barcode' };
    } catch {
      /* detektor gagal pada bingkai ini — lanjut ke ZXing */
    }
  }

  try {
    const fullHit = await decodeCanvas(full.canvas);
    if (fullHit) return fullHit;

    // Barcode di kemasan melengkung: baris atas dan bawah bergeser, jadi
    // pita atas dan pita bawah dicoba satu per satu.
    const bandHeight = full.canvas.height * 0.45;
    for (const top of [0, full.canvas.height * 0.55]) {
      const band = bandCanvas(full.canvas, top, bandHeight);
      if (!band) continue;
      const bandHit = await decodeCanvas(band.canvas);
      if (bandHit) return bandHit;
    }

    // Barcode kecil sering baru terbaca saat diperbesar.
    const zoomed = centerCropCanvas(full.canvas, 1.8);
    if (zoomed) {
      const zoomHit = await decodeCanvas(zoomed.canvas);
      if (zoomHit) return zoomHit;
    }
  } catch {
    /* ZXing tidak tersedia atau bingkai tidak terbaca */
  }

  return null;
}
