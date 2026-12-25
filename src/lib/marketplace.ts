/**
 * Biaya platform marketplace untuk pesanan online.
 *
 * AI (AI Komputer / DeepSeek / model lain dari pengaturan AI Chat) diminta
 * memperkirakan biaya platform berdasarkan nama platform dan nilai pesanan.
 * Hasilnya adalah perkiraan dari pengetahuan model, bukan data langsung dari
 * API marketplace. Bila AI gagal atau tidak yakin, kasir dapat mengisi biaya
 * platform secara manual.
 */
import {
  completeAiText,
  computerAiSupported,
  readAiChatConfig,
  readCustomAiKey,
  readDeepseekKey,
  type AiChatConfig,
  type AiEngine,
} from './aiChat';
import { formatDateTime, rupiah } from './format';

export type MarketplaceId = '' | 'shopeefood' | 'gofood' | 'grabfood' | 'other';

export const MARKETPLACE_OPTIONS: { value: Exclude<MarketplaceId, ''>; label: string }[] = [
  { value: 'shopeefood', label: 'ShopeeFood' },
  { value: 'gofood', label: 'GoFood' },
  { value: 'grabfood', label: 'GrabFood' },
  { value: 'other', label: 'Lainnya' },
];

export const MARKETPLACE_LABEL: Record<Exclude<MarketplaceId, ''>, string> = {
  shopeefood: 'ShopeeFood',
  gofood: 'GoFood',
  grabfood: 'GrabFood',
  other: 'Lainnya',
};

export type PlatformFeeItem = { name: string; qty: number; price: number };

export type PlatformFeeDetection =
  | { detected: true; fee: number; note: string; engineLabel: string }
  | { detected: false; reason: string; engineLabel: string };

function engineLabel(engine: AiEngine, config: AiChatConfig): string {
  if (engine === 'deepseek') return `DeepSeek (${config.deepseekModel})`;
  if (engine === 'custom') return config.customModel.trim() || 'Model lain';
  return 'AI Komputer';
}

/** Ambil angka biaya dari jawaban JSON AI; toleran terhadap kode blok dan teks pembuka. */
export function parsePlatformFeeReply(
  reply: string,
): { fee: number; note: string; confidence: string } | null {
  if (typeof reply !== 'string') return null;
  const cleaned = reply
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  let fee = 0;
  if (typeof record.fee === 'number' && Number.isFinite(record.fee)) {
    fee = Math.round(record.fee);
  } else if (typeof record.fee === 'string') {
    // Terima format "12500", "12.500" (ribuan Indonesia), atau "Rp 12.500".
    let digits = record.fee.replace(/[^\d.,-]/g, '');
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(digits)) {
      digits = digits.replace(/\./g, '').replace(',', '.');
    } else if (/^-?\d+,\d{1,2}$/.test(digits)) {
      digits = digits.replace(',', '.');
    } else {
      digits = digits.replace(/,/g, '');
    }
    const value = Number(digits);
    if (Number.isFinite(value)) fee = Math.round(value);
  }
  if (!Number.isFinite(fee) || fee < 0) return null;
  const note = typeof record.note === 'string' ? record.note.trim().slice(0, 240) : '';
  const confidence =
    typeof record.confidence === 'string' ? record.confidence.trim().toLowerCase() : '';
  return { fee, note, confidence };
}

/** Minta AI memperkirakan biaya platform untuk pesanan online saat ini. */
export async function detectPlatformFee(input: {
  platform: string;
  subtotal: number;
  items?: PlatformFeeItem[];
  /** Paksa mesin tertentu; default membaca pengaturan AI Chat. */
  config?: AiChatConfig;
  deepseekKey?: string;
  customKey?: string;
}): Promise<PlatformFeeDetection> {
  const config = input.config ?? readAiChatConfig();
  const deepseekKey = input.deepseekKey ?? readDeepseekKey();
  const customKey = input.customKey ?? readCustomAiKey();
  const label = engineLabel(config.engine, config);
  const platform = input.platform.trim();
  if (!platform) {
    return { detected: false, reason: 'Platform marketplace belum dipilih.', engineLabel: label };
  }
  if (!(input.subtotal > 0)) {
    return { detected: false, reason: 'Subtotal pesanan masih kosong.', engineLabel: label };
  }
  if (config.engine === 'computer' && !computerAiSupported()) {
    return {
      detected: false,
      reason:
        'AI komputer tidak tersedia di browser ini. Pilih DeepSeek atau model lain di AI Chat, atau isi biaya manual (opsional).',
      engineLabel: label,
    };
  }
  if (config.engine === 'deepseek' && !deepseekKey.trim()) {
    return {
      detected: false,
      reason: 'Kunci API DeepSeek belum diisi. Isi di Pengaturan atau masukkan biaya manual (opsional).',
      engineLabel: label,
    };
  }

  const system = `Kamu asisten kasir untuk pesanan online di Indonesia. Tugasmu memperkirakan biaya platform marketplace (komisi penjual ditambah biaya layanan yang ditanggung penjual) dalam rupiah berdasarkan pengetahuan tarif marketplace yang kamu miliki. Jawab HANYA satu objek JSON valid tanpa teks lain: {"fee": angka bulat rupiah, "note": "alasan singkat tarif yang dipakai", "confidence": "tinggi"|"sedang"|"rendah"}. Jika kamu tidak yakin atau platform tidak dikenal, isi fee 0 dan confidence rendah. Jangan mengarang tarif.`;
  const itemLines = (input.items ?? [])
    .slice(0, 12)
    .map((item) => `- ${item.qty} x ${item.name} @ ${rupiah(item.price)} = ${rupiah(item.price * item.qty)}`)
    .join('\n');
  const user = `Platform: ${platform}\nSubtotal pesanan (setelah diskon, sebelum pajak): ${rupiah(input.subtotal)}\nWaktu: ${formatDateTime(new Date().toISOString())}\nItem:\n${itemLines || '- (tidak ada rincian item)'}\n\nPerkirakan biaya platform yang ditanggung penjual untuk pesanan ini.`;

  try {
    const reply = await completeAiText({ config, deepseekKey, customKey, system, user });
    const parsed = parsePlatformFeeReply(reply.text);
    if (!parsed) {
      return {
        detected: false,
        reason: 'Jawaban AI tidak berisi angka biaya platform. Isi manual (opsional) bila perlu.',
        engineLabel: label,
      };
    }
    if (parsed.fee <= 0 || parsed.confidence === 'rendah') {
      return {
        detected: false,
        reason: parsed.note
          ? `Biaya platform tidak terdeteksi otomatis (${parsed.note}). Isi manual (opsional) bila perlu.`
          : 'Biaya platform tidak terdeteksi otomatis. Isi manual (opsional) bila perlu.',
        engineLabel: label,
      };
    }
    return {
      detected: true,
      fee: parsed.fee,
      note: parsed.note,
      engineLabel: label,
    };
  } catch (err) {
    return {
      detected: false,
      reason: `${(err as Error).message || 'AI gagal dihubungi.'} Isi manual (opsional) bila perlu.`,
      engineLabel: label,
    };
  }
}
