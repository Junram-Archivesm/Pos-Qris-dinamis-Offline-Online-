export type VoiceEngine = 'soundoftext' | 'browser';

const soundCache = new Map<string, string>();
/** Permintaan Sound of Text yang sedang berjalan, supaya teks yang sama tidak diunduh dua kali. */
const soundPending = new Map<string, Promise<string>>();
const SOUND_OF_TEXT_ENDPOINT = 'https://api.soundoftext.com/sounds';
/** Sound of Text menolak teks ≥ 200 karakter; teks panjang memakai suara browser. */
const SOUND_OF_TEXT_MAX_CHARS = 195;
const SOUND_OF_TEXT_TIMEOUT_MS = 1800;
const SOUND_OF_TEXT_POLL_ATTEMPTS = 8;
const SOUND_OF_TEXT_POLL_MS = 250;
/** Batas tunggu suara browser saat daftar voice belum dimuat peramban. */
const VOICE_LOAD_TIMEOUT_MS = 1000;

/** Strips emoji so text-to-speech reads clean sentences. */
export function cleanSpeechText(text: string): string {
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{FE0F}\u{200D}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pecah kalimat panjang supaya suara browser tidak terputus di tengah. */
function splitSpeechChunks(text: string, max = 160): string[] {
  const pieces = text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  pieces.forEach((piece) => {
    let rest = piece;
    while (rest.length > max) {
      let cut = rest.lastIndexOf(', ', max);
      if (cut < max * 0.4) cut = rest.lastIndexOf(' ', max);
      if (cut <= 0) cut = max;
      const head = rest.slice(0, cut + 1).trim();
      rest = rest.slice(cut + 1).trim();
      if (head) {
        if (current) {
          const merged = `${current} ${head}`;
          if (merged.length <= max) {
            current = merged;
            continue;
          }
          flush();
        }
        chunks.push(head);
      }
    }
    if (!rest) return;
    if (current && `${current} ${rest}`.length > max) flush();
    current = current ? `${current} ${rest}` : rest;
  });
  flush();
  return chunks.length ? chunks : [text];
}

/** Satu pemutar aktif: suara baru selalu menghentikan suara sebelumnya. */
let activeAudio: HTMLAudioElement | null = null;
let activeUtterances: SpeechSynthesisUtterance[] = [];
let activeFinish: (() => void) | null = null;

type QueueItem = {
  text: string;
  engine: VoiceEngine;
  resolve: (engine: VoiceEngine | null) => void;
};
let queue: QueueItem[] = [];
let draining = false;
let currentText = '';
let playbackToken = 0;

function stopSpeechSynthesis(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* abaikan */
    }
  }
  activeUtterances = [];
}

function stopPlayback(): void {
  if (activeFinish) {
    const finish = activeFinish;
    activeFinish = null;
    finish();
  }
  stopSpeechSynthesis();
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

function interruptAll(): void {
  playbackToken += 1;
  const pending = queue;
  queue = [];
  pending.forEach((item) => item.resolve(null));
  stopPlayback();
}

async function fetchWithTimeout(url: string, init: RequestInit | undefined, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/** Sound of Text (https://soundoftext.com/docs) — free, no API key required. */
function soundOfTextUrl(text: string): Promise<string> {
  const cached = soundCache.get(text);
  if (cached) return Promise.resolve(cached);
  const pending = soundPending.get(text);
  if (pending) return pending;
  const request = requestSoundOfTextUrl(text).finally(() => {
    if (soundPending.get(text) === request) soundPending.delete(text);
  });
  soundPending.set(text, request);
  return request;
}

async function requestSoundOfTextUrl(text: string): Promise<string> {
  const created = await fetchWithTimeout(
    SOUND_OF_TEXT_ENDPOINT,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine: 'Google', data: { text, voice: 'id-ID' } }),
    },
    SOUND_OF_TEXT_TIMEOUT_MS,
  );
  if (!created.ok) throw new Error(`Sound of Text menolak permintaan (${created.status}).`);
  const payload = (await created.json()) as { success?: boolean; id?: string; message?: string };
  if (!payload.success || !payload.id) {
    throw new Error(payload.message ?? 'Sound of Text tidak mengembalikan id suara.');
  }

  for (let attempt = 0; attempt < SOUND_OF_TEXT_POLL_ATTEMPTS; attempt += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, SOUND_OF_TEXT_POLL_MS));
    const statusRes = await fetchWithTimeout(
      `${SOUND_OF_TEXT_ENDPOINT}/${payload.id}`,
      undefined,
      SOUND_OF_TEXT_TIMEOUT_MS,
    );
    if (!statusRes.ok) continue;
    const status = (await statusRes.json()) as {
      status?: string;
      location?: string;
      message?: string;
    };
    if (status.status === 'Done' && status.location) {
      soundCache.set(text, status.location);
      return status.location;
    }
    // Status Error tidak akan berubah lagi: langsung pakai suara browser.
    if (status.status === 'Error') {
      throw new Error(status.message ?? 'Sound of Text gagal membuat suara.');
    }
  }
  throw new Error('Suara Sound of Text belum siap.');
}

function playAudio(url: string, maxMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const player = new Audio(url);
    player.preload = 'auto';
    player.volume = 1;
    activeAudio = player;
    let settled = false;
    let timer = 0;
    const finish = (ok: boolean, stop: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (activeFinish === cancel) activeFinish = null;
      if (activeAudio === player) activeAudio = null;
      player.onended = null;
      player.onerror = null;
      if (stop) {
        try {
          player.pause();
          player.currentTime = 0;
        } catch {
          /* abaikan */
        }
      }
      resolve(ok);
    };
    const cancel = () => finish(false, true);
    activeFinish = cancel;
    player.onended = () => finish(true, false);
    player.onerror = () => finish(false, true);
    timer = window.setTimeout(() => finish(true, true), maxMs);
    void player
      .play()
      .then(() => {
        // Bila dibatalkan saat play() masih menunggu, pastikan audio lama berhenti.
        if (settled || activeAudio !== player) {
          try {
            player.pause();
            player.currentTime = 0;
          } catch {
            /* abaikan */
          }
        }
      })
      .catch(() => finish(false, true));
  });
}

/** Pilih voice Indonesia terbaik yang tersedia di peramban. */
function pickIndonesianVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const candidates = voices.filter((voice) =>
    (voice.lang ?? '').toLowerCase().replace('_', '-').startsWith('id'),
  );
  if (!candidates.length) return undefined;
  const score = (voice: SpeechSynthesisVoice): number => {
    const name = (voice.name ?? '').toLowerCase();
    let value = 0;
    if (/natural|neural|premium|enhanced/.test(name)) value += 5;
    if (/google/.test(name)) value += 3;
    if (/indonesia|bahasa/.test(name)) value += 2;
    value += voice.localService ? 1 : 2;
    return value;
  };
  return [...candidates].sort((a, b) => score(b) - score(a))[0];
}

/** Tunggu daftar voice browser siap (Chrome sering mengisinya secara asinkron). */
function loadVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const existing = synth.getVoices();
  if (existing.length) return Promise.resolve(existing);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        synth.removeEventListener('voiceschanged', finish);
      } catch {
        /* abaikan */
      }
      resolve(synth.getVoices());
    };
    const timer = window.setTimeout(finish, VOICE_LOAD_TIMEOUT_MS);
    try {
      synth.addEventListener('voiceschanged', finish);
    } catch {
      /* abaikan */
    }
  });
}

function speakWithBrowser(text: string, token: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      resolve(false);
      return;
    }
    try {
      const synth = window.speechSynthesis;
      const chunks = splitSpeechChunks(text);
      const utterances = chunks.map((chunk) => {
        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.lang = 'id-ID';
        utterance.rate = 0.98;
        utterance.pitch = 1;
        utterance.volume = 1;
        return utterance;
      });
      activeUtterances = utterances;
      let settled = false;
      let timer = 0;
      let startTimer = 0;
      let index = 0;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.clearTimeout(startTimer);
        if (activeFinish === cancel) activeFinish = null;
        if (activeUtterances === utterances) activeUtterances = [];
        resolve(ok);
      };
      const cancel = () => finish(false);
      activeFinish = cancel;

      const speakNext = () => {
        if (settled) return;
        if (token !== playbackToken) {
          finish(false);
          return;
        }
        const utterance = utterances[index];
        if (!utterance) {
          finish(true);
          return;
        }
        utterance.onend = () => {
          index += 1;
          if (index >= utterances.length) finish(true);
          else speakNext();
        };
        utterance.onerror = () => {
          // Hentikan sisa potongan kalimat supaya tidak ada dua suara aktif.
          finish(false);
          stopSpeechSynthesis();
        };
        try {
          synth.resume();
        } catch {
          /* abaikan */
        }
        try {
          synth.speak(utterance);
        } catch {
          finish(false);
        }
      };

      const start = async () => {
        try {
          let voices = synth.getVoices();
          if (!voices.length) voices = await loadVoices(synth);
          if (settled || token !== playbackToken) {
            finish(false);
            return;
          }
          const indonesian = pickIndonesianVoice(voices);
          if (indonesian) {
            utterances.forEach((utterance) => {
              utterance.voice = indonesian;
            });
          }
          timer = window.setTimeout(() => {
            stopSpeechSynthesis();
            finish(true);
          }, Math.min(90000, 5000 + text.length * 200));
          stopSpeechSynthesis();
          activeUtterances = utterances;
          // Chrome membuang ucapan bila speak() langsung dipanggil setelah cancel().
          startTimer = window.setTimeout(() => {
            startTimer = 0;
            speakNext();
          }, 90);
        } catch {
          finish(false);
        }
      };
      void start();
    } catch {
      resolve(false);
    }
  });
}

async function playText(
  text: string,
  engine: VoiceEngine,
  token: number,
): Promise<VoiceEngine | null> {
  stopPlayback();
  if (token !== playbackToken) return null;
  const maxMs = Math.min(60000, 4000 + text.length * 200);
  // Sound of Text diutamakan karena suaranya lebih jelas dan tidak bergantung
  // pada voice bawaan perangkat. Suara browser hanya menjadi cadangan.
  if (engine === 'soundoftext' && text.length <= SOUND_OF_TEXT_MAX_CHARS) {
    try {
      const url = await soundOfTextUrl(text);
      if (token !== playbackToken) return null;
      stopPlayback();
      const played = await playAudio(url, maxMs);
      if (played) return 'soundoftext';
      if (token !== playbackToken) return null;
    } catch {
      /* offline, API lambat, atau teks ditolak: coba suara browser */
    }
  }
  if (token !== playbackToken) return null;
  const browser = await speakWithBrowser(text, token);
  if (!browser || token !== playbackToken) return null;
  return 'browser';
}

async function drainQueue(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (queue.length) {
      const item = queue.shift();
      if (!item) break;
      const token = ++playbackToken;
      currentText = item.text;
      const result = await playText(item.text, item.engine, token);
      currentText = '';
      item.resolve(result);
    }
  } finally {
    draining = false;
    currentText = '';
  }
}

/**
 * Semua notifikasi suara masuk satu antrean, jadi tidak ada dua suara yang
 * berbunyi bersamaan saat beberapa notifikasi muncul berdekatan (mis. toast
 * pembayaran berhasil dan toast pesanan baru). Permintaan paksa (tombol
 * "Bacakan") menghentikan antrean dan langsung membacakan teks baru.
 */
function enqueuePlayback(
  text: string,
  engine: VoiceEngine,
  interrupt = false,
): Promise<VoiceEngine | null> {
  if (interrupt) {
    interruptAll();
    return new Promise((resolve) => {
      queue.push({ text, engine, resolve });
      void drainQueue();
    });
  }
  if (queue.length >= 4 || currentText === text || queue.some((item) => item.text === text)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    queue.push({ text, engine, resolve });
    void drainQueue();
  });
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
 * kali (mis. toast + efek halaman). `force` selalu membacakan ulang.
 */
export function announce(text: string, options: { force?: boolean } = {}): void {
  if (!voiceConfig.enabled) return;
  // Pemisah visual seperti "•" dibaca sebagai jeda, bukan karakter aneh.
  const clean = cleanSpeechText(text).replace(/[•·|]/g, ', ');
  if (!clean) return;
  const now = Date.now();
  if (!options.force && clean === lastSpoken.text && now - lastSpoken.at < 4000) return;
  lastSpoken = { text: clean, at: now };
  void enqueuePlayback(clean, voiceConfig.engine, Boolean(options.force));
}
