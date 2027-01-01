/**
 * Cetak struk thermal langsung dari browser. Ukuran kertas mengikuti pilihan
 * kasir (37–112 mm dan A4); struk ditulis dengan huruf monospace agar rapi di
 * printer thermal maupun printer desktop.
 */
import type { SplitInvoice, StoreSettings, Transaction } from '../types';
import type { DynamicQris } from './qris';
import { formatDateTime, rupiah } from './format';
import { ORDER_STATUS_LABEL, ORDER_TYPE_LABEL, marketplaceNameOf } from './orders';
import { qrOptionsFromSettings, renderQrDataUrl } from './qrRender';
import { paymentLabel } from './payment';
import { notifyEvent } from './notify';
import { printerGuidance } from './printer';
import { RENTAL_PAYMENT_LABEL, elapsedLabel, rentalCategory, rentalUnitLabel } from './rental';
import { stampQrPayload } from './stamp';
import { formatLineQty } from './units';

export type PaperSize = 37 | 44 | 57 | 58 | 80 | 100 | 112 | 210;

export const PAPER_SIZES: { value: PaperSize; label: string; note: string }[] = [
  { value: 58, label: '58 mm', note: 'Default thermal' },
  { value: 80, label: '80 mm', note: 'Thermal kasir' },
  { value: 112, label: '112 mm', note: 'Thermal lebar' },
  { value: 37, label: '37 mm', note: 'Struk mini' },
  { value: 44, label: '44 mm', note: 'Struk mini' },
  { value: 57, label: '57 mm', note: 'Thermal lama' },
  { value: 100, label: '100 mm', note: 'Thermal sedang' },
  { value: 210, label: 'A4', note: 'Printer desktop' },
];

export type ReceiptTemplate = 'classic' | 'minimal' | 'modern';

export const RECEIPT_TEMPLATES: { value: ReceiptTemplate; label: string; note: string }[] = [
  { value: 'classic', label: 'Klasik', note: 'Garis putus-putus dan huruf monospace, gaya struk thermal umumnya.' },
  { value: 'minimal', label: 'Minimalis', note: 'Tanpa garis pemisah, lebih hemat kertas.' },
  { value: 'modern', label: 'Modern', note: 'Kepala berwarna aksen dengan baris total disorot.' },
];

export const DEFAULT_RECEIPT_ACCENT = '#111827';

/** Hanya terima hex 6 digit; nilai lain memakai warna struk default (gelap). */
export function receiptAccentOf(settings: StoreSettings): string {
  return /^#[0-9a-f]{6}$/i.test(settings.receiptAccent ?? '')
    ? (settings.receiptAccent as string)
    : DEFAULT_RECEIPT_ACCENT;
}

export function receiptTemplateOf(settings: StoreSettings): ReceiptTemplate {
  const value = settings.receiptTemplate;
  return value === 'minimal' || value === 'modern' ? value : 'classic';
}

/** Info WiFi yang dicetak di struk; null bila switch mati atau SSID kosong. */
export function receiptWifiDetails(
  settings: StoreSettings,
): { ssid: string; username: string; password: string } | null {
  if (!settings.wifiEnabled) return null;
  const ssid = (settings.wifiSsid ?? '').trim();
  if (!ssid) return null;
  return {
    ssid,
    username: (settings.wifiUsername ?? '').trim(),
    password: settings.wifiPassword ?? '',
  };
}

/** Baris sosial media kustom yang dicetak di struk; kosong bila switch mati. */
export function receiptSocialLines(settings: StoreSettings): string[] {
  if (!settings.socialEnabled) return [];
  return (settings.socialText ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8);
}

/** Nama website toko untuk kepala struk dan watermark. */
export function receiptWebsite(settings: StoreSettings): string {
  return (settings.website ?? '').trim();
}

/** Struk dianggap lunas bila pembayaran berhasil (termasuk pelunasan rental). */
export function receiptIsPaid(tx: Transaction): boolean {
  const rental = tx.rentalInfo;
  if (rental) return rental.duePaid >= Math.max(0, rental.total - rental.downPayment);
  return tx.paymentStatus !== 'unpaid';
}

/**
 * Watermark transparan berulang (logo, nama toko, website) di belakang isi
 * struk. Sama seperti gambar struk yang dibagikan, polanya diulang banyak
 * kali dan dimiringkan agar menutup seluruh panjang struk.
 */
function watermarkBlock(settings: StoreSettings): string {
  const name = (settings.name ?? '').trim();
  const website = receiptWebsite(settings);
  if (!settings.qrisLogo && !name && !website) return '';
  const tile = `<div class="receipt-watermark-inner">${
    settings.qrisLogo
      ? `<img class="receipt-watermark-logo" src="${escapeHtml(settings.qrisLogo)}" alt="" />`
      : ''
  }${name ? `<div class="receipt-watermark-name">${escapeHtml(name)}</div>` : ''}${
    website ? `<div class="receipt-watermark-site">${escapeHtml(website)}</div>` : ''
  }</div>`;
  // 2 kolom x 20 baris; bagian yang keluar dari tinggi struk dipotong CSS.
  const tiles = Array.from({ length: 40 }, () => tile).join('');
  return `<div class="receipt-watermark" aria-hidden="true"><div class="receipt-watermark-tiles">${tiles}</div></div>`;
}

/** Label biru muda penanda pesanan dari marketplace. */
function marketplaceBadgeBlock(tx: Transaction): string {
  const name = marketplaceNameOf(tx);
  if (!name) return '';
  return `<div class="center"><span class="marketplace-badge">MARKETPLACE &bull; ${escapeHtml(
    name.toUpperCase(),
  )}</span></div>`;
}

/** Stempel LUNAS hijau hanya untuk transaksi yang pembayarannya berhasil. */
function paidStampBlock(tx: Transaction): string {
  if (!receiptIsPaid(tx)) return '';
  const paidAt = tx.paidAt || tx.createdAt;
  return `\n  <div class="stamp-wrap"><div class="paid-stamp"><span class="paid-stamp-main">LUNAS</span><span class="paid-stamp-date">${escapeHtml(
    formatDateTime(paidAt),
  )}</span></div></div>`;
}

/** Blok WiFi dan sosial media untuk struk thermal. */
function receiptInfoBlock(settings: StoreSettings): string {
  const wifi = receiptWifiDetails(settings);
  const social = receiptSocialLines(settings);
  if (!wifi && !social.length) return '';
  const parts: string[] = [];
  if (wifi) {
    parts.push(`
  <div class="center info-block">
    <div class="info-title">WIFI</div>
    ${row('SSID', wifi.ssid)}
    ${wifi.username ? row('Username', wifi.username) : ''}
    ${wifi.password ? row('Password', wifi.password) : ''}
  </div>`);
  }
  if (social.length) {
    parts.push(`
  <div class="center info-block">
    <div class="info-title">SOSIAL MEDIA</div>
    ${social.map((line) => `<div class="social-line">${escapeHtml(line)}</div>`).join('')}
  </div>`);
  }
  return `\n  <hr class="rule" />${parts.join('')}`;
}

/**
 * Tepi bawah bergerigi (zigzag) seperti struk thermal yang baru dipotong mesin
 * printer kasir. Digambar sebagai deretan gigi segitiga selebar kertas.
 */
function serrationRule(accent: string): string {
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='6' viewBox='0 0 24 6'>" +
    `<path d='M0 0 L2 6 L4 0 L6 6 L8 0 L10 6 L12 0 L14 6 L16 0 L18 6 L20 0 L22 6 L24 0 Z' fill='${accent}'/>` +
    '</svg>';
  return `
  .receipt-serration {
    height: 2.4mm;
    width: calc(100% + 3mm);
    margin: 2.5mm -1.5mm 0;
    background-image: url("data:image/svg+xml,${encodeURIComponent(svg)}");
    background-repeat: repeat-x;
    background-position: center bottom;
    background-size: 9.6mm 2.4mm;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }`;
}

/** CSS tambahan sesuai template & warna aksen struk yang dipilih kasir. */
function receiptStyle(template: ReceiptTemplate, accent: string): string {
  const rule =
    template === 'minimal'
      ? 'border: 0; margin: 1.1mm 0;'
      : `border: 0; border-top: 1px ${template === 'modern' ? 'solid' : 'dashed'} ${accent}; margin: 1.6mm 0;`;
  const total =
    template === 'modern'
      ? `background: ${accent}; color: #fff; border: 0; padding: 1mm 1.4mm; border-radius: 1.2mm;`
      : template === 'minimal'
        ? 'border: 0; color: #000; padding-top: 0.6mm;'
        : `border-top: 1px dashed ${accent}; color: ${accent}; padding-top: 1mm;`;
  return `
  .doc-title { text-align: center; font-weight: 700; }
  body[data-template='minimal'] .doc-title { font-size: 0.94em; letter-spacing: 0.18em; }
  body[data-template='modern'] .doc-title { color: ${accent}; letter-spacing: 0.12em; }
  body[data-template='modern'] .head-band {
    background: ${accent};
    color: #fff;
    padding: 2.4mm 2mm;
    border-radius: 2mm;
    margin-bottom: 1.5mm;
  }
  body[data-template='modern'] .head-band .tiny { color: rgba(255, 255, 255, 0.88); }
  body[data-template='modern'] .head-band .logo img {
    background: #fff;
    padding: 1mm;
    border-radius: 1.5mm;
    filter: none;
  }
  .store { color: ${template === 'modern' ? '#fff' : accent}; }
  .rule { ${rule} }
  .row.total { ${total} }
  body { position: relative; }
  .receipt-content { position: relative; z-index: 1; }
  .receipt-watermark {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .receipt-watermark-tiles {
    position: absolute;
    left: -35%;
    top: -30%;
    width: 170%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: space-around;
    justify-items: center;
    gap: 4mm 2mm;
    transform: rotate(-30deg);
  }
  .receipt-watermark-inner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8mm;
    max-width: 100%;
    text-align: center;
    color: ${accent};
    opacity: 0.12;
  }
  .receipt-watermark-logo {
    width: 14mm;
    height: 14mm;
    object-fit: contain;
    /* Logo watermark tetap berwarna, mengikuti warna asli logo toko. */
    filter: none;
  }
  .receipt-watermark-name {
    font-size: 1.35em;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: 0.04em;
    word-break: break-word;
  }
  .receipt-watermark-site {
    font-size: 0.8em;
    font-weight: 700;
    word-break: break-word;
  }
  .marketplace-badge {
    display: inline-block;
    margin: 0 0 1.6mm;
    padding: 0.8mm 2.4mm;
    border-radius: 999px;
    background: #bae6fd;
    border: 1px solid #7dd3fc;
    color: #075985;
    font-weight: 800;
    font-size: 0.86em;
    letter-spacing: 0.04em;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  ${serrationRule(accent)}
  .stamp-wrap { margin: 2mm 0 0.6mm; text-align: right; }
  .paid-stamp {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 0.3mm;
    padding: 1.1mm 3mm 1.3mm;
    border: 2.2px solid #15803d;
    outline: 0.8px solid #15803d;
    outline-offset: 1px;
    border-radius: 1.6mm;
    color: #15803d;
    opacity: 0.86;
    transform: rotate(-8deg);
  }
  .paid-stamp-main {
    font-size: 1.7em;
    font-weight: 800;
    letter-spacing: 0.22em;
    line-height: 1.1;
    padding-left: 0.22em;
  }
  .paid-stamp-date {
    font-size: 0.72em;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  `;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Logo toko yang diunggah di Pengaturan ikut tampil di kepala struk. */
function logoBlock(settings: StoreSettings): string {
  if (!settings.qrisLogo) return '';
  return `<div class="logo"><img src="${escapeHtml(settings.qrisLogo)}" alt="Logo ${escapeHtml(
    settings.name,
  )}" /></div>`;
}

function row(label: string, value: string, strong = false): string {
  return `<div class="row${strong ? ' strong' : ''}"><span>${escapeHtml(label)}</span><span>${escapeHtml(
    value,
  )}</span></div>`;
}

export function paperContentWidth(width: PaperSize): number {
  return width === 210 ? 190 : Math.max(28, width - 4);
}

export async function buildThermalHtml(
  settings: StoreSettings,
  tx: Transaction,
  width: PaperSize,
): Promise<string> {
  const narrow = width <= 58;
  const font = width <= 44 ? 7.5 : width <= 58 ? 8.6 : width <= 80 ? 10 : 11.5;
  const contentWidth = paperContentWidth(width);
  const pageSize = width === 210 ? 'A4' : `${width}mm auto`;
  const accent = receiptAccentOf(settings);
  const template = receiptTemplateOf(settings);

  let qr = '';
  if (tx.qrisPayload) {
    try {
      const dataUrl = await renderQrDataUrl(tx.qrisPayload, 420, {
        ...qrOptionsFromSettings(settings),
        margin: 1,
      });
      qr = `<div class="qr"><img src="${dataUrl}" alt="QRIS" /><div class="tiny">QRIS • nominal terkunci</div></div>`;
    } catch {
      qr = '';
    }
  }

  // QR kedua: kartu stempel pelanggan berisi jumlah stempel terkini.
  let stampQr = '';
  if (tx.stampToken) {
    try {
      const dataUrl = await renderQrDataUrl(stampQrPayload(tx.stampToken), 420, {
        margin: 1,
        color1: '#111827',
      });
      const goal = tx.stampGoal ?? 10;
      stampQr = `<div class="qr"><img src="${dataUrl}" alt="Kartu stempel" /><div class="tiny">Kartu stempel • ${tx.stampCount ?? 0}/${goal}${
        tx.stampReward ? ` • ${escapeHtml(tx.stampReward)}` : ''
      }</div><div class="tiny">${escapeHtml(tx.stampToken)}</div></div>`;
    } catch {
      stampQr = '';
    }
  }

  const rental = tx.rentalInfo;
  const rentalItemLines = rental
    ? (() => {
        const cat = rentalCategory(rental.category);
        const unitLabel = rentalUnitLabel(rental.kind);
        const rentalFnbItems = rental.fnbItems ?? [];
        const fnbLines = rentalFnbItems.length
          ? rentalFnbItems
              .map(
                (item) =>
                  `<div class="item"><div class="item-name">${formatLineQty(item)} ${escapeHtml(item.name)}</div><div class="item-price">${escapeHtml(
                    rupiah(item.price * item.qty),
                  )}</div></div>`,
              )
              .join('')
          : '<div class="tiny muted">Tidak ada pesanan F&amp;B.</div>';
        return `
  <div class="doc-title"><strong>RINCIAN SEWA</strong></div>
  ${row('Unit', rental.unitName)}
  ${row('Jenis', `${cat.label} • ${rental.kind === 'lodging' ? 'Per malam' : 'Per jam'}`)}
  ${row('Mulai', formatDateTime(rental.startedAt))}
  ${row('Selesai', formatDateTime(rental.finishedAt))}
  ${row('Durasi', elapsedLabel(rental.elapsedMs))}
  ${row('Rencana', `${rental.plannedUnits} ${unitLabel}`)}
  ${row('Sewa', `${rental.billedUnits} ${unitLabel} × ${rupiah(rental.rate)}`)}
  ${row('Biaya sewa', rupiah(rental.rentCost), true)}
  ${row('Aturan bayar', RENTAL_PAYMENT_LABEL[rental.paymentRule])}
  <hr class="rule" />
  <div class="doc-title"><strong>F&amp;B</strong></div>
  ${fnbLines}
  ${row('Subtotal F&B', rupiah(rental.fnbTotal))}`;
      })()
    : '';

  const rentalTotalLines = rental
    ? [
        row('Total tagihan', rupiah(rental.total)),
        ...(rental.downPayment > 0 ? [row('Uang muka', `-${rupiah(rental.downPayment)}`)] : []),
        `<div class="row total"><span>SISA BAYAR</span><span>${escapeHtml(
          rupiah(Math.max(0, rental.total - rental.downPayment)),
        )}</span></div>`,
      ].join('')
    : '';

  const rentalPaymentLines = rental
    ? [
        row('Metode pelunasan', paymentLabel(rental.method)),
        row('Dibayar saat check-out', rupiah(rental.duePaid), true),
        row('Status', rental.duePaid >= Math.max(0, rental.total - rental.downPayment) ? 'LUNAS' : 'BELUM LUNAS'),
      ].join('')
    : '';

  const itemLines = rental
    ? rentalItemLines
    : tx.items
        .map((item) => {
          const addOns = item.addOns?.length ? ` <span class="tiny">(${escapeHtml(item.addOns.join(', '))})</span>` : '';
          const name = escapeHtml(item.name);
          const note = `${addOns}${item.digital ? ' <span class="tiny">(digital)</span>' : ''}`;
          return `<div class="item"><div class="item-name">${formatLineQty(item)} ${name}${note}</div><div class="item-price">${escapeHtml(
            rupiah(item.price * item.qty),
          )}</div></div>`;
        })
        .join('');

  const metaLines = [
    row('No. Pesanan', tx.orderNo),
    row('Waktu', formatDateTime(tx.createdAt)),
    row('Kasir', tx.cashier || settings.cashier || '-'),
  ];
  if (tx.customer) metaLines.push(row('Pelanggan', tx.customer));
  if (tx.orderType) metaLines.push(row('Jenis', ORDER_TYPE_LABEL[tx.orderType]));
  if (tx.queueNo) metaLines.push(row('No. Antrean', tx.queueNo));
  if (tx.tableNo) metaLines.push(row('No. Meja', tx.tableNo));
  if (tx.schedule) metaLines.push(row('Jadwal', formatDateTime(tx.schedule)));
  if (tx.resi) metaLines.push(row('No. Resi', tx.resi));
  if (tx.shippingLink)
    metaLines.push(
      `<div class="ship-link"><span>Link Pengiriman</span><div>${escapeHtml(tx.shippingLink)}</div></div>`,
    );

  const totalLines = rental
    ? rentalTotalLines
    : (() => {
        const lines = [row('Subtotal', rupiah(tx.subtotal))];
        if (tx.discount > 0) lines.push(row('Diskon', `-${rupiah(tx.discount)}`));
        if (tx.tax > 0) lines.push(row(`Pajak ${tx.taxPercent}%`, rupiah(tx.tax)));
        if ((tx.tip ?? 0) > 0) lines.push(row('Tip', rupiah(tx.tip ?? 0)));
        if ((tx.shipping ?? 0) > 0) lines.push(row('Ongkir', rupiah(tx.shipping ?? 0)));
        lines.push(
          `<div class="row total"><span>TOTAL</span><span>${escapeHtml(rupiah(tx.total))}</span></div>`,
        );
        return lines.join('');
      })();

  const paymentLines = rental
    ? rentalPaymentLines
    : tx.payments?.length
      ? tx.payments
          .map((part) =>
            row(
              `${part.label} (${paymentLabel(part.method)})`,
              rupiah(part.amount),
            ),
          )
          .join('')
      : [
          row('Metode', paymentLabel(tx.method)),
          tx.method === 'cash' ? row('Diterima', rupiah(tx.paid)) : '',
          tx.method === 'cash' ? row('Kembalian', rupiah(tx.change)) : '',
        ].join('');

  const digital = tx.items.some((item) => item.digital);

  const website = receiptWebsite(settings);
  const headLines = `
    ${logoBlock(settings)}
    <div class="store">${escapeHtml(settings.name)}</div>
    ${settings.tagline ? `<div>${escapeHtml(settings.tagline)}</div>` : ''}
    ${settings.address ? `<div class="tiny">${escapeHtml(settings.address)}</div>` : ''}
    ${settings.phone ? `<div class="tiny">${escapeHtml(settings.phone)}</div>` : ''}
    ${website ? `<div class="tiny">${escapeHtml(website)}</div>` : ''}`;
  const header =
    template === 'modern'
      ? `<div class="head-band">${headLines}</div>`
      : `<div class="center">${headLines}</div>`;

  return `<!doctype html>
<html lang="id"><head><meta charset="utf-8" /><title>Struk ${escapeHtml(tx.orderNo)}</title>
<style>
  @page { size: ${pageSize}; margin: 0; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body {
    width: ${contentWidth}mm;
    padding: 2mm 1.5mm 0;
    font-family: "Courier New", "JetBrains Mono", ui-monospace, monospace;
    font-size: ${font}px;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
  }
  .center { text-align: center; }
  .store { font-size: ${narrow ? 1.3 : 1.6}em; font-weight: 700; letter-spacing: ${narrow ? 0 : 0.4}px; }
  .muted { color: #333; }
  .tiny { font-size: 0.82em; }
  .logo { margin-bottom: 1mm; }
  .logo img {
    max-width: ${narrow ? '18mm' : '26mm'};
    max-height: ${narrow ? '13mm' : '18mm'};
    object-fit: contain;
    filter: grayscale(1) contrast(1.1);
  }
  .row { display: flex; justify-content: space-between; gap: 2mm; }
  .row span:last-child { text-align: right; }
  .ship-link { margin-top: 0.4mm; }
  .ship-link > div { word-break: break-all; }
  .row.strong { font-weight: 700; }
  .row.total {
    font-size: ${narrow ? 1.15 : 1.35}em;
    font-weight: 700;
    margin-top: 1mm;
    padding-top: 1mm;
    border-top: 1px dashed #000;
  }
  .rule { border: 0; border-top: 1px dashed #000; margin: 1.6mm 0; }
  .item { display: flex; justify-content: space-between; gap: 2mm; margin-bottom: 0.6mm; }
  .item-name { flex: 1; word-break: break-word; }
  .item-price { white-space: nowrap; }
  .qr { text-align: center; margin-top: 2mm; }
  .qr img { width: ${narrow ? '82%' : '58%'}; max-width: 46mm; image-rendering: pixelated; }
  .foot { margin-top: 2.5mm; text-align: center; }
  .info-block { margin-top: 1.8mm; }
  .info-title { font-weight: 700; letter-spacing: 0.08em; margin-bottom: 0.6mm; }
  .info-block .row { text-align: left; }
  .social-line { word-break: break-word; }
  ${receiptStyle(template, accent)}
</style></head>
<body data-template="${template}">
  ${watermarkBlock(settings)}
  <div class="receipt-content">
  ${header}
  <hr class="rule" />
  <div class="doc-title">${rental ? 'STRUK CHECK-OUT RENTAL' : 'STRUK PEMBAYARAN'}</div>
  ${marketplaceBadgeBlock(tx)}
  <hr class="rule" />
  ${metaLines.join('')}
  <hr class="rule" />
  ${itemLines}
  <hr class="rule" />
  ${totalLines}
  <hr class="rule" />
  ${paymentLines}
  ${
    tx.platformName || (tx.platformFee ?? 0) > 0
      ? `<hr class="rule" />${tx.platformName ? row('Marketplace', tx.platformName) : ''}${
          (tx.platformFee ?? 0) > 0 ? row('Biaya platform', rupiah(tx.platformFee ?? 0)) : ''
        }`
      : ''
  }
  ${paidStampBlock(tx)}
  ${rental ? '' : `<div class="row"><span>Status pesanan</span><span>${escapeHtml(
    ORDER_STATUS_LABEL[tx.orderStatus ?? 'queued'],
  )}</span></div>`}
  ${tx.note ? `<div class="center tiny"><strong>Catatan:</strong> ${escapeHtml(tx.note)}</div>` : ''}
  ${qr}
  ${stampQr}
  ${digital ? '<div class="center tiny">Produk digital tanpa pengiriman fisik — akses dikirim kasir.</div>' : ''}
  ${receiptInfoBlock(settings)}
  <hr class="rule" />
  <div class="foot">
    <div>${escapeHtml(settings.footerNote)}</div>
    ${settings.footerText ? `<div class="tiny">${escapeHtml(settings.footerText)}</div>` : ''}
    <div class="tiny">Struk dicetak dari Kasir Pro Gen Z • ${escapeHtml(width === 210 ? 'A4' : `${width} mm`)}</div>
  </div>
  <div class="receipt-serration" aria-hidden="true"></div>
  </div>
</body></html>`;
}

/**
 * Struk satu bagian split bill (invoice pecahan): nominal dan metode bagian itu
 * saja, tetap merujuk ke nomor tagihan induk.
 */
export async function buildSplitReceiptHtml(
  settings: StoreSettings,
  tx: Transaction,
  part: SplitInvoice,
  width: PaperSize,
): Promise<string> {
  const narrow = width <= 58;
  const font = width <= 44 ? 7.5 : width <= 58 ? 8.6 : width <= 80 ? 10 : 11.5;
  const contentWidth = paperContentWidth(width);
  const pageSize = width === 210 ? 'A4' : `${width}mm auto`;
  const parts = tx.splitInvoices ?? [];
  const index = Math.max(0, parts.findIndex((entry) => entry.orderNo === part.orderNo));
  const position = parts.length ? `${index + 1} dari ${parts.length}` : '1 dari 1';
  const accent = receiptAccentOf(settings);
  const template = receiptTemplateOf(settings);
  const website = receiptWebsite(settings);
  const headLines = `
    ${logoBlock(settings)}
    <div class="store">${escapeHtml(settings.name)}</div>
    ${settings.address ? `<div class="tiny">${escapeHtml(settings.address)}</div>` : ''}
    ${settings.phone ? `<div class="tiny">${escapeHtml(settings.phone)}</div>` : ''}
    ${website ? `<div class="tiny">${escapeHtml(website)}</div>` : ''}`;
  const header =
    template === 'modern'
      ? `<div class="head-band">${headLines}</div>`
      : `<div class="center">${headLines}</div>`;

  return `<!doctype html>
<html lang="id"><head><meta charset="utf-8" /><title>Struk ${escapeHtml(part.orderNo)}</title>
<style>
  @page { size: ${pageSize}; margin: 0; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body {
    width: ${contentWidth}mm;
    padding: 2mm 1.5mm 0;
    font-family: "Courier New", "JetBrains Mono", ui-monospace, monospace;
    font-size: ${font}px;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
  }
  .center { text-align: center; }
  .store { font-size: ${narrow ? 1.3 : 1.6}em; font-weight: 700; }
  .tiny { font-size: 0.82em; }
  .logo { margin-bottom: 1mm; }
  .logo img {
    max-width: ${narrow ? '18mm' : '26mm'};
    max-height: ${narrow ? '13mm' : '18mm'};
    object-fit: contain;
    filter: grayscale(1) contrast(1.1);
  }
  .row { display: flex; justify-content: space-between; gap: 2mm; }
  .row span:last-child { text-align: right; }
  .row.total {
    font-size: ${narrow ? 1.15 : 1.35}em;
    font-weight: 700;
    margin-top: 1mm;
    padding-top: 1mm;
    border-top: 1px dashed #000;
  }
  .rule { border: 0; border-top: 1px dashed #000; margin: 1.6mm 0; }
  .foot { margin-top: 2.5mm; text-align: center; }
  .info-block { margin-top: 1.8mm; }
  .info-title { font-weight: 700; letter-spacing: 0.08em; margin-bottom: 0.6mm; }
  .info-block .row { text-align: left; }
  .social-line { word-break: break-word; }
  ${receiptStyle(template, accent)}
</style></head>
<body data-template="${template}">
  ${watermarkBlock(settings)}
  <div class="receipt-content">
  ${header}
  <hr class="rule" />
  <div class="doc-title"><strong>STRUK BAGIAN ${position}</strong></div>
  ${marketplaceBadgeBlock(tx)}
  <hr class="rule" />
  ${row('No. Invoice', part.orderNo)}
  ${row('Tagihan induk', tx.orderNo)}
  ${row('Waktu', formatDateTime(tx.createdAt))}
  ${row('Kasir', tx.cashier || settings.cashier || '-')}
  ${tx.customer ? row('Pelanggan', tx.customer) : ''}
  ${row('Bagian', part.label)}
  ${row('Metode', paymentLabel(part.method))}
  <hr class="rule" />
  <div class="row total"><span>JUMLAH</span><span>${escapeHtml(rupiah(part.amount))}</span></div>
  ${paidStampBlock(tx)}
  ${receiptInfoBlock(settings)}
  <hr class="rule" />
  <div class="foot">
    <div class="tiny">Bagian dari tagihan ${escapeHtml(tx.orderNo)} sebesar ${escapeHtml(rupiah(tx.total))}.</div>
    ${settings.footerNote ? `<div>${escapeHtml(settings.footerNote)}</div>` : ''}
    <div class="tiny">Kasir Pro Gen Z • ${escapeHtml(width === 210 ? 'A4' : `${width} mm`)}</div>
  </div>
  <div class="receipt-serration" aria-hidden="true"></div>
  </div>
</body></html>`;
}

/** Buka dialog cetak browser untuk dokumen struk apa pun. */
async function printHtml(html: string): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('title', 'Struk thermal');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.opacity = '0';
  frame.style.pointerEvents = 'none';
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error('Browser menolak dokumen cetak. Coba buka aplikasi di tab yang sama.');
  }
  doc.open();
  doc.write(html);
  doc.close();

  await new Promise((resolve) => window.setTimeout(resolve, 320));

  // Logo struk berupa data URL; tunggu gambarnya siap supaya tidak hilang di cetakan.
  await Promise.all(
    Array.from(doc.images ?? []).map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
          window.setTimeout(resolve, 1200);
        }),
    ),
  );

  const win = frame.contentWindow;
  if (!win) {
    frame.remove();
    throw new Error('Jendela cetak tidak tersedia di browser ini.');
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    win.addEventListener('afterprint', finish, { once: true });
    try {
      win.focus();
      win.print();
    } catch {
      finish();
      return;
    }
    window.setTimeout(finish, 2200);
  });

  window.setTimeout(() => frame.remove(), 1000);
}

/** Tampilkan petunjuk koneksi (WiFi/Bluetooth/USB) saat dialog cetak dibuka. */
function announcePrintGuidance(settings: StoreSettings, width: PaperSize): void {
  const paperLabel = width === 210 ? 'A4' : `${width} mm`;
  const guidance = printerGuidance(settings.printerConnection, paperLabel);
  notifyEvent({
    title: guidance.title,
    message: guidance.message,
    tone: guidance.tone,
    motion: 'idle',
    tag: 'print-guidance',
    voice: false,
  });
}

/** Cetak struk transaksi biasa. */
export async function printThermal(
  settings: StoreSettings,
  tx: Transaction,
  width: PaperSize,
): Promise<void> {
  announcePrintGuidance(settings, width);
  return printHtml(await buildThermalHtml(settings, tx, width));
}

/** Cetak struk satu bagian split bill. */
export async function printSplitReceipt(
  settings: StoreSettings,
  tx: Transaction,
  part: SplitInvoice,
  width: PaperSize,
): Promise<void> {
  announcePrintGuidance(settings, width);
  return printHtml(await buildSplitReceiptHtml(settings, tx, part, width));
}

/** Struk thermal QRIS dinamis: QR besar, nominal, tip, dan total. */
export async function buildQrisReceiptHtml(
  settings: StoreSettings,
  data: DynamicQris,
  width: PaperSize,
): Promise<string> {
  const narrow = width <= 58;
  const font = width <= 44 ? 7.5 : width <= 58 ? 8.6 : width <= 80 ? 10 : 11.5;
  const contentWidth = paperContentWidth(width);
  const pageSize = width === 210 ? 'A4' : `${width}mm auto`;
  const accent = receiptAccentOf(settings);
  const template = receiptTemplateOf(settings);
  const website = receiptWebsite(settings);

  let qr = '';
  try {
    const dataUrl = await renderQrDataUrl(data.payload, 640, {
      ...qrOptionsFromSettings(settings),
      margin: 4,
    });
    qr = `<div class="qr"><img src="${dataUrl}" alt="QRIS" /><div class="tiny">QRIS • nominal terkunci</div></div>`;
  } catch {
    qr = '';
  }

  const totalLines = [
    row('Nominal', rupiah(data.amount)),
    ...(data.tipAmount > 0
      ? [
          row(
            settings.qrisTipTags ? 'Tip (tag 55 & 56)' : 'Tip / biaya admin',
            rupiah(data.tipAmount),
          ),
        ]
      : []),
    `<div class="row total"><span>TOTAL</span><span>${escapeHtml(rupiah(data.total))}</span></div>`,
  ].join('');

  const headLines = `
    ${logoBlock(settings)}
    <div class="store">${escapeHtml(settings.name)}</div>
    ${settings.tagline ? `<div>${escapeHtml(settings.tagline)}</div>` : ''}
    ${settings.address ? `<div class="tiny">${escapeHtml(settings.address)}</div>` : ''}
    ${settings.phone ? `<div class="tiny">${escapeHtml(settings.phone)}</div>` : ''}
    ${website ? `<div class="tiny">${escapeHtml(website)}</div>` : ''}`;
  const header =
    template === 'modern'
      ? `<div class="head-band">${headLines}</div>`
      : `<div class="center">${headLines}</div>`;

  return `<!doctype html>
<html lang="id"><head><meta charset="utf-8" /><title>QRIS ${escapeHtml(rupiah(data.total))}</title>
<style>
  @page { size: ${pageSize}; margin: 0; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body {
    width: ${contentWidth}mm;
    padding: 2mm 1.5mm 0;
    font-family: "Courier New", "JetBrains Mono", ui-monospace, monospace;
    font-size: ${font}px;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
  }
  .center { text-align: center; }
  .store { font-size: ${narrow ? 1.3 : 1.6}em; font-weight: 700; letter-spacing: ${narrow ? 0 : 0.4}px; }
  .muted { color: #333; }
  .tiny { font-size: 0.82em; }
  .logo { margin-bottom: 1mm; }
  .logo img {
    max-width: ${narrow ? '18mm' : '26mm'};
    max-height: ${narrow ? '13mm' : '18mm'};
    object-fit: contain;
    filter: grayscale(1) contrast(1.1);
  }
  .row { display: flex; justify-content: space-between; gap: 2mm; }
  .row span:last-child { text-align: right; }
  .ship-link { margin-top: 0.4mm; }
  .ship-link > div { word-break: break-all; }
  .row.strong { font-weight: 700; }
  .row.total {
    font-size: ${narrow ? 1.15 : 1.35}em;
    font-weight: 700;
    margin-top: 1mm;
    padding-top: 1mm;
    border-top: 1px dashed #000;
  }
  .rule { border: 0; border-top: 1px dashed #000; margin: 1.6mm 0; }
  .qr { text-align: center; margin-top: 2mm; }
  .qr img { width: ${narrow ? '88%' : '64%'}; max-width: 48mm; image-rendering: pixelated; }
  .foot { margin-top: 2.5mm; text-align: center; }
  .info-block { margin-top: 1.8mm; }
  .info-title { font-weight: 700; letter-spacing: 0.08em; margin-bottom: 0.6mm; }
  .info-block .row { text-align: left; }
  .social-line { word-break: break-word; }
  ${receiptStyle(template, accent)}
</style></head>
<body data-template="${template}">
  ${watermarkBlock(settings)}
  <div class="receipt-content">
  ${header}
  <hr class="rule" />
  <div class="doc-title">STRUK QRIS</div>
  <hr class="rule" />
  ${row('Waktu', formatDateTime(new Date().toISOString()))}
  ${row('Kasir', settings.cashier || '-')}
  ${data.info.nmid ? row('NMID', data.info.nmid) : ''}
  <hr class="rule" />
  ${totalLines}
  <hr class="rule" />
  ${qr}
  <div class="center tiny">Nominal sudah terkunci pada QR. Periksa notifikasi pembayaran masuk sebelum konfirmasi.</div>
  ${receiptInfoBlock(settings)}
  <hr class="rule" />
  <div class="foot">
    <div>${escapeHtml(settings.footerNote ?? '')}</div>
    ${settings.footerText ? `<div class="tiny">${escapeHtml(settings.footerText)}</div>` : ''}
    <div class="tiny">Struk dicetak dari Kasir Pro Gen Z • ${escapeHtml(width === 210 ? 'A4' : `${width} mm`)}</div>
  </div>
  <div class="receipt-serration" aria-hidden="true"></div>
  </div>
</body></html>`;
}

/** Cetak struk QRIS dinamis ke printer thermal (bukan PDF). */
export async function printQrisReceipt(
  settings: StoreSettings,
  data: DynamicQris,
  width: PaperSize = 58,
): Promise<void> {
  announcePrintGuidance(settings, width);
  return printHtml(await buildQrisReceiptHtml(settings, data, width));
}
