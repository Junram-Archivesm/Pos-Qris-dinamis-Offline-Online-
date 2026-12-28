import type { StoreSettings } from '../types';
import defaultQrisLogo from '../assets/qris-logo-default.png';

/** Logo bawaan Kasir Pro (By JUNRAM) yang tampil di tengah QRIS bila belum ada logo unggahan. */
export const DEFAULT_QRIS_LOGO = defaultQrisLogo;
export const DEFAULT_QRIS_LOGO_SIZE = 17;

export type QrColorMode = 'classic' | 'gradient';
export type QrShape = 'square' | 'rounded' | 'dots' | 'classy';
export type QrGradient = 'diagonal' | 'horizontal' | 'vertical';

export type QrRenderOptions = {
  logo?: string;
  logoPercent?: number;
  margin?: number;
  colorMode?: QrColorMode;
  color1?: string;
  color2?: string;
  gradient?: QrGradient;
  shape?: QrShape;
};

export const QR_COLOR_PRESETS = ['#0f172a', '#1d4ed8', '#047857', '#7c3aed', '#b91c1c', '#0f766e'];

export function qrOptionsFromSettings(settings: StoreSettings): QrRenderOptions {
  return {
    logo: settings.qrisLogo || DEFAULT_QRIS_LOGO,
    logoPercent: settings.qrisLogo ? settings.qrisLogoSize : settings.qrisLogoSize || DEFAULT_QRIS_LOGO_SIZE,
    colorMode: settings.qrisColorMode,
    color1: settings.qrisColor1,
    color2: settings.qrisColor2,
    gradient: settings.qrisGradient,
    shape: settings.qrisShape,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Logo tidak dapat dibaca.'));
    image.src = src;
  });
}

export function clampLogoPercent(percent: number | undefined): number {
  if (!Number.isFinite(percent ?? NaN)) return DEFAULT_QRIS_LOGO_SIZE;
  // Logo di atas 25% mulai menutup terlalu banyak modul QR dan rawan gagal
  // dibaca aplikasi mobile banking / e-wallet.
  return Math.min(25, Math.max(8, Math.round(percent as number)));
}

function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Gelapkan warna QR yang terlalu terang agar kontrasnya cukup terhadap putih. */
function readableQrColor(color: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return color;
  const hex = match[1];
  const original = [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
  let factor = 1;
  let rgb = original;
  let luminance = relativeLuminance(rgb[0], rgb[1], rgb[2]);
  while (1.05 / (luminance + 0.05) < 4.5 && factor > 0.08) {
    factor -= 0.07;
    rgb = original.map((value) => Math.round(value * factor));
    luminance = relativeLuminance(rgb[0], rgb[1], rgb[2]);
  }
  return `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawModule(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cell: number,
  shape: QrShape,
) {
  if (shape === 'dots') {
    ctx.beginPath();
    ctx.arc(x + cell / 2, y + cell / 2, cell * 0.44, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (shape === 'rounded') {
    roundedRect(ctx, x + cell * 0.04, y + cell * 0.04, cell * 0.92, cell * 0.92, cell * 0.28);
    ctx.fill();
    return;
  }
  if (shape === 'classy') {
    roundedRect(ctx, x, y, cell, cell, cell * 0.46);
    ctx.fill();
    return;
  }
  ctx.fillRect(x, y, cell, cell);
}

function drawEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cell: number,
  shape: QrShape,
  background: string,
) {
  const size = cell * 7;
  const previousFill = ctx.fillStyle;
  if (shape === 'dots') {
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, cell * 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = background;
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, cell * 2.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = previousFill;
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, cell * 1.45, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const radius = shape === 'square' ? 0 : cell * 1.9;
  roundedRect(ctx, x, y, size, size, radius);
  ctx.fill();
  ctx.fillStyle = background;
  roundedRect(ctx, x + cell, y + cell, cell * 5, cell * 5, Math.max(0, radius - cell * 0.9));
  ctx.fill();
  ctx.fillStyle = previousFill;
  roundedRect(ctx, x + cell * 2, y + cell * 2, cell * 3, cell * 3, Math.max(0, radius - cell * 1.8));
  ctx.fill();
}

/**
 * Renders a QR code to a PNG data URL with optional color styling, module shape
 * and a circular logo in the centre (no frame, no border, no opacity layer).
 */
export async function renderQrDataUrl(
  payload: string,
  size = 320,
  options: QrRenderOptions = {},
): Promise<string> {
  // Pustaka QR dimuat saat pertama kali dibutuhkan, bukan saat aplikasi dibuka.
  const { default: QRCode } = await import('qrcode');
  const canvas = document.createElement('canvas');
  const logo = options.logo?.trim();
  const percent = clampLogoPercent(options.logoPercent);
  const shape: QrShape = options.shape ?? 'square';
  const colorMode: QrColorMode = options.colorMode ?? 'classic';
  const color1 = readableQrColor(options.color1 || '#0f172a');
  const color2 = readableQrColor(options.color2 || color1);

  const qr = QRCode.create(payload, { errorCorrectionLevel: logo ? 'H' : 'M' });
  const modules = qr.modules;
  const count = modules.size;
  // Zona tenang minimal 4 modul (standar QR) supaya mudah dibaca kamera.
  const margin = Math.max(4, options.margin ?? 4);
  const totalModules = count + margin * 2;
  const cell = size / totalModules;
  const offset = margin * cell;

  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  let fill: string | CanvasGradient = color1;
  if (colorMode === 'gradient') {
    const direction = options.gradient ?? 'diagonal';
    const gradient =
      direction === 'horizontal'
        ? ctx.createLinearGradient(0, 0, size, 0)
        : direction === 'vertical'
          ? ctx.createLinearGradient(0, 0, 0, size)
          : ctx.createLinearGradient(0, 0, size, size);
    gradient.addColorStop(0, color1);
    gradient.addColorStop(1, color2);
    fill = gradient;
  }

  const inFinder = (row: number, col: number) =>
    (row < 7 && col < 7) || (row < 7 && col >= count - 7) || (row >= count - 7 && col < 7);

  ctx.fillStyle = fill;
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!modules.data[row * count + col]) continue;
      if (inFinder(row, col)) continue;
      drawModule(ctx, offset + col * cell, offset + row * cell, cell, shape);
    }
  }

  ctx.fillStyle = fill;
  drawEye(ctx, offset, offset, cell, shape, '#ffffff');
  ctx.fillStyle = fill;
  drawEye(ctx, offset + (count - 7) * cell, offset, cell, shape, '#ffffff');
  ctx.fillStyle = fill;
  drawEye(ctx, offset, offset + (count - 7) * cell, cell, shape, '#ffffff');

  if (!logo) return canvas.toDataURL('image/png');

  try {
    const image = await loadImage(logo);
    const diameter = (size * percent) / 100;
    const center = size / 2;
    const radius = diameter / 2;

    // Clear the modules behind the logo (plain background, no outline).
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, radius + size * 0.02, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    // Draw the logo full-bleed inside a perfect circle.
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    const scale = Math.max(diameter / image.width, diameter / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    ctx.drawImage(image, center - width / 2, center - height / 2, width, height);
    ctx.restore();
  } catch {
    /* broken logo data: keep the plain QR */
  }

  return canvas.toDataURL('image/png');
}
