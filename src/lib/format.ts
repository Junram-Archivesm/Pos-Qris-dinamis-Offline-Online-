const idr = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function rupiah(value: number): string {
  return idr.format(Math.round(value || 0));
}

/** Medali peringkat untuk daftar terlaris: 1 = emas, 2 = perak, 3 = perunggu. */
export const RANK_MEDALS = ['🥇', '🥈', '🥉'] as const;

/** Label peringkat: medali untuk tiga teratas, nomor biasa untuk peringkat 4 ke atas. */
export function rankLabel(rank: number): string {
  return RANK_MEDALS[rank - 1] ?? String(rank);
}

/** True bila peringkat mendapat medali (1–3). */
export function isMedalRank(rank: number): boolean {
  return rank >= 1 && rank <= RANK_MEDALS.length;
}

export function plainNumber(value: number): string {
  return new Intl.NumberFormat('id-ID').format(Math.round(value || 0));
}

export function formatPercent(value: number): string {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(
    Math.round((value || 0) * 100) / 100,
  );
}

export function parseNumber(raw: string): number {
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Format stempel waktu dengan aman; nilai kosong/tidak valid menjadi '—'. */
export function formatTimestamp(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return formatDateTime(date.toISOString());
}

export function formatDateOnly(iso: string): string {
  // Tanggal tanpa jam (YYYY-MM-DD) dibaca sebagai waktu lokal, bukan UTC, supaya
  // tidak bergeser sehari di zona waktu tertentu.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  return new Date(dateOnly ? `${iso}T00:00:00` : iso).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export function todayKey(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function dateKeyToLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatClock(date: Date): string {
  return date
    .toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Asia/Jakarta',
    })
    .replace(/\./g, ':');
}

export function relativeTime(iso: string, now: number): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const seconds = Math.floor(diff / 1000);
  if (seconds < 10) return 'baru saja';
  if (seconds < 60) return `${seconds} detik lalu`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
