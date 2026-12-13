/**
 * Deteksi objek dengan AI komputer (model bawaan browser).
 *
 * Dipakai saat tidak ada file model ONNX dan tidak ada kunci DeepSeek.
 * Chrome/Edge baru menyediakan Prompt API bawaan (`LanguageModel`) yang bisa
 * membaca gambar. Semua proses berjalan di perangkat: tanpa kunci API, tanpa
 * file model, dan gambar tidak dikirim ke server mana pun.
 *
 * Bila browser tidak punya AI bawaan, fungsi ini memberi pesan jelas supaya
 * pengguna bisa memakai model ONNX atau kunci DeepSeek.
 */
import type { Detection } from './detect';
import {
  SYSTEM_PROMPT,
  frameToDataUrl,
  parseDetectionReply,
  sourceSize,
} from './detectAi';

type BuiltInSession = {
  prompt: (input: unknown) => Promise<string>;
  destroy?: () => void;
};

type BuiltInApi = {
  availability?: (options?: unknown) => Promise<string>;
  capabilities?: () => Promise<{ available?: string }>;
  create: (options?: unknown) => Promise<BuiltInSession>;
};

export type ComputerAiState = 'ready' | 'downloadable' | 'unavailable' | 'unsupported';

export type DetectRuntime = 'model' | 'deepseek' | 'computer';

/**
 * Pilih mesin yang benar-benar dipakai. Urutannya: model ONNX bila ada,
 * kunci DeepSeek bila diisi, lalu AI komputer bawaan browser.
 */
export function resolveDetectRuntime(
  settings: { detectEngine: 'model' | 'ai' | 'computer'; detectModelName: string },
  apiKey: string,
): DetectRuntime {
  const hasKey = Boolean(apiKey.trim());
  const hasModel = Boolean(settings.detectModelName);
  const hasComputer = computerAiSupported();
  if (settings.detectEngine === 'model') {
    if (hasModel) return 'model';
    if (hasKey) return 'deepseek';
    return hasComputer ? 'computer' : 'model';
  }
  if (settings.detectEngine === 'ai') {
    if (hasKey) return 'deepseek';
    return hasComputer ? 'computer' : 'deepseek';
  }
  if (hasComputer) return 'computer';
  return hasKey ? 'deepseek' : 'computer';
}

/** API AI bawaan browser, bila ada. */
function builtInApi(): BuiltInApi | null {
  const scope = globalThis as unknown as {
    LanguageModel?: BuiltInApi;
    ai?: { languageModel?: BuiltInApi };
  };
  return scope.LanguageModel ?? scope.ai?.languageModel ?? null;
}

export function computerAiSupported(): boolean {
  return Boolean(builtInApi());
}

/** Status kesiapan AI komputer: siap, perlu unduh model, atau tidak tersedia. */
export async function computerAiAvailability(): Promise<ComputerAiState> {
  const api = builtInApi();
  if (!api) return 'unsupported';
  try {
    if (typeof api.availability === 'function') {
      const state = await api.availability({
        expectedInputs: [{ type: 'image' }, { type: 'text' }],
        expectedOutputs: [{ type: 'text', languages: ['id'] }],
      });
      if (state === 'available' || state === 'readily') return 'ready';
      if (state === 'downloadable' || state === 'downloading' || state === 'after-download') {
        return 'downloadable';
      }
      return 'unavailable';
    }
    if (typeof api.capabilities === 'function') {
      const caps = await api.capabilities();
      if (caps.available === 'readily') return 'ready';
      if (caps.available === 'after-download') return 'downloadable';
      return 'unavailable';
    }
    return 'ready';
  } catch {
    return 'unavailable';
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, base64] = dataUrl.split(',');
  const mime = /data:(.*?);/i.exec(head)?.[1] ?? 'image/jpeg';
  const binary = atob(base64 ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mime });
}

/**
 * Kirim satu bingkai ke AI bawaan browser dan ubah jawabannya menjadi daftar
 * objek. Hasilnya memakai bentuk yang sama dengan deteksi DeepSeek.
 */
export async function detectObjectsWithComputer(
  source: CanvasImageSource,
  options: { products: string[]; labels?: string[]; threshold?: number },
): Promise<{ detections: Detection[]; ms: number; note: string }> {
  const api = builtInApi();
  if (!api) {
    throw new Error(
      'AI komputer tidak tersedia di browser ini. Pakai Chrome/Edge terbaru, atau unggah model ONNX / isi kunci DeepSeek.',
    );
  }
  if (!options.products.length) throw new Error('Belum ada produk aktif untuk dicocokkan.');

  const categories = [...new Set([...options.products, ...(options.labels ?? [])])].slice(0, 80);
  const { width, height } = sourceSize(source);
  if (!(width > 0) || !(height > 0)) throw new Error('Gambar belum siap untuk dikenali AI komputer.');

  const image = dataUrlToBlob(frameToDataUrl(source, width, height));

  let session: BuiltInSession;
  try {
    session = await api.create({
      expectedInputs: [{ type: 'image' }, { type: 'text' }],
      expectedOutputs: [{ type: 'text', languages: ['id'] }],
      initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
      temperature: 0.1,
    });
  } catch {
    throw new Error(
      'AI komputer belum siap di perangkat ini. Izinkan model bahasa bawaan browser diunduh, lalu coba lagi.',
    );
  }

  const started = performance.now();
  let reply = '';
  try {
    reply = await session.prompt([
      { type: 'text', value: `Daftar produk toko: ${categories.join('; ')}` },
      { type: 'image', value: image },
    ]);
  } catch {
    throw new Error('AI komputer gagal mengenali gambar. Coba lagi dengan gambar yang lebih jelas.');
  } finally {
    session.destroy?.();
  }

  const parsed = parseDetectionReply(reply, width, height, options.threshold);
  return {
    detections: parsed.detections,
    ms: performance.now() - started,
    note: parsed.note,
  };
}
