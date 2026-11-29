import { useEffect } from 'react';
import type { StoreSettings } from '../types';

export const DEFAULT_ACCENT = '#a84e1c';

export const ACCENT_PRESETS: { name: string; value: string }[] = [
  { name: 'Rust', value: DEFAULT_ACCENT },
  { name: 'Kopi', value: '#7a4a21' },
  { name: 'Hijau daun', value: '#2f7a56' },
  { name: 'Biru laut', value: '#1d4ed8' },
  { name: 'Terong', value: '#6d28d9' },
  { name: 'Arang', value: '#1c1917' },
];

export const SURFACE_TONES: { value: StoreSettings['surfaceTone']; label: string }[] = [
  { value: 'warm', label: 'Hangat (kertas)' },
  { value: 'neutral', label: 'Netral' },
  { value: 'cool', label: 'Dingin' },
];

/** Hanya terima hex 6 digit; nilai lain dikembalikan ke aksen default. */
export function normalizeAccent(value: string | undefined): string {
  return /^#[0-9a-f]{6}$/i.test(value ?? '') ? (value as string) : DEFAULT_ACCENT;
}

/** Terapkan warna aksen & nuansa permukaan ke seluruh aplikasi lewat CSS variable. */
export function useThemeColors(settings: Pick<StoreSettings, 'accentColor' | 'surfaceTone'>): void {
  const accent = normalizeAccent(settings.accentColor);
  const tone = settings.surfaceTone ?? 'warm';

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accent);
    root.dataset.surface = tone;
  }, [accent, tone]);
}
