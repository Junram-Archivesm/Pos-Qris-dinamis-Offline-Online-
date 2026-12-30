/**
 * Aturan otomatis perayaan Tahun Baru.
 *
 * - Tanggal 31 Desember (waktu lokal perangkat): hitung mundur ke 1 Januari.
 * - Tepat pukul 00.00 tanggal 1 Januari (10 detik pertama): kembang api 3D
 *   tampil otomatis selama 10 detik.
 * - Di luar rentang itu tidak ada overlay.
 */
export const NEW_YEAR_FIREWORKS_MS = 10000;
/** Kembang api dipicu bila jam lokal sudah 00.00 dan masih dalam 10 detik pertama. */
export const NEW_YEAR_TRIGGER_SECONDS = 10;

export type NewYearPhase =
  | { kind: 'idle' }
  | { kind: 'countdown'; year: number; target: number }
  | { kind: 'fireworks'; year: number };

/** Tentukan fase perayaan Tahun Baru pada waktu tertentu (waktu lokal perangkat). */
export function newYearPhaseAt(now: Date): NewYearPhase {
  const year = now.getFullYear();
  if (now.getMonth() === 11 && now.getDate() === 31) {
    const target = new Date(year + 1, 0, 1, 0, 0, 0, 0).getTime();
    if (target > now.getTime()) return { kind: 'countdown', year: year + 1, target };
  }
  if (
    now.getMonth() === 0 &&
    now.getDate() === 1 &&
    now.getHours() === 0 &&
    now.getMinutes() === 0 &&
    now.getSeconds() < NEW_YEAR_TRIGGER_SECONDS
  ) {
    return { kind: 'fireworks', year };
  }
  return { kind: 'idle' };
}

export type CountdownParts = { hours: number; minutes: number; seconds: number };

/** Pecah sisa waktu menjadi jam, menit, dan detik (dibulatkan ke atas). */
export function countdownParts(remainingMs: number): CountdownParts {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return {
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

export function countdownSkipKey(year: number): string {
  return `kasir.newyear.countdown.${year}`;
}

export function fireworksSkipKey(year: number): string {
  return `kasir.newyear.fireworks.${year}`;
}

/** Penanda "sudah dilewati/selesai" berlaku per sesi tab agar tidak muncul berulang. */
export function readSkipFlag(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeSkipFlag(key: string): void {
  try {
    sessionStorage.setItem(key, '1');
  } catch {
    /* sessionStorage bisa diblokir; overlay tetap berjalan */
  }
}
