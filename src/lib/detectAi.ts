/**
 * Deteksi objek dengan AI (tanpa file model).
 *
 * Gambar dari kamera atau galeri diperkecil menjadi JPEG lalu dikirim ke API
 * DeepSeek (model `deepseek-flash`, satu-satunya model DeepSeek yang menerima
 * gambar). Jawaban AI berupa daftar nama produk + keyakinan + kotak perkiraan,
 * lalu dicocokkan ke produk toko seperti hasil model ONNX.
 *
 * Butuh internet dan kunci API. Tanpa kunci, aplikasi tetap memakai model ONNX
 * di perangkat atau input barcode/manual.
 */
import type { Detection } from './detect';

const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const DEEPSEEK_VISION_MODEL = 'deepseek-flash';
const MAX_FRAME = 640;

export type AiDetectResult = { detections: Detection[]; ms: number; note: string };

export function aiDetectReady(apiKey: string): boolean {
  return Boolean(apiKey.trim());
}

export function sourceSize(source: CanvasImageSource): { width: number; height: number } {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { width: source.naturalWidth, height: source.naturalHeight };
  }
  const sized = source as HTMLCanvasElement;
  return { width: sized.width, height: sized.height };
}

/** Perkecil bingkai kamera agar permintaan cepat dan murah. */
export function frameToDataUrl(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, MAX_FRAME / Math.max(1, Math.max(width, height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia untuk mengirim gambar ke AI.');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

export const SYSTEM_PROMPT = [
  'Kamu pengenal produk untuk kasir toko.',
  'Lihat gambar dan sebutkan produk yang benar-benar terlihat.',
  'Balas HANYA JSON dengan bentuk:',
  '{"objects":[{"name":"nama produk","confidence":0.85,"box":[10,20,40,50]}],"note":"catatan singkat"}',
  'name dipilih dari daftar produk yang diberikan bila cocok; bila tidak cocok, tulis nama umum.',
  'confidence berisi angka 0 sampai 1.',
  'box berisi [x, y, lebar, tinggi] dalam persen gambar (0-100) dari sudut kiri atas.',
  'Bila tidak ada produk yang terlihat, balas {"objects":[]}.',
  'Maksimal 8 objek. Jangan menebak objek yang tidak terlihat.',
].join(' ');

function parseJson(text: string): { objects?: unknown; note?: unknown } {
  const trimmed = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI tidak mengembalikan daftar objek.');
  return JSON.parse(trimmed.slice(start, end + 1)) as { objects?: unknown; note?: unknown };
}

function toNumber(value: unknown): number {
  const number = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function toBox(
  raw: unknown,
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } {
  const values = Array.isArray(raw) ? raw.slice(0, 4).map(toNumber) : [];
  if (values.length < 4) {
    // Kotak tengah sebagai perkiraan bila AI tidak memberi posisi.
    return { x: width * 0.25, y: height * 0.25, w: width * 0.5, h: height * 0.5 };
  }
  const normalized = Math.max(...values.map((value) => Math.abs(value))) <= 1.5;
  const scaleX = normalized ? width : width / 100;
  const scaleY = normalized ? height : height / 100;
  const x = Math.max(0, Math.min(width, values[0] * scaleX));
  const y = Math.max(0, Math.min(height, values[1] * scaleY));
  const w = Math.max(0, Math.min(width - x, values[2] * scaleX));
  const h = Math.max(0, Math.min(height - y, values[3] * scaleY));
  if (w < 2 || h < 2) return { x: width * 0.25, y: height * 0.25, w: width * 0.5, h: height * 0.5 };
  return { x, y, w, h };
}

/** Kirim satu bingkai ke AI DeepSeek dan ubah jawabannya menjadi daftar objek. */
export async function detectObjectsWithAi(
  source: CanvasImageSource,
  options: { apiKey: string; products: string[]; labels?: string[]; threshold?: number },
): Promise<AiDetectResult> {
  const key = options.apiKey.trim();
  if (!key) throw new Error('Isi kunci API DeepSeek di Pengaturan → Deteksi Objek untuk memakai deteksi AI.');
  if (!options.products.length) throw new Error('Belum ada produk aktif untuk dicocokkan.');

  const categories = [...new Set([...options.products, ...(options.labels ?? [])])].slice(0, 80);
  const { width, height } = sourceSize(source);
  if (!(width > 0) || !(height > 0)) throw new Error('Gambar belum siap untuk dikenali AI.');
  const dataUrl = frameToDataUrl(source, width, height);

  const started = performance.now();
  let response: Response;
  try {
    response = await fetch(DEEPSEEK_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: DEEPSEEK_VISION_MODEL,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: `Daftar produk toko: ${categories.join('; ')}` },
              { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } },
            ],
          },
        ],
      }),
    });
  } catch {
    throw new Error('AI tidak dapat dihubungi. Periksa koneksi internet lalu coba lagi.');
  }

  if (!response.ok) {
    if (response.status === 401) throw new Error('Kunci API DeepSeek ditolak. Periksa kembali kuncinya.');
    if (response.status === 402) throw new Error('Saldo API DeepSeek habis. Isi ulang di akun DeepSeek.');
    if (response.status === 429) throw new Error('AI sedang sibuk (batas permintaan). Coba lagi sebentar.');
    throw new Error(`AI gagal mengenali gambar (kode ${response.status}).`);
  }

  const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const parsed = parseDetectionReply(
    payload.choices?.[0]?.message?.content ?? '',
    width,
    height,
    options.threshold,
  );

  return {
    detections: parsed.detections,
    ms: performance.now() - started,
    note: parsed.note,
  };
}

/**
 * Ubah jawaban JSON dari AI (DeepSeek atau AI komputer) menjadi daftar objek.
 * Dipakai bersama agar kotak, ambang, dan urutan hasil selalu sama.
 */
export function parseDetectionReply(
  text: string,
  width: number,
  height: number,
  thresholdInput?: number,
): { detections: Detection[]; note: string } {
  const parsed = parseJson(text);
  const list = Array.isArray(parsed.objects) ? parsed.objects : [];
  const threshold = Math.max(0, Math.min(1, thresholdInput ?? 0.4));

  const detections: Detection[] = list
    .slice(0, 8)
    .map((item) => {
      const entry = (item ?? {}) as { name?: unknown; confidence?: unknown; box?: unknown };
      const label = String(entry.name ?? '').trim().slice(0, 60);
      const score = Math.max(0, Math.min(1, toNumber(entry.confidence)));
      return {
        label,
        classIndex: -1,
        score,
        box: toBox(entry.box, width, height),
      } as Detection;
    })
    .filter((item) => item.label && item.score >= threshold)
    .sort((a, b) => b.score - a.score);

  return { detections, note: String(parsed.note ?? '').trim().slice(0, 200) };
}
