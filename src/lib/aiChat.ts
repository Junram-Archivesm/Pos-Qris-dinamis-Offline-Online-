/**
 * AI Chatbot toko: menjawab pertanyaan dan menganalisis data kasir secara
 * real-time. Data toko diringkas ulang pada setiap pertanyaan supaya jawaban
 * mengikuti kondisi terbaru.
 *
 * Tiga mesin didukung:
 * - computer : AI komputer bawaan browser (Chrome/Edge Prompt API), tanpa kunci.
 * - deepseek : API DeepSeek (deepseek-chat / deepseek-reasoner).
 * - custom   : API lain yang kompatibel dengan format OpenAI (base URL + model + kunci).
 */
import type {
  FinanceEntry,
  LoyaltyMember,
  Note,
  Payroll,
  Product,
  Rental,
  StoreSettings,
  Supplier,
  Transaction,
  Voucher,
} from '../types';
import { availableStock } from './catalog';
import { buildCashFlow } from './cashFlow';
import { summarizeFinance, transactionProfit } from './finance';
import { rupiah, todayKey } from './format';
import { isKitchenOrder, orderStatusOf } from './orders';
import { LAUNDRY_STATUS_LABEL } from './laundry';
import { readDeepseekKey, saveDeepseekKey } from './hppAi';

export type AiEngine = 'computer' | 'deepseek' | 'custom';

export type AiChatConfig = {
  engine: AiEngine;
  deepseekModel: 'deepseek-chat' | 'deepseek-reasoner';
  customBaseUrl: string;
  customModel: string;
};

export type AiChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

const CONFIG_KEY = 'kasir.aiChat.config.v1';
const CUSTOM_KEY_STORAGE = 'kasir.aiChat.customKey.v1';
const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';

export const AI_ENGINES: { value: AiEngine; label: string; hint: string }[] = [
  { value: 'computer', label: 'AI Komputer', hint: 'Bawaan browser, tanpa kunci API' },
  { value: 'deepseek', label: 'DeepSeek', hint: 'Butuh kunci API DeepSeek' },
  { value: 'custom', label: 'Model lain', hint: 'API kompatibel OpenAI (base URL + model)' },
];

export const defaultAiChatConfig: AiChatConfig = {
  engine: 'computer',
  deepseekModel: 'deepseek-chat',
  customBaseUrl: '',
  customModel: '',
};

export function readAiChatConfig(): AiChatConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...defaultAiChatConfig };
    const parsed = JSON.parse(raw) as Partial<AiChatConfig>;
    return {
      engine:
        parsed.engine === 'deepseek' || parsed.engine === 'custom' || parsed.engine === 'computer'
          ? parsed.engine
          : 'computer',
      deepseekModel: parsed.deepseekModel === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat',
      customBaseUrl: typeof parsed.customBaseUrl === 'string' ? parsed.customBaseUrl : '',
      customModel: typeof parsed.customModel === 'string' ? parsed.customModel : '',
    };
  } catch {
    return { ...defaultAiChatConfig };
  }
}

export function saveAiChatConfig(config: AiChatConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    /* penyimpanan penuh atau diblokir */
  }
}

export function readCustomAiKey(): string {
  try {
    return localStorage.getItem(CUSTOM_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveCustomAiKey(key: string): void {
  try {
    if (key.trim()) localStorage.setItem(CUSTOM_KEY_STORAGE, key.trim());
    else localStorage.removeItem(CUSTOM_KEY_STORAGE);
  } catch {
    /* penyimpanan penuh atau diblokir */
  }
}

export { readDeepseekKey, saveDeepseekKey };

/* ---------- AI komputer bawaan browser ---------- */

type BuiltInSession = { prompt: (input: unknown) => Promise<string>; destroy?: () => void };
type BuiltInApi = {
  availability?: (options?: unknown) => Promise<string>;
  create: (options?: unknown) => Promise<BuiltInSession>;
};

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

/* ---------- Ringkasan data toko real-time ---------- */

export type AiChatContextInput = {
  settings: StoreSettings;
  transactions: Transaction[];
  products: Product[];
  financeEntries: FinanceEntry[];
  payrolls: Payroll[];
  notes: Note[];
  rentals: Rental[];
  members: LoyaltyMember[];
  vouchers: Voucher[];
  suppliers: Supplier[];
};

function shortTime(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function methodOf(tx: Transaction): string {
  if (tx.payments?.length) {
    return tx.payments.map((part) => `${part.method}:${part.amount}`).join('+');
  }
  return tx.method || 'cash';
}

/** Susun data toko terkini sebagai teks JSON ringkas untuk konteks AI. */
export function buildAiContext(input: AiChatContextInput): string {
  const { settings, transactions, products, financeEntries, payrolls, notes, rentals, members, vouchers, suppliers } = input;
  const now = new Date();
  const day = todayKey(now.toISOString());
  const isPaid = (tx: Transaction) => tx.paymentStatus !== 'unpaid';
  const paidAtOf = (tx: Transaction) => tx.paidAt || tx.createdAt;
  const todayPaid = transactions.filter((tx) => isPaid(tx) && todayKey(paidAtOf(tx)) === day);
  const allPaid = transactions.filter(isPaid);

  const todaySales = todayPaid.reduce((sum, tx) => sum + tx.total, 0);
  const todayProfit = todayPaid.reduce((sum, tx) => sum + transactionProfit(tx), 0);
  const todayItems = todayPaid.reduce(
    (sum, tx) => sum + tx.items.reduce((qty, item) => qty + item.qty, 0),
    0,
  );
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - 6);
  const weekKey = todayKey(weekStart.toISOString());
  const weekPaid = allPaid.filter((tx) => todayKey(paidAtOf(tx)) >= weekKey);

  const byProduct = new Map<string, { name: string; qty: number; revenue: number }>();
  weekPaid.forEach((tx) => {
    tx.items.forEach((item) => {
      const current = byProduct.get(item.productId) ?? { name: item.name, qty: 0, revenue: 0 };
      current.qty += item.qty;
      current.revenue += item.qty * item.price;
      byProduct.set(item.productId, current);
    });
  });
  const topProducts = [...byProduct.values()]
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 8)
    .map((item) => ({
      nama: item.name,
      qty: Math.round(item.qty * 1000) / 1000,
      omzet: Math.round(item.revenue),
    }));

  const lowStock = products
    .filter((product) => product.active && !product.digital && availableStock(product, products) <= 10)
    .sort((a, b) => availableStock(a, products) - availableStock(b, products))
    .slice(0, 12)
    .map((product) => ({
      nama: product.name,
      sisa: availableStock(product, products),
      satuan: product.unit || 'pcs',
    }));

  const financeToday = summarizeFinance(transactions, financeEntries, (iso) => todayKey(iso) === day);
  const financeAll = summarizeFinance(transactions, financeEntries);
  const cashFlow = buildCashFlow(transactions, financeEntries, day);

  const mapTx = (tx: Transaction) => ({
    no: tx.orderNo,
    waktu: shortTime(tx.paidAt || tx.createdAt),
    total: tx.total,
    labaKotor: Math.round(transactionProfit(tx)),
    metode: methodOf(tx),
    statusBayar: tx.paymentStatus ?? 'paid',
    jenis: tx.orderType ?? 'dine-in',
    statusPesanan: orderStatusOf(tx),
    pelanggan: tx.customer || 'Pelanggan umum',
    item: tx.items.map((item) => `${item.name} x${item.qty}`).join(', '),
  });

  const recent = [...transactions]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 10)
    .map(mapTx);

  const unpaid = transactions
    .filter((tx) => tx.paymentStatus === 'unpaid')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 15)
    .map((tx) => ({
      no: tx.orderNo,
      waktu: shortTime(tx.createdAt),
      total: tx.total,
      pelanggan: tx.customer || 'Pelanggan umum',
      telepon: tx.customerPhone || '',
    }));

  const activeOrders = transactions
    .filter((tx) => isKitchenOrder(tx) && orderStatusOf(tx) !== 'done')
    .slice(0, 12)
    .map((tx) => ({
      no: tx.orderNo,
      antrean: tx.queueNo || '',
      status: orderStatusOf(tx),
      pelanggan: tx.customer || 'Pelanggan umum',
      total: tx.total,
      item: tx.items.map((item) => `${item.name} x${item.qty}`).join(', '),
    }));

  const activeLaundry = transactions
    .filter((tx) => tx.laundryStatus && tx.laundryStatus !== 'done')
    .slice(0, 12)
    .map((tx) => ({
      no: tx.orderNo,
      status: LAUNDRY_STATUS_LABEL[tx.laundryStatus as keyof typeof LAUNDRY_STATUS_LABEL] ?? tx.laundryStatus,
      pelanggan: tx.customer || 'Pelanggan umum',
      total: tx.total,
    }));

  const activeRentals = rentals
    .filter((rental) => rental.status === 'active')
    .slice(0, 12)
    .map((rental) => ({
      unit: rental.unitName,
      pelanggan: rental.customer || 'Pelanggan umum',
      mulai: shortTime(rental.startedAt),
      tarif: rental.rate,
      aturan: rental.paymentRule,
      fnb: rental.fnbItems.map((item) => `${item.name} x${item.qty}`).join(', '),
    }));

  const financeList = [...financeEntries]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 12)
    .map((entry) => ({
      tanggal: entry.date,
      jenis: entry.type === 'income' ? 'pemasukan' : 'pengeluaran',
      kategori: entry.category,
      catatan: entry.note,
      nominal: entry.amount,
    }));

  const unpaidPayroll = payrolls
    .filter((payroll) => !payroll.paidAt)
    .slice(0, 10)
    .map((payroll) => ({
      nama: payroll.name,
      periode: payroll.period,
      nominal: payroll.amount,
      jatuhTempo: payroll.dueDate,
    }));

  const data = {
    waktuSekarang: {
      iso: now.toISOString(),
      tanggal: day,
      wib: new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        dateStyle: 'full',
        timeStyle: 'medium',
      }).format(now),
    },
    toko: {
      nama: settings.name,
      kasir: settings.cashier,
      pajakPersen: settings.taxPercent,
      fitur: {
        laundry: settings.laundryEnabled,
        rental: settings.rentalEnabled,
        supplier: settings.supplierEnabled,
        voucher: settings.voucherEnabled,
        stempel: settings.stampEnabled,
        barbershop: settings.barbershopModeEnabled,
        steam: settings.steamModeEnabled,
        apotek: settings.pharmacyModeEnabled,
        bengkel: settings.workshopModeEnabled,
        modeMix: settings.mixModeEnabled,
      },
    },
    penjualan: {
      hariIni: {
        omzet: Math.round(todaySales),
        labaKotor: Math.round(todayProfit),
        jumlahTransaksi: todayPaid.length,
        jumlahItem: Math.round(todayItems * 1000) / 1000,
      },
      semuaWaktu: {
        omzet: Math.round(allPaid.reduce((sum, tx) => sum + tx.total, 0)),
        labaKotor: Math.round(allPaid.reduce((sum, tx) => sum + transactionProfit(tx), 0)),
        jumlahTransaksi: allPaid.length,
      },
      produkTerlaris7Hari: topProducts,
    },
    arusKas: {
      hariIni: {
        uangMasuk: cashFlow.inflow,
        uangKeluar: cashFlow.outflow,
        arusKasBersih: cashFlow.net,
        rincianMasuk: cashFlow.breakdown,
        saldoKasTercatat: cashFlow.balance,
      },
      kemarinBersih: cashFlow.yesterdayNet,
    },
    keuangan: {
      hariIni: {
        penjualan: Math.round(financeToday.sales),
        labaKotor: Math.round(financeToday.grossProfit),
        labaBersih: Math.round(financeToday.netProfit),
        pemasukanLain: Math.round(financeToday.manualIncome),
        pengeluaran: Math.round(financeToday.expense),
      },
      semuaWaktu: {
        penjualan: Math.round(financeAll.sales),
        labaBersih: Math.round(financeAll.netProfit),
        pengeluaran: Math.round(financeAll.expense),
      },
      catatanTerbaru: financeList,
    },
    produk: {
      total: products.length,
      aktif: products.filter((product) => product.active).length,
      stokMenipis: lowStock,
    },
    transaksiTerbaru: recent,
    piutangBelumLunas: {
      jumlah: unpaid.length,
      total: unpaid.reduce((sum, tx) => sum + tx.total, 0),
      daftar: unpaid,
    },
    antreanPesananAktif: activeOrders,
    laundryAktif: activeLaundry,
    rentalAktif: activeRentals,
    gajiBelumDibayar: unpaidPayroll,
    catatanRencana: notes
      .filter((note) => note.planDate)
      .sort((a, b) => (a.planDate ?? '').localeCompare(b.planDate ?? ''))
      .slice(0, 8)
      .map((note) => ({ judul: note.title, tanggal: note.planDate })),
    lainLain: {
      jumlahMember: members.length,
      voucher: vouchers.length,
      supplier: suppliers.length,
    },
  };
  return JSON.stringify(data);
}

/** Ringkasan singkat untuk sapaan awal chatbot (tanpa memanggil AI). */
export function aiSnapshotGreeting(input: AiChatContextInput): string {
  const { transactions, financeEntries, products, settings } = input;
  const now = new Date();
  const day = todayKey(now.toISOString());
  const todayPaid = transactions.filter(
    (tx) => tx.paymentStatus !== 'unpaid' && todayKey(tx.paidAt || tx.createdAt) === day,
  );
  const revenue = todayPaid.reduce((sum, tx) => sum + tx.total, 0);
  const cashFlow = buildCashFlow(transactions, financeEntries, day);
  const lowStock = products.filter(
    (product) => product.active && !product.digital && availableStock(product, products) <= 10,
  ).length;
  const unpaid = transactions.filter((tx) => tx.paymentStatus === 'unpaid').length;
  return `Halo! Saya AI Chatbot ${settings.name}. Data toko sudah dimuat secara live: omzet hari ini ${rupiah(revenue)} dari ${todayPaid.length} transaksi, arus kas bersih ${rupiah(cashFlow.net)}, ${lowStock} produk stoknya menipis, dan ${unpaid} piutang belum lunas. Tanyakan apa saja tentang penjualan, stok, keuangan, atau pesanan.`;
}

function systemPrompt(context: string): string {
  return [
    'Kamu adalah AI Chatbot kasir untuk toko di Indonesia.',
    'Jawab dalam bahasa Indonesia yang sederhana, singkat, dan langsung ke inti.',
    'Gunakan HANYA data toko real-time di bawah ini untuk angka dan fakta. Jangan mengarang angka.',
    'Jika data yang ditanyakan tidak ada, katakan terus terang bahwa datanya belum tercatat.',
    'Saat menyebut uang, tulis dalam rupiah, misalnya Rp 18.000.',
    'Bila memberi saran, buat saran yang praktis dan berdasarkan angka pada data.',
    'Data toko real-time (JSON):',
    context,
  ].join('\n');
}

function friendlyHttpError(status: number, name: string): string {
  if (status === 401) return `Kunci API ${name} ditolak. Periksa kembali kuncinya.`;
  if (status === 402) return `Saldo API ${name} habis. Isi ulang di akun penyedia API.`;
  if (status === 429) return `AI sedang sibuk (batas permintaan). Coba lagi sebentar.`;
  if (status === 404) return `Alamat API ${name} atau nama model tidak ditemukan. Periksa pengaturannya.`;
  return `AI gagal menjawab (kode ${status}).`;
}

/** Batas waktu satu permintaan AI supaya tombol tidak macet selamanya. */
const AI_TIMEOUT_MS = 30000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function askDeepSeek(
  apiKey: string,
  model: string,
  system: string,
  history: AiChatMessage[],
): Promise<string> {
  const key = apiKey.trim();
  if (!key) throw new Error('Isi kunci API DeepSeek terlebih dahulu, atau pilih AI Komputer.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(DEEPSEEK_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [{ role: 'system', content: system }, ...history],
      }),
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw new Error('AI DeepSeek terlalu lama menjawab. Coba lagi.');
    throw new Error('AI DeepSeek tidak dapat dihubungi. Periksa koneksi internet lalu coba lagi.');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(friendlyHttpError(response.status, 'DeepSeek'));
  const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const content = payload.choices?.[0]?.message?.content ?? '';
  if (!content.trim()) throw new Error('AI tidak memberi jawaban. Coba tanyakan dengan kalimat lain.');
  return content.trim();
}

async function askCustom(
  baseUrl: string,
  model: string,
  apiKey: string,
  system: string,
  history: AiChatMessage[],
): Promise<string> {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (!base) throw new Error('Isi Base URL API (mis. https://api.openai.com/v1) untuk memakai model lain.');
  if (!model.trim()) throw new Error('Isi nama model, misalnya gpt-4o-mini atau gemini-2.0-flash.');
  const endpoint = /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model.trim(),
        messages: [{ role: 'system', content: system }, ...history],
      }),
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw new Error('Model AI lain terlalu lama menjawab. Coba lagi.');
    throw new Error('Model AI lain tidak dapat dihubungi. Periksa Base URL dan koneksi internet.');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(friendlyHttpError(response.status, 'model lain'));
  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = payload.choices?.[0]?.message?.content ?? '';
  if (!content.trim()) throw new Error('AI tidak memberi jawaban. Coba tanyakan dengan kalimat lain.');
  return content.trim();
}

async function askComputer(system: string, history: AiChatMessage[]): Promise<string> {
  const api = builtInApi();
  if (!api) {
    throw new Error(
      'AI komputer tidak tersedia di browser ini. Pilih DeepSeek atau Model lain, atau pakai Chrome/Edge terbaru dengan Prompt API aktif.',
    );
  }
  let session: BuiltInSession;
  try {
    session = await withTimeout(
      api.create({
        expectedInputs: [{ type: 'text' }],
        expectedOutputs: [{ type: 'text', languages: ['id'] }],
        initialPrompts: [{ role: 'system', content: system }],
        temperature: 0.2,
      }),
      AI_TIMEOUT_MS,
      'timeout',
    );
  } catch {
    throw new Error(
      'AI komputer belum siap di perangkat ini. Izinkan model bahasa bawaan browser diunduh, atau pilih DeepSeek / Model lain.',
    );
  }
  const latest = history[history.length - 1];
  if (!latest) throw new Error('Tulis pertanyaan terlebih dahulu.');
  const previous = history.slice(0, -1).slice(-6);
  const transcript = previous
    .map((message) => `${message.role === 'user' ? 'Pengguna' : 'Asisten'}: ${message.content}`)
    .join('\n');
  const promptText = transcript
    ? `Riwayat percakapan:\n${transcript}\n\nPertanyaan terbaru pengguna: ${latest.content}`
    : latest.content;
  try {
    const reply = await withTimeout(
      session.prompt(promptText),
      AI_TIMEOUT_MS,
      'AI komputer terlalu lama menjawab. Coba lagi atau pilih DeepSeek / Model lain.',
    );
    if (!reply.trim()) throw new Error('AI komputer tidak memberi jawaban. Coba lagi.');
    return reply.trim();
  } catch (error) {
    if (error instanceof Error && error.message.includes('terlama')) throw error;
    throw new Error('AI komputer gagal menjawab. Coba lagi atau pilih mesin AI lain.');
  } finally {
    session.destroy?.();
  }
}

/** Satu permintaan teks ke mesin AI aktif (dipakai fitur lain seperti biaya marketplace). */
export async function completeAiText({
  config,
  deepseekKey,
  customKey,
  system,
  user,
}: {
  config: AiChatConfig;
  deepseekKey: string;
  customKey: string;
  system: string;
  user: string;
}): Promise<{ text: string; engine: AiEngine }> {
  const history: AiChatMessage[] = [{ role: 'user', content: user }];
  if (config.engine === 'deepseek') {
    return {
      text: await askDeepSeek(deepseekKey, config.deepseekModel, system, history),
      engine: 'deepseek',
    };
  }
  if (config.engine === 'custom') {
    return {
      text: await askCustom(config.customBaseUrl, config.customModel, customKey, system, history),
      engine: 'custom',
    };
  }
  return { text: await askComputer(system, history), engine: 'computer' };
}

export type AskAiChatInput = {
  config: AiChatConfig;
  deepseekKey: string;
  customKey: string;
  messages: AiChatMessage[];
  context: AiChatContextInput;
};

/** Tanya AI dengan data toko terbaru. Riwayat dipotong 10 pesan terakhir. */
export async function askAiChat({
  config,
  deepseekKey,
  customKey,
  messages,
  context,
}: AskAiChatInput): Promise<{ text: string; engine: AiEngine }> {
  const history = messages
    .filter((message) => message.content.trim())
    .slice(-10)
    .map((message) => ({ role: message.role, content: message.content.slice(0, 4000) }));
  if (!history.length || history[history.length - 1].role !== 'user') {
    throw new Error('Tulis pertanyaan terlebih dahulu.');
  }
  const system = systemPrompt(buildAiContext(context));
  if (config.engine === 'deepseek') {
    return {
      text: await askDeepSeek(deepseekKey, config.deepseekModel, system, history),
      engine: 'deepseek',
    };
  }
  if (config.engine === 'custom') {
    return {
      text: await askCustom(config.customBaseUrl, config.customModel, customKey, system, history),
      engine: 'custom',
    };
  }
  return { text: await askComputer(system, history), engine: 'computer' };
}
