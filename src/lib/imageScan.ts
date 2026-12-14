import jsQR from 'jsqr';

type DetectedBarcode = { rawValue: string; format?: string };
type BarcodeDetectorLike = { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> };
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

const FORMATS = ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'itf', 'codabar'];
const MAX_DETECT_DIMENSION = 1600;

const FORMAT_LABEL: Record<string, string> = {
  qr_code: 'QR',
  ean_13: 'EAN-13',
  ean_8: 'EAN-8',
  code_128: 'Code 128',
  code_39: 'Code 39',
  upc_a: 'UPC-A',
  upc_e: 'UPC-E',
  itf: 'ITF',
  codabar: 'Codabar',
};

export type BarcodeDetection = { code: string; format: string };

export function barcodeFormatLabel(format?: string): string {
  if (!format) return 'barcode';
  return FORMAT_LABEL[format] ?? format.replace(/_/g, ' ').toUpperCase();
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('File gambar tidak valid.'));
    image.src = src;
  });
}

/**
 * Membaca nomor barcode/QR dari sebuah foto produk.
 * Memakai BarcodeDetector bawaan browser bila ada (EAN, Code 128, UPC, QR, …),
 * lalu jatuh ke jsQR untuk QR code bila detektor tidak tersedia.
 */
export async function detectBarcodeFromImage(file: File): Promise<BarcodeDetection | null> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WEBP) untuk memindai barcode.');
  }

  const dataUrl = await readAsDataUrl(file);
  const image = await loadImage(dataUrl);
  const scale = Math.min(1, MAX_DETECT_DIMENSION / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas tidak tersedia untuk memindai gambar.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (Detector) {
    try {
      const detector = new Detector({ formats: FORMATS });
      const results = await detector.detect(canvas);
      const hit = results.find((item) => item.rawValue?.trim());
      if (hit) {
        return { code: hit.rawValue.trim(), format: hit.format ?? 'barcode' };
      }
    } catch {
      /* format tidak didukung di perangkat ini — lanjut ke jsQR */
    }
  }

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const qr = jsQR(imageData.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
  if (qr?.data?.trim()) {
    return { code: qr.data.trim(), format: 'qr_code' };
  }

  const zxing = await decodeWithZxing(imageData);
  if (zxing) return zxing;

  // Barcode di kemasan melengkung: baris atas dan bawah bergeser, jadi
  // setiap pita horizontal dicoba sendiri.
  const bandHeight = Math.round(canvas.height * 0.45);
  for (const top of [0, Math.round(canvas.height * 0.55)]) {
    const band = document.createElement('canvas');
    band.width = canvas.width;
    band.height = Math.max(1, bandHeight);
    const bandCtx = band.getContext('2d', { willReadFrequently: true });
    if (!bandCtx) continue;
    bandCtx.drawImage(canvas, 0, top, band.width, band.height, 0, 0, band.width, band.height);
    const bandHit = await decodeWithZxing(bandCtx.getImageData(0, 0, band.width, band.height));
    if (bandHit) return bandHit;
  }

  // Barcode kecil atau melengkung (mis. kemasan botol) sering baru terbaca
  // setelah gambar diperbesar.
  if (scale < 0.75) {
    const bigger = document.createElement('canvas');
    const zoom = Math.min(2, 1600 / Math.max(image.width, image.height));
    bigger.width = Math.round(image.width * zoom);
    bigger.height = Math.round(image.height * zoom);
    const bigCtx = bigger.getContext('2d', { willReadFrequently: true });
    if (bigCtx) {
      bigCtx.imageSmoothingQuality = 'high';
      bigCtx.drawImage(image, 0, 0, bigger.width, bigger.height);
      const bigData = bigCtx.getImageData(0, 0, bigger.width, bigger.height);
      const zoomed = await decodeWithZxing(bigData);
      if (zoomed) return zoomed;
    }
  }

  return null;
}

/** Cadangan saat BarcodeDetector tidak ada: ZXing memecahkan EAN, UPC, Code 128, QR, dll. */
async function decodeWithZxing(imageData: ImageData): Promise<BarcodeDetection | null> {
  try {
    const {
      MultiFormatReader,
      BarcodeFormat,
      DecodeHintType,
      RGBLuminanceSource,
      BinaryBitmap,
      HybridBinarizer,
    } = await import('@zxing/library');

    const { data, width, height } = imageData;
    const gray = new Uint8ClampedArray(width * height);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      gray[p] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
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

    const reader = new MultiFormatReader();
    reader.setHints(hints);
    const source = new RGBLuminanceSource(gray, width, height);
    const formats: Record<number, string> = {
      [BarcodeFormat.EAN_13]: 'ean_13',
      [BarcodeFormat.EAN_8]: 'ean_8',
      [BarcodeFormat.UPC_A]: 'upc_a',
      [BarcodeFormat.UPC_E]: 'upc_e',
      [BarcodeFormat.CODE_128]: 'code_128',
      [BarcodeFormat.CODE_39]: 'code_39',
      [BarcodeFormat.ITF]: 'itf',
      [BarcodeFormat.CODABAR]: 'codabar',
      [BarcodeFormat.QR_CODE]: 'qr_code',
    };

    for (const candidate of [source, source.invert()]) {
      try {
        const bitmap = new BinaryBitmap(new HybridBinarizer(candidate));
        const result = reader.decode(bitmap);
        const text = result.getText().trim();
        if (text) {
          return { code: text, format: formats[result.getBarcodeFormat()] ?? 'barcode' };
        }
      } catch {
        /* coba sumber berikutnya */
      }
    }
    reader.reset();
  } catch {
    /* ZXing gagal dimuat atau gambar tidak terbaca */
  }
  return null;
}
