export type VoiceEngine = 'soundoftext' | 'browser';

const soundCache = new Map<string, string>();
const SOUND_OF_TEXT_ENDPOINT = 'https://api.soundoftext.com/sounds';

/** Strips emoji so text-to-speech reads clean sentences. */
export function cleanSpeechText(text: string): string {
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{FE0F}\u{200D}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function speakWithBrowser(text: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID';
    utterance.rate = 1;
    utterance.pitch = 1.05;
    const voices = window.speechSynthesis.getVoices();
    const indonesian = voices.find((voice) => voice.lang?.toLowerCase().startsWith('id'));
    if (indonesian) utterance.voice = indonesian;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/** Sound of Text (https://soundoftext.com/docs) — free, no API key required. */
async function soundOfTextUrl(text: string): Promise<string> {
  const cached = soundCache.get(text);
  if (cached) return cached;

  const created = await fetch(SOUND_OF_TEXT_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ engine: 'Google', data: { text, voice: 'id-ID' } }),
  });
  if (!created.ok) throw new Error(`Sound of Text menolak permintaan (${created.status}).`);
  const payload = (await created.json()) as { success?: boolean; id?: string };
  if (!payload.success || !payload.id) throw new Error('Sound of Text tidak mengembalikan id suara.');

  for (let attempt = 0; attempt < 16; attempt += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 700));
    const statusRes = await fetch(`${SOUND_OF_TEXT_ENDPOINT}/${payload.id}`);
    if (!statusRes.ok) continue;
    const status = (await statusRes.json()) as { status?: string; location?: string };
    if (status.status === 'Done' && status.location) {
      soundCache.set(text, status.location);
      return status.location;
    }
  }
  throw new Error('Suara Sound of Text belum siap.');
}

/** Satu pemutar aktif: suara baru selalu menghentikan suara sebelumnya. */
let activeAudio: HTMLAudioElement | null = null;
let chain: Promise<unknown> = Promise.resolve();
const queuedTexts = new Set<string>();

function stopPlayback(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (activeAudio) {
    const current = activeAudio;
    activeAudio = null;
    try {
      current.pause();
      current.currentTime = 0;
    } catch {
      /* audio sudah berhenti */
    }
  }
}

async function playText(text: string, engine: VoiceEngine): Promise<VoiceEngine | null> {
  stopPlayback();
  if (engine === 'soundoftext') {
    try {
      const url = await soundOfTextUrl(text);
      const player = new Audio(url);
      activeAudio = player;
      player.onended = () => {
        if (activeAudio === player) activeAudio = null;
      };
      await player.play();
      return 'soundoftext';
    } catch {
      /* offline atau API lambat — pakai suara browser */
    }
  }
  return speakWithBrowser(text) ? 'browser' : null;
}

/**
 * Semua notifikasi suara masuk satu antrean, jadi tidak ada dua suara yang
 * berbunyi bersamaan saat beberapa notifikasi muncul berdekatan (mis. toast
 * pembayaran berhasil dan toast pesanan baru).
 */
function enqueuePlayback(text: string, engine: VoiceEngine): Promise<VoiceEngine | null> {
  if (queuedTexts.size >= 4 || queuedTexts.has(text)) return Promise.resolve(null);
  queuedTexts.add(text);
  const run = chain.then(async () => {
    queuedTexts.delete(text);
    return playText(text, engine);
  });
  chain = run.catch(() => undefined);
  return run;
}

/**
 * Speaks a notification. Uses the free Sound of Text API when available and
 * falls back to the browser's built-in Indonesian speech synthesis.
 */
export async function speakNotification(
  text: string,
  engine: VoiceEngine = 'soundoftext',
): Promise<VoiceEngine | null> {
  const clean = cleanSpeechText(text).slice(0, 280);
  if (!clean) return null;
  return enqueuePlayback(clean, engine);
}

/**
 * Pengaturan suara aktif dipakai oleh semua notifikasi. Nilainya diisi dari
 * Pengaturan toko lewat `configureVoice` supaya modul di luar React (toast,
 * notifikasi push, halaman) tidak perlu membaca store sendiri.
 */
let voiceConfig: { enabled: boolean; engine: VoiceEngine } = { enabled: true, engine: 'soundoftext' };
let lastSpoken: { text: string; at: number } = { text: '', at: 0 };

export function configureVoice(enabled: boolean, engine: VoiceEngine): void {
  voiceConfig = { enabled, engine };
}

/**
 * Membacakan satu kalimat notifikasi. Diam saat suara dimatikan, dan kalimat
 * yang sama dalam 4 detik tidak diulang agar satu kejadian tidak dibaca dua
 * kali (mis. toast + efek halaman).
 */
export function announce(text: string, options: { force?: boolean } = {}): void {
  if (!voiceConfig.enabled) return;
  // Pemisah visual seperti "•" dibaca sebagai jeda, bukan karakter aneh.
  const clean = cleanSpeechText(text).replace(/[•·|]/g, ', ');
  if (!clean) return;
  const now = Date.now();
  if (!options.force && clean === lastSpoken.text && now - lastSpoken.at < 4000) return;
  lastSpoken = { text: clean, at: now };
  void enqueuePlayback(clean, voiceConfig.engine);
}

