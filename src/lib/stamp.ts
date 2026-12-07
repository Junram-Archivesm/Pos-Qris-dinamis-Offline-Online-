/**
 * Kartu stempel pelanggan: token QR, tautan berbagi, dan kartu siap cetak.
 *
 * Kasir mencetak/membagikan kartu berisi QR `#stamp=TOKEN`. Saat pelanggan
 * kembali, kasir memindai QR itu (kamera atau unggah gambar) dan satu stempel
 * ditambahkan. Struk juga membawa QR yang sama berisi jumlah stempel terkini.
 */
import type { StampCard, StoreSettings } from '../types';
import { renderQrDataUrl } from './qrRender';

/** Huruf/angka tanpa karakter ambigu (tanpa 0/O/1/I). */
const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const STAMP_TOKEN_LENGTH = 6;
const STAMP_PREFIX = 'STP-';

export function newStampToken(): string {
  let token = '';
  for (let i = 0; i < STAMP_TOKEN_LENGTH; i++) {
    token += TOKEN_ALPHABET[Math.floor(Math.random() * TOKEN_ALPHABET.length)];
  }
  return `${STAMP_PREFIX}${token}`;
}

export function normalizeStampToken(raw: string): string {
  const value = raw.trim().toUpperCase();
  const match = value.match(/STP-?([A-Z0-9]{6})/);
  return match ? `${STAMP_PREFIX}${match[1]}` : value;
}

/** Membaca token dari QR: tautan `#stamp=STP-XXXXXX`, URL penuh, atau token mentah. */
export function readStampToken(raw: string): string | null {
  if (!raw) return null;
  const text = raw.trim();
  const hashMatch = text.match(/#stamp=([^&\s]+)/i);
  const candidate = hashMatch ? decodeURIComponent(hashMatch[1]) : text;
  const token = normalizeStampToken(candidate);
  return /^STP-[A-Z0-9]{6}$/.test(token) ? token : null;
}

export function stampCardUrl(token: string): string {
  const path = window.location.pathname.replace(/\/+$/, '');
  return `${window.location.origin}${path}/#stamp=${token}`;
}

export function stampQrPayload(token: string): string {
  return stampCardUrl(token);
}

export function todayStampKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysKey(days: number, from = new Date()): string {
  const date = new Date(from.getTime());
  date.setDate(date.getDate() + Math.max(1, days));
  return date.toISOString().slice(0, 10);
}

export function isStampExpired(card: StampCard, today = todayStampKey()): boolean {
  return Boolean(card.expiresAt) && card.expiresAt < today;
}

/**
 * Isi chat WhatsApp yang dikirim ke pelanggan setiap stempel bertambah.
 * Menyebut toko, progres stempel, hadiah, kode kartu, dan tautan kartu supaya
 * pelanggan bisa memastikan stempelnya tercatat (menjaga kepercayaan).
 */
export function stampWhatsAppMessage(settings: StoreSettings, card: StampCard): string {
  const store = settings.name?.trim() || 'toko kami';
  const name = card.name?.trim() || 'Kak';
  const goal = stampGoal(settings);
  const count = Math.max(0, Math.min(goal, Math.round(Number(card.stamps) || 0)));
  const reward = settings.stampReward?.trim() || 'hadiah';
  const lines = [
    `Halo ${name}, terima kasih sudah berbelanja di ${store}.`,
    `Kartu stempel Anda sekarang ${count}/${goal} stempel.`,
    count >= goal
      ? `Hadiah siap diambil: ${reward}. Tunjukkan chat ini di kasir.`
      : `Kurang ${goal - count} stempel lagi untuk ${reward}.`,
    `Kode kartu ${card.token} • berlaku sampai ${card.expiresAt}.`,
    settings.stampNote?.trim() ?? '',
    `Cek kartu: ${stampCardUrl(card.token)}`,
  ];
  return lines.filter(Boolean).join('\n');
}

export function stampGoal(settings: StoreSettings): number {
  return Math.max(1, Math.round(Number(settings.stampGoal) || 10));
}

export function stampProgress(card: StampCard, settings: StoreSettings): number {
  const goal = stampGoal(settings);
  return Math.max(0, Math.min(goal, Math.round(Number(card.stamps) || 0)));
}

export function stampIsFull(card: StampCard, settings: StoreSettings): boolean {
  return stampProgress(card, settings) >= stampGoal(settings);
}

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

/** Kartu stempel siap cetak (A4/kertas biasa, dilipat jadi kartu). */
export async function buildStampCardHtml(
  settings: StoreSettings,
  card: StampCard,
  options: { updated?: boolean } = {},
): Promise<string> {
  const goal = stampGoal(settings);
  const filled = stampProgress(card, settings);
  const slots = Array.from({ length: goal }, (_, index) => {
    const done = index < filled;
    return `<div class="slot ${done ? 'done' : ''}">${done ? '★' : index + 1}</div>`;
  }).join('');

  let qr = '';
  try {
    qr = await renderQrDataUrl(stampQrPayload(card.token), 420, { margin: 1, color1: '#111827' });
  } catch {
    qr = '';
  }

  const color1 = settings.stampColor1 || '#a84e1c';
  const color2 = settings.stampColor2 || '#f0b27a';

  return `<!doctype html><html lang="id"><head><meta charset="utf-8" />
<title>Kartu Stempel ${escapeHtml(card.token)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  /* Paksa browser mencetak warna & gradien; tanpa ini header kartu tercetak putih. */
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    color: #111827;
    margin: 0;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .card {
    width: 92mm; height: 62mm; border-radius: 6mm; overflow: hidden;
    border: 1.5px solid ${color1}; display: flex; flex-direction: column;
    page-break-inside: avoid;
  }
  .head {
    background: linear-gradient(135deg, ${color1}, ${color2});
    color: #fff; padding: 4mm 5mm 3mm;
  }
  .title { font-size: 3.6mm; font-weight: 800; letter-spacing: .02em; }
  .sub { font-size: 2.5mm; opacity: .92; margin-top: .8mm; }
  .body { display: flex; gap: 3mm; padding: 3mm 4mm; flex: 1; }
  .slots { flex: 1; display: grid; grid-template-columns: repeat(5, 1fr); gap: 1.6mm; align-content: start; }
  .slot {
    aspect-ratio: 1; border-radius: 50%; border: .35mm dashed rgba(17,24,39,.35);
    display: flex; align-items: center; justify-content: center;
    font-size: 2.4mm; color: rgba(17,24,39,.45); font-weight: 600;
  }
  .slot.done { background: ${color1}; border: .35mm solid ${color1}; color: #fff; font-size: 3mm; }
  .side { width: 20mm; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 1mm; }
  .side img { width: 19mm; height: 19mm; image-rendering: pixelated; }
  .token { font-family: ui-monospace, Menlo, monospace; font-size: 2.3mm; letter-spacing: .04em; }
  .who { padding: 0 4mm 3mm; font-size: 2.6mm; display: flex; justify-content: space-between; gap: 3mm; }
  .who strong { font-size: 3mm; }
  .foot { background: #f8fafc; border-top: .3mm solid rgba(17,24,39,.12); padding: 2mm 4mm; font-size: 2.2mm; color: #475569; }
  .note { max-width: 92mm; font-size: 2.6mm; color: #475569; margin-top: 3mm; }
</style></head><body>
  <div class="card">
    <div class="head">
      <div class="title">${escapeHtml(settings.stampTitle || 'Kartu Stempel')}</div>
      <div class="sub">${escapeHtml(settings.name)}${settings.phone ? ` • ${escapeHtml(settings.phone)}` : ''}</div>
    </div>
    <div class="body">
      <div class="slots">${slots}</div>
      <div class="side">
        ${qr ? `<img src="${qr}" alt="QR kartu" />` : ''}
        <span class="token">${escapeHtml(card.token)}</span>
      </div>
    </div>
    <div class="who">
      <span><strong>${escapeHtml(card.name || 'Pelanggan')}</strong><br />${escapeHtml(card.phone || '-')}</span>
      <span style="text-align:right">Berlaku s/d<br /><strong>${escapeHtml(formatDate(card.expiresAt))}</strong></span>
    </div>
    <div class="foot">
      ${filled}/${goal} stempel • Hadiah: ${escapeHtml(settings.stampReward || 'produk gratis')}
    </div>
  </div>
  <div class="note">${escapeHtml(settings.stampNote || 'Tunjukkan kartu ini saat membayar untuk menambah stempel.')}</div>
  ${options.updated ? '<div class="note">Kartu diperbarui — cetak ulang bila stempel bertambah.</div>' : ''}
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

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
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
    image.onerror = () => reject(new Error('QR kartu gagal dimuat.'));
    image.src = src;
  });
}

/**
 * Menyusun gambar kartu stempel (PNG) yang sama dengan kartu di layar:
 * gradien warna toko, judul, bintang stempel, QR, nama pelanggan, dan hadiah.
 */
export async function renderStampCardDataUrl(
  settings: StoreSettings,
  card: StampCard,
): Promise<string> {
  const goal = stampGoal(settings);
  const filled = stampProgress(card, settings);
  const color1 = settings.stampColor1 || '#a84e1c';
  const color2 = settings.stampColor2 || '#f0b27a';
  const qrSrc = await renderQrDataUrl(stampQrPayload(card.token), 480, {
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

  // Latar kartu: gradien toko dengan sudut membulat.
  const gradient = ctx.createLinearGradient(M, M, right, bottom);
  gradient.addColorStop(0, color1);
  gradient.addColorStop(1, color2);
  roundRectPath(ctx, M, M, cardW, cardH, 44);
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 42);
  const title = fitText(ctx, settings.stampTitle || 'Kartu Stempel', 560);
  ctx.fillText(title, M + PAD, M + 78);

  ctx.textAlign = 'right';
  ctx.globalAlpha = 0.9;
  ctx.font = font(600, 22);
  ctx.fillText(fitText(ctx, settings.name || '', 340), right - PAD, M + 74);
  ctx.globalAlpha = 1;

  // Kisi stempel.
  const qrSize = 190;
  const bodyTop = M + 136;
  const slotW = cardW - PAD * 2 - qrSize - 40;
  const slotH = 300;
  const cols = Math.min(5, Math.max(2, goal));
  const rows = Math.ceil(goal / cols);
  const gap = 14;
  const cell = Math.min(
    (slotW - gap * (cols - 1)) / cols,
    (slotH - gap * (rows - 1)) / rows,
  );
  const gridH = cell * rows + gap * (rows - 1);
  const gridX = M + PAD;
  const gridY = bodyTop + (slotH - gridH) / 2;

  for (let index = 0; index < goal; index += 1) {
    const done = index < filled;
    const col = index % cols;
    const row = Math.floor(index / cols);
    const cx = gridX + col * (cell + gap) + cell / 2;
    const cy = gridY + row * (cell + gap) + cell / 2;
    const radius = cell / 2 - 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    if (done) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.fillStyle = color1;
      ctx.font = font(700, Math.round(cell * 0.44));
      ctx.textAlign = 'center';
      ctx.fillText('★', cx, cy + cell * 0.15);
    } else {
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = font(600, Math.round(cell * 0.3));
      ctx.textAlign = 'center';
      ctx.fillText(String(index + 1), cx, cy + cell * 0.1);
    }
  }

  // QR kartu + token.
  const qrX = right - PAD - qrSize;
  roundRectPath(ctx, qrX, bodyTop, qrSize, qrSize, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  const inset = 12;
  ctx.drawImage(qrImage, qrX + inset, bodyTop + inset, qrSize - inset * 2, qrSize - inset * 2);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '600 20px ui-monospace, Menlo, Consolas, monospace';
  ctx.fillText(card.token, qrX + qrSize / 2, bodyTop + qrSize + 32);

  // Pelanggan & masa berlaku.
  const whoY = M + 500;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 28);
  ctx.fillText(fitText(ctx, card.name || 'Pelanggan', 520), M + PAD, whoY);
  ctx.globalAlpha = 0.85;
  ctx.font = font(500, 20);
  ctx.fillText(fitText(ctx, card.phone || '-', 520), M + PAD, whoY + 34);
  ctx.globalAlpha = 1;

  ctx.textAlign = 'right';
  ctx.globalAlpha = 0.85;
  ctx.font = font(500, 18);
  ctx.fillText('Berlaku s/d', right - PAD, whoY - 4);
  ctx.globalAlpha = 1;
  ctx.font = font(700, 24);
  ctx.fillText(formatDate(card.expiresAt), right - PAD, whoY + 28);

  // Pita bawah: progres & hadiah.
  const footH = 58;
  const footY = bottom - 38 - footH;
  roundRectPath(ctx, M + PAD, footY, cardW - PAD * 2, footH, 16);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = font(600, 21);
  const footText = `${filled}/${goal} stempel • Hadiah: ${settings.stampReward || 'produk gratis'}`;
  ctx.fillText(fitText(ctx, footText, cardW - PAD * 2 - 40), M + PAD + 20, footY + 37);

  return canvas.toDataURL('image/png');
}

/** Cetak kartu lewat iframe tersembunyi (sama seperti struk termal). */
export async function printStampCard(settings: StoreSettings, card: StampCard): Promise<void> {
  const html = await buildStampCardHtml(settings, card, { updated: true });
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
