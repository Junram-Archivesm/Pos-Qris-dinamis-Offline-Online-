import type { StoreSettings, Transaction } from '../types';
import { formatDateTime, formatPercent, rupiah } from './format';
import { ORDER_TYPE_LABEL, marketplaceNameOf } from './orders';
import { DEFAULT_QRIS_LOGO, qrOptionsFromSettings, renderQrDataUrl } from './qrRender';
import { paymentLabel } from './payment';
import {
  receiptAccentOf,
  receiptIsPaid,
  receiptSocialLines,
  receiptTemplateOf,
  receiptWebsite,
  receiptWifiDetails,
} from './thermal';

const W = 1080;
const PAD = 64;
const NAVY = '#0f172a';
const MUTED = '#64748b';

function font(weight: number, size: number): string {
  return `${weight} ${size}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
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

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  words.forEach((word) => {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  });
  if (current) lines.push(current);
  return lines;
}

/** Pecah teks panjang tanpa spasi (mis. URL) agar muat dalam lebar tertentu. */
function breakText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const char of text) {
    const candidate = current + char;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = char;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gambar gagal dimuat.'));
    img.src = src;
  });
}

export function buildCaption(settings: StoreSettings, tx: Transaction, unpaid = false): string {
  const lines: string[] = [];
  lines.push(`${unpaid ? 'TAGIHAN' : 'PEMBAYARAN BERHASIL'} — ${settings.name.toUpperCase()}`);
  lines.push(`No. Pesanan: ${tx.orderNo}`);
  lines.push(`Waktu: ${formatDateTime(tx.createdAt)}`);
  lines.push('');
  lines.push(`${unpaid ? 'Total tagihan' : 'Total dibayar'}: ${rupiah(tx.total)}`);
  lines.push(
    `Metode: ${
      tx.method === 'qris' ? 'QRIS (scan & bayar)' : tx.method === 'transfer' ? 'Transfer bank' : 'Tunai'
    }`,
  );
  if (tx.method === 'cash' && !unpaid) {
    lines.push(`Uang diterima: ${rupiah(tx.paid)}`);
    lines.push(`Kembalian: ${rupiah(tx.change)}`);
  }
  if (tx.customer) lines.push(`Pelanggan: ${tx.customer}`);
  if (tx.note) lines.push(`Catatan: ${tx.note}`);
  if (tx.orderType)
    lines.push(`Jenis pesanan: ${ORDER_TYPE_LABEL[tx.orderType]}`);
  if (tx.queueNo) lines.push(`Nomor antrean: ${tx.queueNo}`);
  if (tx.tableNo) lines.push(`Nomor meja: ${tx.tableNo}`);
  if (tx.resi) lines.push(`Nomor resi: ${tx.resi}`);
  if (tx.shippingLink) lines.push(`Link pengiriman: ${tx.shippingLink}`);
  if (tx.schedule) lines.push(`Jadwal antar: ${formatDateTime(tx.schedule)}`);
  if ((tx.shipping ?? 0) > 0) lines.push(`Ongkir: ${rupiah(tx.shipping ?? 0)}`);
  if (tx.platformName) lines.push(`Marketplace: ${tx.platformName}`);
  if ((tx.platformFee ?? 0) > 0)
    lines.push(`Biaya platform (pengurang laba): ${rupiah(tx.platformFee ?? 0)}`);
  lines.push('');
  lines.push('Rincian pesanan:');
  tx.items.forEach((item) => {
    const addOns = item.addOns?.length ? ` (${item.addOns.join(', ')})` : '';
    lines.push(`- ${item.qty} x ${item.name}${addOns} = ${rupiah(item.price * item.qty)}`);
  });
  if (tx.discount > 0) lines.push(`- Diskon: -${rupiah(tx.discount)}`);
  if (tx.tax > 0) lines.push(`- Pajak (${tx.taxPercent}%): ${rupiah(tx.tax)}`);
  if ((tx.tip ?? 0) > 0)
    lines.push(`- Tip${tx.tipPercent ? ` (${formatPercent(tx.tipPercent)}%)` : ''}: ${rupiah(tx.tip ?? 0)}`);
  lines.push('');
  if (tx.giveawayUrl) {
    lines.push('🎊🎁 HADIAH PELANGGAN SETIA');
    if (tx.giveawayMessage) lines.push(tx.giveawayMessage);
    lines.push(
      unpaid
        ? '🔒 Tautan hadiah terbuka setelah pembayaran berhasil.'
        : `Klaim hadiah: ${tx.giveawayUrl}`,
    );
    lines.push('');
  }
  const wifi = receiptWifiDetails(settings);
  const social = receiptSocialLines(settings);
  if (wifi) {
    lines.push('');
    lines.push('WiFi');
    lines.push(`SSID: ${wifi.ssid}`);
    if (wifi.username) lines.push(`Username: ${wifi.username}`);
    if (wifi.password) lines.push(`Password: ${wifi.password}`);
  }
  if (social.length) {
    lines.push('');
    lines.push('Sosial Media');
    social.forEach((line) => lines.push(line));
  }
  lines.push('');
  lines.push(unpaid ? 'Status: BELUM DIBAYAR' : 'Status: LUNAS');
  if (unpaid) {
    // Tagihan belum lunas: jangan pakai ucapan terima kasih, tetapi minta bayar dulu.
    lines.push('Segera lakukan pembayaran, lalu konfirmasi pembayaran ke kasir.');
    lines.push(`Kasir: ${tx.cashier || settings.cashier || '-'}`);
    lines.push(`Konfirmasi pembayaran: ${settings.name} • WhatsApp ${settings.phone}`);
  } else {
    lines.push(settings.footerNote);
    lines.push(`${settings.name} • ${settings.phone}`);
  }
  return lines.join('\n');
}

/** Draws a shareable receipt card (QRIS image + transaction caption) as PNG data URL. */
export async function buildReceiptImage(
  settings: StoreSettings,
  tx: Transaction,
  includeQr = true,
  unpaid = false,
): Promise<string> {
  // Gambar struk mengikuti Template struk dan warna aksen dari Pengaturan.
  const template = receiptTemplateOf(settings);
  const accent = receiptAccentOf(settings);
  const isModern = template === 'modern';
  const isMinimal = template === 'minimal';

  const qrPayload = tx.qrisPayload;
  const qrImage =
    includeQr && qrPayload
      ? await loadImage(
          await renderQrDataUrl(qrPayload, 520, {
            ...qrOptionsFromSettings(settings),
            margin: 2,
          }),
        )
      : null;

  // Logo toko: pakai logo unggahan di Pengaturan (QRIS), atau logo bawaan
  // Kasir Pro bila belum ada unggahan — sama seperti QRIS, navbar, dan Settings.
  const logoSrc = settings.qrisLogo || DEFAULT_QRIS_LOGO;
  let logo: HTMLImageElement | null = null;
  if (logoSrc) {
    try {
      logo = await loadImage(logoSrc);
    } catch {
      logo = null;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = 3400;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');
  /** Garis pemisah: putus-putus (Klasik), tanpa garis (Minimalis), garis penuh (Modern). */
  const drawRule = (y: number) => {
    if (isMinimal) return;
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = isModern ? 2 : 1.5;
    ctx.setLineDash(isModern ? [] : [8, 7]);
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(W - PAD, y);
    ctx.stroke();
    ctx.restore();
  };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.textBaseline = 'alphabetic';

  // Header: Modern memakai pita warna aksen, Minimalis putih bersih,
  // Klasik tetap gelap netral dengan garis putus-putus warna aksen.
  if (isModern) {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 190);
  } else if (isMinimal) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, 190);
  } else {
    const headerGradient = ctx.createLinearGradient(0, 0, W, 190);
    headerGradient.addColorStop(0, '#0b1220');
    headerGradient.addColorStop(1, '#1e293b');
    ctx.fillStyle = headerGradient;
    ctx.fillRect(0, 0, W, 190);
  }

  const logoBox = 58;
  if (logo) {
    // Logo dipotong mengikuti kotak membulat, lalu diberi garis putih tipis
    // agar tetap terlihat di latar gelap.
    ctx.save();
    roundRectPath(ctx, PAD, 54, logoBox, logoBox, 16);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(PAD, 54, logoBox, logoBox);
    const scale = Math.max(logoBox / logo.width, logoBox / logo.height);
    const drawW = logo.width * scale;
    const drawH = logo.height * scale;
    ctx.drawImage(
      logo,
      PAD + (logoBox - drawW) / 2,
      54 + (logoBox - drawH) / 2,
      drawW,
      drawH,
    );
    ctx.restore();
    roundRectPath(ctx, PAD, 54, logoBox, logoBox, 16);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    roundRect(ctx, PAD, 54, logoBox, logoBox, 16, '#2563eb');
    ctx.fillStyle = '#ffffff';
    ctx.font = font(800, 30);
    ctx.textAlign = 'center';
    ctx.fillText(settings.name.trim().charAt(0).toUpperCase() || 'K', PAD + logoBox / 2 - 1, 95);
  }

  ctx.textAlign = 'left';
  ctx.font = font(800, 32);
  ctx.fillStyle = isMinimal ? accent : '#ffffff';
  ctx.fillText(settings.name, PAD + 76, 86);

  ctx.font = font(500, 17);
  ctx.fillStyle = isMinimal ? MUTED : 'rgba(255,255,255,0.62)';
  ctx.fillText(settings.tagline || settings.address, PAD + 76, 114);

  ctx.textAlign = 'right';
  ctx.font = font(700, 15);
  ctx.fillStyle = isMinimal ? MUTED : 'rgba(255,255,255,0.6)';
  ctx.fillText(unpaid ? 'TAGIHAN' : 'STRUK PEMBAYARAN', W - PAD, 68);
  ctx.font = font(600, 17);
  ctx.fillStyle = isMinimal ? accent : '#ffffff';
  ctx.fillText(tx.orderNo, W - PAD, 100);

  // Label biru muda penanda pesanan dari marketplace (jenis pesanan online + platform).
  const marketplaceName = marketplaceNameOf(tx);
  if (marketplaceName) {
    const badgeText = `MARKETPLACE • ${marketplaceName.toUpperCase()}`;
    ctx.font = font(800, 14);
    const badgeW = Math.min(W - PAD * 2, ctx.measureText(badgeText).width + 32);
    const badgeX = W - PAD - badgeW;
    const badgeY = 134;
    roundRect(ctx, badgeX, badgeY, badgeW, 36, 18, '#bae6fd');
    ctx.save();
    roundRectPath(ctx, badgeX, badgeY, badgeW, 36, 18);
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#075985';
    ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + 18.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // Status
  if (unpaid) {
    ctx.beginPath();
    ctx.arc(PAD + 28, 254, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.beginPath();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.moveTo(PAD + 28, 240);
    ctx.lineTo(PAD + 28, 256);
    ctx.lineTo(PAD + 39, 262);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(PAD + 28, 254, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#dcfce7';
    ctx.fill();
    ctx.beginPath();
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(PAD + 16, 254);
    ctx.lineTo(PAD + 25, 264);
    ctx.lineTo(PAD + 41, 244);
    ctx.stroke();
  }

  ctx.textAlign = 'left';
  ctx.font = font(800, 32);
  ctx.fillStyle = NAVY;
  ctx.fillText(unpaid ? 'Menunggu Pembayaran' : 'Pembayaran Berhasil', PAD + 74, 252);

  ctx.font = font(500, 17);
  ctx.fillStyle = MUTED;
  ctx.fillText(
    `${formatDateTime(tx.createdAt)} • ${paymentLabel(tx.method)}${tx.cashier ? ` • Kasir ${tx.cashier}` : ''}`,
    PAD + 74,
    284,
  );

  // Amount card: Modern disorot warna aksen, Minimalis polos, Klasik abu-abu lembut.
  if (!isMinimal) {
    roundRect(ctx, PAD, 326, W - PAD * 2, 152, 20, isModern ? accent : '#f1f5f9');
  }
  ctx.font = font(700, 15);
  ctx.fillStyle = isModern ? 'rgba(255,255,255,0.8)' : MUTED;
  ctx.fillText(unpaid ? 'TOTAL TAGIHAN' : 'TOTAL DIBAYAR', PAD + 32, 370);
  ctx.font = font(800, 54);
  ctx.fillStyle = isModern ? '#ffffff' : isMinimal ? NAVY : accent;
  ctx.fillText(rupiah(tx.total), PAD + 32, 438);

  roundRect(ctx, W - PAD - 168, 346, 136, 42, 21, unpaid ? '#fef3c7' : '#dcfce7');
  ctx.textAlign = 'center';
  ctx.font = font(800, 16);
  ctx.fillStyle = unpaid ? '#b45309' : '#047857';
  ctx.fillText(unpaid ? 'BELUM DIBAYAR' : 'LUNAS', W - PAD - 100, 373);
  ctx.textAlign = 'left';

  let y = 326 + 152 + 52;

  // QRIS card
  let qrBox: { x: number; y: number; size: number } | null = null;
  if (qrImage) {
    const boxH = 640;
    roundRect(ctx, PAD, y, W - PAD * 2, boxH, 24, '#ffffff');
    if (!isMinimal) {
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      if (!isModern) ctx.setLineDash([8, 7]);
      ctx.beginPath();
      ctx.rect(PAD, y, W - PAD * 2, boxH);
      ctx.stroke();
      ctx.restore();
    }

    const qrSize = 440;
    const qrX = (W - qrSize) / 2;
    qrBox = { x: qrX, y: y + 56, size: qrSize };
    ctx.drawImage(qrImage, qrX, y + 56, qrSize, qrSize);

    ctx.textAlign = 'center';
    ctx.font = font(700, 19);
    ctx.fillStyle = NAVY;
    ctx.fillText('QRIS DINAMIS • NOMINAL TERKUNCI', W / 2, y + 56 + qrSize + 46);
    ctx.font = font(500, 16);
    ctx.fillStyle = MUTED;
    ctx.fillText('Scan untuk memverifikasi pembayaran di aplikasi bank/e-wallet', W / 2, y + 56 + qrSize + 74);
    ctx.textAlign = 'left';
    y += boxH + 44;
  }

  // Details
  const rows: [string, string][] = [
    ['No. Pesanan', tx.orderNo],
    ['Metode Pembayaran', paymentLabel(tx.method)],
    ['Jumlah Item', `${tx.items.reduce((sum, item) => sum + item.qty, 0)} item`],
  ];
  if (tx.customer) rows.push(['Pelanggan', tx.customer]);
  if (tx.orderType) rows.push(['Jenis Pesanan', ORDER_TYPE_LABEL[tx.orderType]]);
  if (tx.queueNo) rows.push(['Nomor Antrean', tx.queueNo]);
  if (tx.tableNo) rows.push(['Nomor Meja', tx.tableNo]);
  if (tx.resi) rows.push(['Nomor Resi', tx.resi]);
  if (tx.shippingLink) rows.push(['Link Pengiriman', tx.shippingLink]);
  if (tx.schedule) rows.push(['Jadwal Antar', formatDateTime(tx.schedule)]);
  if ((tx.shipping ?? 0) > 0) rows.push(['Ongkir', rupiah(tx.shipping ?? 0)]);
  if (tx.platformName) rows.push(['Marketplace', tx.platformName]);
  if ((tx.platformFee ?? 0) > 0) rows.push(['Biaya Platform', rupiah(tx.platformFee ?? 0)]);
  if ((tx.tip ?? 0) > 0)
    rows.push([
      `Tip${tx.tipPercent ? ` merchant (${formatPercent(tx.tipPercent)}%)` : ' (opsional)'}`,
      rupiah(tx.tip ?? 0),
    ]);
  if (tx.method === 'cash' && !unpaid) {
    rows.push(['Uang Diterima', rupiah(tx.paid)]);
    rows.push(['Kembalian', rupiah(tx.change)]);
  }

  rows.forEach(([label, value], index) => {
    ctx.font = font(500, 17);
    const labelW = ctx.measureText(label).width;
    ctx.font = font(700, 17);
    const maxValueW = Math.max(140, W - PAD * 2 - labelW - 28);
    const valueLines =
      ctx.measureText(value).width <= maxValueW ? [value] : breakText(ctx, value, maxValueW);
    ctx.font = font(500, 17);
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText(label, PAD, y + 26);
    ctx.fillStyle = NAVY;
    ctx.textAlign = 'right';
    valueLines.forEach((line, lineIndex) => {
      ctx.font = lineIndex === 0 ? font(700, 17) : font(600, 15);
      ctx.fillText(line, W - PAD, y + 26 + lineIndex * 22);
    });
    ctx.textAlign = 'left';
    const extra = (valueLines.length - 1) * 24;
    if (index < rows.length - 1) drawRule(y + 42 + extra);
    y += 46 + extra;
  });

  if (tx.note) {
    y += 14;
    ctx.font = font(800, 15);
    ctx.fillStyle = isMinimal ? MUTED : accent;
    ctx.fillText('CATATAN PELANGGAN', PAD, y);
    y += 26;
    ctx.font = font(500, 17);
    ctx.fillStyle = NAVY;
    wrapText(ctx, tx.note, W - PAD * 2)
      .slice(0, 4)
      .forEach((line) => {
        ctx.fillText(line, PAD, y);
        y += 24;
      });
  }

  y += 36;
  ctx.font = font(800, 15);
  ctx.fillStyle = isMinimal ? MUTED : accent;
  ctx.fillText('RINCIAN PESANAN', PAD, y);
  y += 30;

  const shown = tx.items.slice(0, 6);
  shown.forEach((item) => {
    ctx.font = font(600, 18);
    ctx.fillStyle = NAVY;
    ctx.textAlign = 'left';
    const fullName = item.addOns?.length ? `${item.name} (${item.addOns.join(', ')})` : item.name;
    const name = fullName.length > 38 ? `${fullName.slice(0, 37)}…` : fullName;
    ctx.fillText(name, PAD, y);
    ctx.font = font(500, 17);
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'right';
    ctx.fillText(`${item.qty} x ${rupiah(item.price)}`, W - PAD - 150, y);
    ctx.font = font(700, 18);
    ctx.fillStyle = NAVY;
    ctx.fillText(rupiah(item.price * item.qty), W - PAD, y);
    ctx.textAlign = 'left';
    y += 40;
  });
  if (tx.items.length > shown.length) {
    ctx.font = font(500, 16);
    ctx.fillStyle = MUTED;
    ctx.fillText(`+ ${tx.items.length - shown.length} item lainnya`, PAD, y);
    y += 36;
  }

  if (tx.discount > 0) {
    ctx.font = font(500, 17);
    ctx.fillStyle = MUTED;
    ctx.fillText('Diskon', PAD, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#059669';
    ctx.fillText(`-${rupiah(tx.discount)}`, W - PAD, y);
    ctx.textAlign = 'left';
    y += 34;
  }
  if (tx.tax > 0) {
    ctx.font = font(500, 17);
    ctx.fillStyle = MUTED;
    ctx.fillText(`Pajak (${tx.taxPercent}%)`, PAD, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = NAVY;
    ctx.fillText(rupiah(tx.tax), W - PAD, y);
    ctx.textAlign = 'left';
    y += 34;
  }
  if ((tx.tip ?? 0) > 0) {
    ctx.font = font(500, 17);
    ctx.fillStyle = MUTED;
    ctx.fillText(
      tx.tipPercent ? `Tip merchant (${formatPercent(tx.tipPercent)}%)` : 'Tip',
      PAD,
      y,
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = NAVY;
    ctx.fillText(rupiah(tx.tip ?? 0), W - PAD, y);
    ctx.textAlign = 'left';
    y += 34;
  }

  // Giveaway (opsional)
  if (tx.giveawayUrl) {
    y += 26;
    const boxH = 208;
    roundRect(ctx, PAD, y, W - PAD * 2, boxH, 24, '#ecfdf5');
    ctx.textAlign = 'left';
    ctx.font = font(800, 15);
    ctx.fillStyle = '#047857';
    ctx.fillText('🎊🎁 HADIAH PELANGGAN SETIA', PAD + 28, y + 40);

    ctx.font = font(500, 15);
    ctx.fillStyle = '#065f46';
    const messageLines = wrapText(
      ctx,
      tx.giveawayMessage || 'Klaim hadiah Anda melalui tautan resmi di bawah ini.',
      W - PAD * 2 - 56,
    ).slice(0, 3);
    let lineY = y + 70;
    messageLines.forEach((line) => {
      ctx.fillText(line, PAD + 28, lineY);
      lineY += 23;
    });

    ctx.font = font(700, 16);
    ctx.fillStyle = '#047857';
    const url = tx.giveawayUrl.replace(/^https?:\/\//i, '');
    const urlText = `🔗 ${url.length > 62 ? `${url.slice(0, 61)}…` : url}`;
    if (unpaid) {
      // Tautan hadiah diburamkan sampai pembayaran berhasil.
      ctx.save();
      ctx.filter = 'blur(7px)';
      ctx.fillText(urlText, PAD + 28, y + boxH - 26);
      ctx.restore();
      ctx.font = font(600, 13);
      ctx.fillStyle = '#047857';
      ctx.textAlign = 'right';
      ctx.fillText('Tautan terbuka setelah pembayaran', W - PAD - 28, y + boxH - 26);
      ctx.textAlign = 'left';
    } else {
      ctx.fillText(urlText, PAD + 28, y + boxH - 26);
    }
    y += boxH + 32;
  }

  // Info WiFi & sosial media kustom (opsional) di atas footer.
  const wifi = receiptWifiDetails(settings);
  const social = receiptSocialLines(settings);
  if (wifi || social.length) {
    y += 22;
    drawRule(y);
    y += 34;
    ctx.textAlign = 'center';
    if (wifi) {
      ctx.font = font(800, 15);
      ctx.fillStyle = isMinimal ? MUTED : accent;
      ctx.fillText('WIFI', W / 2, y);
      y += 24;
      const lines = [`SSID: ${wifi.ssid}`];
      if (wifi.username) lines.push(`Username: ${wifi.username}`);
      if (wifi.password) lines.push(`Password: ${wifi.password}`);
      ctx.font = font(500, 16);
      ctx.fillStyle = NAVY;
      lines.forEach((line) => {
        ctx.fillText(line, W / 2, y);
        y += 22;
      });
      y += 6;
    }
    if (social.length) {
      ctx.font = font(800, 15);
      ctx.fillStyle = isMinimal ? MUTED : accent;
      ctx.fillText('SOSIAL MEDIA', W / 2, y);
      y += 24;
      ctx.font = font(500, 16);
      ctx.fillStyle = NAVY;
      social.forEach((line) => {
        const short = line.length > 64 ? `${line.slice(0, 63)}…` : line;
        ctx.fillText(short, W / 2, y);
        y += 22;
      });
    }
    ctx.textAlign = 'left';
  }

  // Footer
  y += 26;
  drawRule(y);
  y += 38;

  ctx.textAlign = 'center';
  if (unpaid) {
    // Tagihan belum lunas: tampilkan permintaan pembayaran, bukan ucapan terima kasih.
    ctx.font = font(600, 17);
    ctx.fillStyle = NAVY;
    ctx.fillText('Segera lakukan pembayaran,', W / 2, y);
    y += 26;
    ctx.fillText('lalu konfirmasi pembayaran ke kasir', W / 2, y);
    y += 30;
    ctx.font = font(600, 15);
    ctx.fillText(`Kasir: ${tx.cashier || settings.cashier || '-'}`, W / 2, y);
    y += 24;
    ctx.font = font(500, 15);
    ctx.fillStyle = MUTED;
    ctx.fillText(`${settings.name} • WhatsApp ${settings.phone}`, W / 2, y);
    y += 26;
  } else {
    ctx.font = font(600, 17);
    ctx.fillStyle = NAVY;
    ctx.fillText(settings.footerNote, W / 2, y);
    y += 28;
    ctx.font = font(500, 15);
    ctx.fillStyle = MUTED;
    ctx.fillText(`${settings.address} • ${settings.phone}`, W / 2, y);
    y += 26;
  }
  ctx.fillText('Dokumen ini dibuat otomatis oleh Kasir Pro Gen Z POS', W / 2, y);
  ctx.textAlign = 'left';

  const used = Math.min(canvas.height, Math.ceil(y + 56));
  const out = document.createElement('canvas');
  out.width = W;
  out.height = used;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('Canvas tidak tersedia.');
  octx.fillStyle = '#ffffff';
  octx.fillRect(0, 0, W, used);
  octx.drawImage(canvas, 0, 0, W, used, 0, 0, W, used);

  // Watermark transparan berulang di seluruh struk: logo toko, nama toko, dan
  // website. Sama seperti struk thermal, gambar struk yang dibagikan memuatnya.
  // Pola diulang rapat (banyak) dengan kemiringan -30° agar menutup seluruh isi.
  const wmName = (settings.name ?? '').trim();
  const wmSite = receiptWebsite(settings);
  if (logo || wmName || wmSite) {
    const wmLogoDim = 200;
    const gap = 20;
    let nameSize = 80;
    if (wmName) {
      octx.font = font(800, nameSize);
      while (nameSize > 44 && octx.measureText(wmName.toUpperCase()).width > 820) {
        nameSize -= 4;
        octx.font = font(800, nameSize);
      }
    }
    let siteSize = 38;
    if (wmSite) {
      octx.font = font(700, siteSize);
      while (siteSize > 26 && octx.measureText(wmSite).width > 820) {
        siteSize -= 2;
        octx.font = font(700, siteSize);
      }
    }
    const totalH =
      (logo ? wmLogoDim : 0) +
      (wmName ? nameSize + (logo ? gap : 0) : 0) +
      (wmSite ? siteSize + (logo || wmName ? gap : 0) : 0);
    let nameWidth = 0;
    if (wmName) {
      octx.font = font(800, nameSize);
      nameWidth = octx.measureText(wmName.toUpperCase()).width;
    }
    let siteWidth = 0;
    if (wmSite) {
      octx.font = font(700, siteSize);
      siteWidth = octx.measureText(wmSite).width;
    }
    const contentW = Math.max(logo ? wmLogoDim : 0, nameWidth, siteWidth);
    const tileW = Math.max(contentW, 420) + 190;
    const tileH = totalH + 190;

    octx.save();
    octx.globalAlpha = 0.12;
    octx.translate(W / 2, used / 2);
    octx.rotate((-30 * Math.PI) / 180);
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    // Watermark berwarna mengikuti warna aksen struk (bukan hitam abu-abu).
    octx.fillStyle = accent;
    const radius = Math.hypot(W, used) / 2 + tileH;
    let rowIndex = 0;
    for (let ty = -radius; ty <= radius; ty += tileH) {
      const offsetX = rowIndex % 2 === 0 ? 0 : tileW / 2;
      for (let tx = -radius - offsetX; tx <= radius; tx += tileW) {
        let cursor = ty - totalH / 2;
        if (logo) {
          const scale = Math.min(wmLogoDim / logo.width, wmLogoDim / logo.height);
          const drawW = logo.width * scale;
          const drawH = logo.height * scale;
          // Logo watermark tetap berwarna (tanpa filter grayscale).
          octx.drawImage(
            logo,
            tx - drawW / 2,
            cursor + (wmLogoDim - drawH) / 2,
            drawW,
            drawH,
          );
          cursor += wmLogoDim + gap;
        }
        if (wmName) {
          octx.font = font(800, nameSize);
          octx.fillText(wmName.toUpperCase(), tx, cursor + nameSize / 2);
          cursor += nameSize + gap;
        }
        if (wmSite) {
          octx.font = font(700, siteSize);
          octx.fillText(wmSite, tx, cursor + siteSize / 2);
        }
      }
      rowIndex += 1;
    }
    octx.restore();
  }

  // Stempel LUNAS hijau miring seperti stempel pada struk thermal, hanya untuk
  // transaksi yang pembayarannya berhasil.
  if (!unpaid && receiptIsPaid(tx)) {
    const paidAt = tx.paidAt || tx.createdAt;
    const stampW = 320;
    const stampH = 148;
    const cx = W - PAD - 170;
    // Di bagian bawah struk agar tidak menutupi QR yang harus tetap bisa dipindai.
    const cy = Math.max(560, used - 150);
    octx.save();
    octx.translate(cx, cy);
    octx.rotate((-8 * Math.PI) / 180);
    octx.globalAlpha = 0.86;
    octx.strokeStyle = '#15803d';
    // Bingkai ganda karet stempel: garis tebal + garis tipis di luar.
    roundRectPath(octx, -stampW / 2, -stampH / 2, stampW, stampH, 18);
    octx.lineWidth = 5;
    octx.stroke();
    roundRectPath(octx, -stampW / 2 - 8, -stampH / 2 - 8, stampW + 16, stampH + 16, 22);
    octx.lineWidth = 2;
    octx.stroke();
    // Tulisan LUNAS dengan jarak huruf lebar, seperti stempel thermal.
    octx.fillStyle = '#15803d';
    octx.textAlign = 'left';
    octx.textBaseline = 'middle';
    octx.font = font(800, 62);
    const letters = 'LUNAS'.split('');
    const spacing = 16;
    const totalW =
      letters.reduce((sum, letter) => sum + octx.measureText(letter).width, 0) +
      spacing * (letters.length - 1);
    let cursor = -totalW / 2;
    letters.forEach((letter) => {
      octx.fillText(letter, cursor, -16);
      cursor += octx.measureText(letter).width + spacing;
    });
    octx.textAlign = 'center';
    octx.font = font(700, 22);
    octx.fillText(formatDateTime(paidAt), 0, 42);
    octx.restore();
  }

  // QR tetap tajam di atas watermark agar mudah dipindai.
  if (qrImage && qrBox) {
    octx.drawImage(qrImage, qrBox.x, qrBox.y, qrBox.size, qrBox.size);
  }

  // Scalloped edge di bagian bawah: tepi bergelombang membulat seperti struk
  // thermal yang baru saja dipotong mesin printer kasir. Bagian bawah dibiarkan
  // transparan di antara lengkungan agar bentuk kertas terlihat jelas.
  const scallopR = 18;
  const scallopStep = scallopR * 2;
  const edged = document.createElement('canvas');
  edged.width = W;
  edged.height = used + scallopR;
  const ectx = edged.getContext('2d');
  if (!ectx) throw new Error('Canvas tidak tersedia.');
  ectx.drawImage(out, 0, 0);
  ectx.fillStyle = '#ffffff';
  // Sambungan lurus tipis agar tidak ada celah transparan di garis potong.
  ectx.fillRect(0, used - 1, W, 2);
  for (let cx = scallopStep / 2; cx - scallopR < W; cx += scallopStep) {
    ectx.beginPath();
    ectx.arc(cx, used, scallopR, 0, Math.PI);
    ectx.closePath();
    ectx.fill();
  }

  return edged.toDataURL('image/png');
}
