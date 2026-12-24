import type { StoreSettings } from '../types';
import type { DynamicQris } from './qris';
import { formatDateTime, rupiah } from './format';
import { qrOptionsFromSettings, renderQrDataUrl } from './qrRender';

const W = 900;
const NAVY = '#0f172a';
const MUTED = '#64748b';
const BRAND = '#1d4ed8';

function font(weight: number, size: number): string {
  return `${weight} ${size}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Gambar QR gagal dimuat.'));
    image.src = src;
  });
}

/**
 * Membuat kartu gambar QRIS dinamis (PNG data URL): nama toko, QR besar,
 * total dibayar, dan rincian nominal/tip. Dipakai untuk pratinjau, unduhan,
 * dan berbagi dari kalkulator fast QRIS.
 */
export async function buildQrisCardImage(
  settings: StoreSettings,
  data: DynamicQris,
  options?: { tipLabel?: string },
): Promise<string> {
  const qrUrl = await renderQrDataUrl(data.payload, 720, {
    ...qrOptionsFromSettings(settings),
    margin: 2,
  });
  const qrImage = await loadImage(qrUrl);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = 1600;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.textBaseline = 'alphabetic';

  // Pita aksen QRIS di bagian atas.
  ctx.fillStyle = BRAND;
  ctx.fillRect(0, 0, W, 14);

  // Kepala: nama toko dan kontak.
  ctx.textAlign = 'center';
  ctx.fillStyle = NAVY;
  ctx.font = font(800, 42);
  ctx.fillText(settings.name || 'Toko', W / 2, 86);

  const contact = [settings.tagline || settings.address, settings.phone].filter(Boolean).join(' • ');
  if (contact) {
    ctx.font = font(500, 18);
    ctx.fillStyle = MUTED;
    ctx.fillText(contact.slice(0, 72), W / 2, 118);
  }

  const pill = 'QRIS DINAMIS';
  ctx.font = font(800, 16);
  const pillW = ctx.measureText(pill).width + 48;
  roundRect(ctx, W / 2 - pillW / 2, 142, pillW, 38, 19, '#e8efff');
  ctx.fillStyle = BRAND;
  ctx.fillText(pill, W / 2, 167);

  // Kotak QR dengan garis putus-putus.
  const qrSize = 520;
  const qrX = (W - qrSize) / 2;
  const qrY = 212;
  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  const pad = 26;
  ctx.beginPath();
  const bx = qrX - pad;
  const by = qrY - pad;
  const bw = qrSize + pad * 2;
  const bh = qrSize + pad * 2;
  const br = 24;
  ctx.moveTo(bx + br, by);
  ctx.arcTo(bx + bw, by, bx + bw, by + bh, br);
  ctx.arcTo(bx + bw, by + bh, bx, by + bh, br);
  ctx.arcTo(bx, by + bh, bx, by, br);
  ctx.arcTo(bx, by, bx + bw, by, br);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  ctx.drawImage(qrImage, qrX, qrY, qrSize, qrSize);

  let y = qrY + qrSize + pad + 48;
  ctx.textAlign = 'center';
  ctx.font = font(700, 16);
  ctx.fillStyle = MUTED;
  ctx.fillText('TOTAL DIBAYAR', W / 2, y);
  y += 66;
  ctx.font = font(800, 64);
  ctx.fillStyle = NAVY;
  ctx.fillText(rupiah(data.total), W / 2, y);
  y += 40;

  // Rincian nominal & tip (hanya bila ada tip).
  if (data.tipAmount > 0) {
    const boxX = 150;
    const boxW = W - 300;
    const rowH = 44;
    const boxH = 28 + rowH * 3;
    roundRect(ctx, boxX, y, boxW, boxH, 16, '#f8fafc');
    const tipLabel = options?.tipLabel || 'Tip';
    const rows: [string, string, boolean][] = [
      [settings.qrisTipTags ? 'Nominal uang (tag 54)' : 'Nominal tagihan', rupiah(data.amount), false],
      [
        `${tipLabel}${settings.qrisTipTags ? ' (tag 55 & 56)' : ' / biaya admin'}`,
        rupiah(data.tipAmount),
        false,
      ],
      ['Total dibayar', rupiah(data.total), true],
    ];
    rows.forEach(([label, value, bold], index) => {
      const rowY = y + 44 + index * rowH;
      ctx.textAlign = 'left';
      ctx.font = font(bold ? 700 : 600, 19);
      ctx.fillStyle = bold ? NAVY : MUTED;
      ctx.fillText(label, boxX + 26, rowY);
      ctx.textAlign = 'right';
      ctx.font = font(bold ? 800 : 700, 19);
      ctx.fillStyle = NAVY;
      ctx.fillText(value, boxX + boxW - 26, rowY);
    });
    y += boxH + 40;
  } else {
    y += 6;
  }

  ctx.textAlign = 'center';
  ctx.font = font(600, 17);
  ctx.fillStyle = '#334155';
  ctx.fillText('Nominal sudah terkunci pada QR.', W / 2, y);
  y += 28;
  ctx.font = font(500, 16);
  ctx.fillStyle = MUTED;
  ctx.fillText('Periksa notifikasi pembayaran masuk sebelum konfirmasi.', W / 2, y);
  y += 42;

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(70, y);
  ctx.lineTo(W - 70, y);
  ctx.stroke();
  y += 34;

  ctx.font = font(600, 15);
  ctx.fillStyle = MUTED;
  ctx.fillText(
    `NMID ${data.info.nmid || '-'} • CRC ${data.payload.slice(-4)} • ${formatDateTime(new Date().toISOString())}`,
    W / 2,
    y,
  );
  y += 28;
  ctx.font = font(500, 14);
  ctx.fillText(`${settings.name || 'Toko'} • Dibuat oleh Kasir Pro Gen Z POS`, W / 2, y);
  y += 46;

  const used = Math.min(canvas.height, Math.ceil(y));
  const out = document.createElement('canvas');
  out.width = W;
  out.height = used;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('Canvas tidak tersedia.');
  octx.fillStyle = '#ffffff';
  octx.fillRect(0, 0, W, used);
  octx.drawImage(canvas, 0, 0, W, used, 0, 0, W, used);
  return out.toDataURL('image/png');
}
