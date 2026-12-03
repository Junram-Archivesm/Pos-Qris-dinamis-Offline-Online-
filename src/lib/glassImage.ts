/**
 * Menyiapkan gambar latar kaca yang diunggah kasir.
 *
 * Gambar asli bisa belasan MB; pengaturan disimpan di localStorage, jadi foto
 * diperkecil dulu (maksimal 1800 px sisi terpanjang) lalu diekspor sebagai
 * data URL WebP/JPEG. Tidak ada unggahan ke server: seluruh proses di perangkat.
 */

const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 1800;
const QUALITY = 0.82;

export type GlassImageResult = {
  dataUrl: string;
  width: number;
  height: number;
};

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Beberapa browser menolak format tertentu; coba lewat <img>.
    }
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gambar tidak dapat dibaca. Coba file JPG, PNG, atau WebP.'));
    };
    image.src = url;
  });
}

export async function prepareGlassImage(file: File): Promise<GlassImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Ukuran gambar maksimal 8 MB. Kompres dulu sebelum diunggah.');
  }

  const source = await loadBitmap(file);
  const sourceWidth = source.width;
  const sourceHeight = source.height;
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) {
    throw new Error('Gambar tidak memiliki ukuran yang valid.');
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia untuk mengolah gambar.');
  ctx.drawImage(source, 0, 0, width, height);
  if ('close' in source && typeof source.close === 'function') source.close();

  let dataUrl = canvas.toDataURL('image/webp', QUALITY);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', QUALITY);
  }
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('Gambar gagal diolah menjadi latar.');
  }

  return { dataUrl, width, height };
}
