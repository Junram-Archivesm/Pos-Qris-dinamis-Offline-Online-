/**
 * Data chart untuk tampilan 3D (Three.js). Semua chart di aplikasi bisa
 * diklik: data yang sama diubah ke bentuk 3D lalu ditampilkan di modal.
 */
export type Chart3DSlice = { label: string; value: number; color?: string; muted?: boolean };

export type Chart3DSeries = {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  area?: boolean;
};

export type Chart3DSpec =
  | {
      kind: 'bar';
      title: string;
      data: Chart3DSlice[];
      format?: (value: number) => string;
    }
  | {
      kind: 'line';
      title: string;
      labels: string[];
      series: Chart3DSeries[];
      format?: (value: number) => string;
      maxValue?: number;
    }
  | {
      kind: 'diff';
      title: string;
      labels: string[];
      series: Chart3DSeries[];
      format?: (value: number) => string;
      maxValue?: number;
    }
  | {
      kind: 'pie';
      title: string;
      slices: Chart3DSlice[];
      format?: (value: number) => string;
    }
  | {
      kind: 'radial';
      title: string;
      slices: Chart3DSlice[];
      format?: (value: number) => string;
    }
  | {
      kind: 'gauge';
      title: string;
      slices: Chart3DSlice[];
      format?: (value: number) => string;
    }
  | {
      kind: 'sankey';
      title: string;
      sources: Chart3DSlice[];
      middle: Chart3DSlice;
      targets: Chart3DSlice[];
      format?: (value: number) => string;
    };

/** Format angka default untuk label chart 3D. */
export function defaultFormat(value: number): string {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(value);
}

/**
 * Ubah warna CSS (termasuk var(--brand)) menjadi warna yang bisa dibaca
 * Three.js/canvas. Browser menormalkan warna lewat elemen & kanvas 2D.
 */
export function chartCssColor(color: string | undefined, fallback = '#a84e1c'): string {
  const raw = (color ?? '').trim();
  if (!raw) return fallback;
  if (typeof document === 'undefined') return raw;
  let resolved = raw;
  try {
    if (raw.includes('var(')) {
      const probe = document.createElement('span');
      probe.style.cssText = `position:absolute;left:-9999px;top:-9999px;visibility:hidden;color:${raw}`;
      document.body.appendChild(probe);
      const computed = window.getComputedStyle(probe).color;
      probe.remove();
      if (computed && computed !== 'rgba(0, 0, 0, 0)') resolved = computed;
    }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#000000';
      ctx.fillStyle = resolved;
      const normalized = ctx.fillStyle;
      if (typeof normalized === 'string' && normalized && normalized !== '#000000') return normalized;
    }
  } catch {
    /* pakai warna asli atau fallback */
  }
  return resolved || fallback;
}
