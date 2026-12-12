/**
 * Kartu voucher siap cetak, unduh (PNG), dan bagikan.
 *
 * Tampilannya sama dengan kartu di panel voucher: gradien warna aksen toko,
 * potongan harga besar, kode voucher, QR, dan masa berlaku.
 */
import type { StoreSettings, Voucher } from '../types';
import { rupiah } from './format';
import { renderQrDataUrl } from './qrRender';
import { voucherLabel, voucherStatusLabel, voucherUrl } from './voucher';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(value: string): string {
  if (!value) return '-';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Campur warna hex dengan putih agar gradien kartu tetap lembut. */
function lighten(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((part) => part + part).join('') : clean;
  const value = Number.parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(value)) return '#f0b27a';
  const mix = (channel: number) => Math.round(channel + (255 - channel) * amount);
  const r = mix((value >> 16) & 255);
  const g = mix((value >> 8) & 255);
  const b = mix(value & 255);
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

function cardColors(settings: StoreSettings): { color1: string; color2: string } {
  const color1 = settings.accentColor || '#a84e1c';
  return { color1, color2: lighten(color1, 0.45) };
}

function minSpendText(voucher: Voucher): string {
  return voucher.minSpend > 0 ? `Min. belanja ${rupiah(voucher.minSpend)}` : 'Tanpa minimal belanja';
}

/** Teks untuk dibagikan bersama kartu. */
export function voucherShareText(settings: StoreSettings, voucher: Voucher): string {
  return `${voucherLabel(voucher)} di ${settings.name} • kode ${voucher.code} • ${minSpendText(
    voucher,
  )} • berlaku s/d ${formatDate(voucher.expiresAt)}`;
}

/** Kartu voucher siap cetak (ukuran kartu nama, kertas A4). */
export async function buildVoucherCardHtml(
  settings: StoreSettings,
  voucher: Voucher,
): Promise<string> {
  const { color1, color2 } = cardColors(settings);
  let qr = '';
  try {
    qr = await renderQrDataUrl(voucherUrl(voucher.code), 420, { margin: 1, color1: '#111827' });
  } catch {
    qr = '';
  }

  return `<!doctype html><html lang="id"><head><meta charset="utf-8" />
<title>Voucher ${escapeHtml(voucher.code)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    color: #111827;
    margin: 0;
  }
  .card {
    width: 92mm; height: 62mm; border-radius: 6mm; overflow: hidden;
    background: linear-gradient(135deg, ${color1}, ${color2});
    color: #fff; display: flex; flex-direction: column;
    page-break-inside: avoid;
  }
  .head {
    display: flex; justify-content: space-between; align-items: baseline;
    padding: 4mm 5mm 0; font-size: 2.6mm;
  }
  .head strong { font-size: 3.2mm; letter-spacing: .04em; }
  .body { display: flex; gap: 3mm; padding: 2mm 5mm 0; flex: 1; }
  .main { flex: 1; min-width: 0; }
  .value { font-size: 12mm; font-weight: 800; line-height: 1; }
  .min { font-size: 2.6mm; opacity: .92; margin-top: 1.5mm; }
  .code {
    font-family: ui-monospace, Menlo, monospace; font-size: 4mm; font-weight: 700;
    letter-spacing: .06em; margin-top: 2mm;
  }
  .qr { width: 22mm; height: 22mm; background: #fff; border-radius: 2.5mm; padding: 1.2mm; }
  .qr img { width: 100%; height: 100%; image-rendering: pixelated; }
  .foot {
    padding: 2mm 5mm 3.5mm; font-size: 2.3mm; opacity: .95;
    display: flex; justify-content: space-between; gap: 3mm;
  }
</style></head><body>
  <div class="card">
    <div class="head">
      <strong>VOUCHER DISKON</strong>
      <span>${escapeHtml(settings.name)}</span>
    </div>
    <div class="body">
      <div class="main">
        <div class="value">${escapeHtml(voucherLabel(voucher))}</div>
        <div class="min">${escapeHtml(minSpendText(voucher))}</div>
        <div class="code">${escapeHtml(voucher.code)}</div>
      </div>
      <div class="qr">${qr ? `<img src="${qr}" alt="QR voucher" />` : ''}</div>
    </div>
    <div class="foot">
      <span>Berlaku s/d ${escapeHtml(formatDate(voucher.expiresAt))}</span>
      <span>${escapeHtml(voucherStatusLabel(voucher))}</span>
    </div>
  </div>
</body></html>`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result.trimEnd()}…`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('QR voucher gagal dimuat.'));
    image.src = src;
  });
}

/** Gambar kartu voucher (PNG) untuk diunduh atau dibagikan. */
export async function renderVoucherCardDataUrl(
  settings: StoreSettings,
  voucher: Voucher,
): Promise<string> {
  const { color1, color2 } = cardColors(settings);
  const qrSrc = await renderQrDataUrl(voucherUrl(voucher.code), 480, {
    margin: 1,
    color1: '#111827',
  });
  const qrImage = await loadImage(qrSrc);

  const W = 1120;
  const H = 760;
  const M = 24;
  const cardW = W - M * 2;
  const cardH = H - M * 2;
  const right = M + cardW;
  const bottom = M + cardH;
  const PAD = 52;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung unduh gambar kartu.');
  const font = (weight: number, size: number) =>
    `${weight} ${size}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;

  const gradient = ctx.createLinearGradient(M, M, right, bottom);
  gradient.addColorStop(0, color1);
  gradient.addColorStop(1, color2);
  roundRectPath(ctx, M, M, cardW, cardH, 44);
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 26);
  ctx.fillText('VOUCHER DISKON', M + PAD, M + 62);

  ctx.textAlign = 'right';
  ctx.globalAlpha = 0.9;
  ctx.font = font(600, 22);
  ctx.fillText(fitText(ctx, settings.name || '', 420), right - PAD, M + 62);
  ctx.globalAlpha = 1;

  // Potongan harga besar.
  ctx.textAlign = 'left';
  ctx.font = font(800, 128);
  const valueText = fitText(ctx, voucherLabel(voucher), 560);
  ctx.fillText(valueText, M + PAD, M + 250);

  ctx.globalAlpha = 0.92;
  ctx.font = font(500, 26);
  ctx.fillText(fitText(ctx, minSpendText(voucher), 560), M + PAD, M + 300);
  ctx.globalAlpha = 1;

  ctx.font = '700 46px ui-monospace, Menlo, Consolas, monospace';
  ctx.fillText(voucher.code, M + PAD, M + 380);

  // QR dalam kotak putih.
  const qrSize = 250;
  const qrX = right - PAD - qrSize;
  const qrY = M + 120;
  roundRectPath(ctx, qrX, qrY, qrSize, qrSize, 26);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  const inset = 16;
  ctx.drawImage(qrImage, qrX + inset, qrY + inset, qrSize - inset * 2, qrSize - inset * 2);

  // Pita bawah: masa berlaku dan status.
  const footH = 64;
  const footY = bottom - 40 - footH;
  roundRectPath(ctx, M + PAD, footY, cardW - PAD * 2, footH, 18);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = font(600, 24);
  ctx.textAlign = 'left';
  ctx.fillText(
    fitText(ctx, `Berlaku s/d ${formatDate(voucher.expiresAt)}`, cardW - PAD * 2 - 320),
    M + PAD + 22,
    footY + 41,
  );
  ctx.textAlign = 'right';
  ctx.fillText(
    fitText(ctx, voucherStatusLabel(voucher), 280),
    right - PAD - 22,
    footY + 41,
  );

  return canvas.toDataURL('image/png');
}

/** Cetak kartu voucher lewat iframe tersembunyi. */
export async function printVoucherCard(
  settings: StoreSettings,
  voucher: Voucher,
): Promise<void> {
  const html = await buildVoucherCardHtml(settings, voucher);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error('Browser menolak menyiapkan halaman cetak.');
  }
  doc.open();
  doc.write(html);
  doc.close();
  await new Promise((resolve) => {
    const images = Array.from(doc.images);
    if (!images.length) {
      window.setTimeout(resolve, 120);
      return;
    }
    let pending = images.length;
    const done = () => {
      pending -= 1;
      if (pending <= 0) resolve(null);
    };
    images.forEach((image) => {
      if (image.complete) done();
      else {
        image.addEventListener('load', done, { once: true });
        image.addEventListener('error', done, { once: true });
      }
    });
    window.setTimeout(() => resolve(null), 1500);
  });
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  window.setTimeout(() => frame.remove(), 60000);
}
