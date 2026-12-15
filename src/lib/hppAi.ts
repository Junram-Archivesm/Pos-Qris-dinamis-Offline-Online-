/**
 * Hitung HPP dengan AI (opsional).
 *
 * Bila kunci API DeepSeek terisi, deskripsi resep dikirim ke API DeepSeek.
 * Bila tidak ada kunci, AI komputer bawaan browser (Prompt API / LanguageModel)
 * dipakai selama tersedia. Tanpa keduanya, kalkulator tetap bisa dipakai manual.
 */
import type { RecipeItem } from '../types';
import { uid } from './format';
import { estimateRecipeLocal, readPriceBook } from './priceBook';

const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const DEEPSEEK_MODEL = 'deepseek-chat';
const KEY_STORAGE = 'kasir.deepseekApiKey';

/** Kunci disimpan terpisah dari pengaturan supaya tidak ikut file backup. */
export function readDeepseekKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveDeepseekKey(key: string): void {
  try {
    if (key.trim()) localStorage.setItem(KEY_STORAGE, key.trim());
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Mode privat / penyimpanan penuh: kunci tetap bisa dipakai selama sesi ini.
  }
}

const SYSTEM_PROMPT = [
  'Kamu asisten kasir F&B di Indonesia.',
  'Tugasmu menyusun bahan resep untuk menghitung HPP (harga pokok produksi).',
  'Pengguna bisa menulis daftar bahan, atau hanya menyebut nama masakan/resep, misalnya "nasi goreng kampung" atau "resep rendang".',
  'Bila pengguna hanya menyebut nama masakan, pakai resep standar yang wajar untuk satu porsi dan isi estimated true pada setiap bahan.',
  'Bila pengguna menyebut bahan, jangan mengganti bahan itu. Bahan tambahan yang kamu usulkan (bumbu, minyak, dan sebagainya) diberi estimated true. Bahan yang disebut pengguna estimated false.',
  'Balas HANYA JSON dengan bentuk:',
  '{"items":[{"name":"nama bahan","qty":0.2,"unit":"kg","unitCost":40000,"wastePercent":0,"estimated":false}],"portions":1,"note":"catatan singkat"}',
  'Aturan: qty memakai satuan yang sama dengan unitCost. Gunakan satuan kg, liter, pcs, gram, atau ml.',
  'unitCost adalah perkiraan harga pasar dalam rupiah per satuan tersebut.',
  'portions adalah jumlah porsi yang dihasilkan resep itu. Isi wastePercent 0 bila tidak disebut.',
].join(' ');

export type AiHppResult = {
  items: RecipeItem[];
  note: string;
  portions: number;
  engine: 'deepseek' | 'computer' | 'lokal';
};

type BuiltInSession = { prompt: (input: unknown) => Promise<string>; destroy?: () => void };
type BuiltInApi = {
  availability?: (options?: unknown) => Promise<string>;
  capabilities?: () => Promise<{ available?: string }>;
  create: (options?: unknown) => Promise<BuiltInSession>;
};

/** API AI komputer bawaan browser (Chrome/Edge Prompt API), bila ada. */
function builtInApi(): BuiltInApi | null {
  const scope = globalThis as unknown as {
    LanguageModel?: BuiltInApi;
    ai?: { languageModel?: BuiltInApi };
  };
  return scope.LanguageModel ?? scope.ai?.languageModel ?? null;
}

export function recipeComputerAiSupported(): boolean {
  return Boolean(builtInApi());
}

function parseJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI tidak mengembalikan data resep.');
  return JSON.parse(trimmed.slice(start, end + 1));
}

function toNumber(value: unknown): number {
  const number = typeof value === 'string' ? Number(value.replace(/[^\d.,-]/g, '').replace(',', '.')) : Number(value);
  return Number.isFinite(number) ? number : 0;
}

/** Ubah jawaban JSON AI (DeepSeek atau AI komputer) menjadi bahan resep. */
function normalizeRecipeReply(content: string, engine: 'deepseek' | 'computer'): AiHppResult {
  const parsed = parseJson(content) as {
    items?: {
      name?: unknown;
      qty?: unknown;
      unit?: unknown;
      unitCost?: unknown;
      wastePercent?: unknown;
      estimated?: unknown;
    }[];
    portions?: unknown;
    note?: unknown;
  };

  const items: RecipeItem[] = (Array.isArray(parsed.items) ? parsed.items : [])
    .slice(0, 30)
    .map((item) => ({
      id: uid('rcp'),
      name: String(item.name ?? '').trim().slice(0, 60),
      qty: Math.max(0, Math.round(toNumber(item.qty) * 1000) / 1000),
      unit: String(item.unit ?? 'kg').trim().slice(0, 10) || 'kg',
      unitCost: Math.max(0, Math.round(toNumber(item.unitCost))),
      wastePercent: Math.max(0, Math.min(90, Math.round(toNumber(item.wastePercent)))),
      estimated: item.estimated === true,
    }))
    .filter((item) => item.name && item.qty > 0);

  if (!items.length) throw new Error('AI tidak menemukan bahan pada deskripsi itu. Tulis bahan lebih jelas.');

  return {
    items,
    portions: Math.max(1, Math.min(999, Math.round(toNumber(parsed.portions)) || 1)),
    engine,
    note:
      String(parsed.note ?? '').trim().slice(0, 300) ||
      'Harga dari AI adalah perkiraan pasar. Periksa lagi dengan harga beli Anda.',
  };
}

/** Deteksi bahan resep dengan AI komputer bawaan browser (tanpa kunci API). */
async function estimateRecipeWithComputer(description: string): Promise<AiHppResult> {
  const api = builtInApi();
  if (!api) {
    throw new Error(
      'AI komputer tidak tersedia di browser ini. Isi kunci API DeepSeek, atau pakai Chrome/Edge terbaru dengan Prompt API aktif.',
    );
  }
  let session: BuiltInSession;
  try {
    session = await api.create({
      expectedInputs: [{ type: 'text' }],
      expectedOutputs: [{ type: 'text', languages: ['id'] }],
      initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
      temperature: 0.2,
    });
  } catch {
    throw new Error(
      'AI komputer belum siap di perangkat ini. Izinkan model bahasa bawaan browser diunduh, atau isi kunci API DeepSeek.',
    );
  }
  let reply = '';
  try {
    reply = await session.prompt(description.trim().slice(0, 2000));
  } catch {
    throw new Error('AI komputer gagal membaca resep. Coba lagi dengan tulisan yang lebih jelas.');
  } finally {
    session.destroy?.();
  }
  return normalizeRecipeReply(reply, 'computer');
}

/** Mode tanpa sinyal: deteksi bahan dari kamus lokal (tanpa internet). */
function localRecipe(description: string): AiHppResult | null {
  try {
    const result = estimateRecipeLocal(description, readPriceBook());
    return { items: result.items, note: result.note, portions: 1, engine: 'lokal' };
  } catch {
    return null;
  }
}

/**
 * Minta AI menyusun bahan + perkiraan harga dari deskripsi resep bebas.
 * DeepSeek dipakai bila kunci terisi; tanpa kunci, AI komputer bawaan browser.
 * Bila internet/AI tidak tersedia, kamus bahan lokal offline dipakai sebagai cadangan.
 */
export async function estimateRecipeWithAi(apiKey: string, description: string): Promise<AiHppResult> {
  const key = apiKey.trim();
  if (!description.trim()) throw new Error('Tulis bahan atau resep yang ingin dihitung.');
  if (!key) {
    if (builtInApi()) {
      try {
        return await estimateRecipeWithComputer(description);
      } catch (error) {
        const local = localRecipe(description);
        if (local) return local;
        throw error;
      }
    }
    const local = localRecipe(description);
    if (local) return local;
    return estimateRecipeWithComputer(description);
  }

  let response: Response;
  try {
    response = await fetch(DEEPSEEK_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: description.trim().slice(0, 2000) },
        ],
      }),
    });
  } catch {
    // Tanpa sinyal: coba kamus bahan lokal sebelum menyerah.
    const local = localRecipe(description);
    if (local) return local;
    throw new Error('AI tidak dapat dihubungi. Periksa koneksi internet lalu coba lagi.');
  }

  if (!response.ok) {
    if (response.status === 401) throw new Error('Kunci API DeepSeek ditolak. Periksa kembali kuncinya.');
    if (response.status === 402) throw new Error('Saldo API DeepSeek habis. Isi ulang di akun DeepSeek.');
    if (response.status === 429) throw new Error('AI sedang sibuk (batas permintaan). Coba lagi sebentar.');
    throw new Error(`AI gagal menghitung (kode ${response.status}).`);
  }

  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = payload.choices?.[0]?.message?.content ?? '';
  return normalizeRecipeReply(content, 'deepseek');
}
