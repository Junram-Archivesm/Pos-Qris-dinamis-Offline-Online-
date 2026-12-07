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

export const GLASS_GRADIENTS: { value: StoreSettings['glassGradient']; label: string }[] = [
  { value: 'diagonal', label: 'Diagonal' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertikal' },
  { value: 'radial', label: 'Radial' },
];

export const GLASS_DEFAULT_1 = '#f3d9c6';
export const GLASS_DEFAULT_2 = '#cfe0f5';

/** Terima hanya hex 6 digit; nilai lain memakai cadangan. */
export function normalizeHex(value: string | undefined, fallback: string): string {
  return /^#[0-9a-f]{6}$/i.test(value ?? '') ? (value as string) : fallback;
}

/** Susun CSS gradien kaca dari dua warna dan arah yang dipilih kasir. */
export function glassGradient(
  color1: string,
  color2: string,
  direction: StoreSettings['glassGradient'] = 'diagonal',
): string {
  const first = normalizeHex(color1, GLASS_DEFAULT_1);
  const second = normalizeHex(color2, GLASS_DEFAULT_2);
  switch (direction) {
    case 'horizontal':
      return `linear-gradient(90deg, ${first} 0%, ${second} 100%)`;
    case 'vertical':
      return `linear-gradient(180deg, ${first} 0%, ${second} 100%)`;
    case 'radial':
      return `radial-gradient(120% 120% at 12% 8%, ${first} 0%, ${second} 68%)`;
    default:
      return `linear-gradient(135deg, ${first} 0%, ${second} 100%)`;
  }
}

/** Terima hanya data URL gambar raster; nilai lain diabaikan. */
export function glassImageLayer(value: string | undefined): string | null {
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(value ?? '')) return null;
  return `url("${value}")`;
}

/** Hanya terima hex 6 digit; nilai lain dikembalikan ke aksen default. */
export function normalizeAccent(value: string | undefined): string {
  return /^#[0-9a-f]{6}$/i.test(value ?? '') ? (value as string) : DEFAULT_ACCENT;
}

/** Warna aksen & latar ekspor dari Pengaturan → Tampilan & Warna. */
export type ExportAppearance = { accent: string; background: string };

/**
 * Ambil warna aksen & latar untuk template ekspor. Mengembalikan null saat
 * switch tema ekspor nonaktif, sehingga template memakai warna netral bawaan.
 */
export function resolveExportAppearance(
  settings: Pick<StoreSettings, 'accentColor' | 'glassEnabled' | 'glassColor1' | 'surfaceTone'>,
  enabled: boolean,
): ExportAppearance | null {
  if (!enabled) return null;
  const surfaceBase: Record<string, string> = {
    warm: '#f6efe6',
    neutral: '#f3f4f6',
    cool: '#eaf0f8',
  };
  return {
    accent: normalizeAccent(settings.accentColor),
    background: settings.glassEnabled
      ? normalizeHex(settings.glassColor1, GLASS_DEFAULT_1)
      : normalizeHex(surfaceBase[settings.surfaceTone] ?? surfaceBase.warm, surfaceBase.warm),
  };
}

/**
 * Terapkan warna aksen, nuansa permukaan, dan warna kaca ke seluruh aplikasi
 * lewat CSS variable + atribut data pada <html>.
 */
export function useThemeColors(
  settings: Pick<
    StoreSettings,
    | 'accentColor'
    | 'surfaceTone'
    | 'glassEnabled'
    | 'glassColor1'
    | 'glassColor2'
    | 'glassGradient'
    | 'glassBlur'
    | 'glassImage'
  >,
): void {
  const accent = normalizeAccent(settings.accentColor);
  const tone = settings.surfaceTone ?? 'warm';
  const glass = Boolean(settings.glassEnabled);
  const gradient = glassGradient(
    settings.glassColor1,
    settings.glassColor2,
    settings.glassGradient ?? 'diagonal',
  );
  const blur = Math.min(30, Math.max(0, settings.glassBlur ?? 14));
  // Gambar unggahan menutupi gradien; gradien tetap jadi cadangan saat gambar dihapus.
  const image = glassImageLayer(settings.glassImage);
  const background = image ?? gradient;

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accent);
    root.dataset.surface = tone;
    root.dataset.glass = glass ? 'on' : 'off';
    // Penanda agar CSS menampilkan gambar unggahan utuh (contain), bukan terpotong.
    root.dataset.glassImage = image ? 'on' : 'off';
    root.style.setProperty('--glass-image', background);
    root.style.setProperty('--glass-blur', `${blur}px`);
  }, [accent, tone, glass, gradient, blur, background]);
}
