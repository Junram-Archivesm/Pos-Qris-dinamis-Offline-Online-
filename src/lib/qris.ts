/**
 * QRIS / EMVCo QR utilities.
 *
 * A static QRIS payload is a TLV (tag–length–value) string. To turn it into a
 * dynamic QR with a fixed amount we replace tag 01 (point of initiation) with
 * 12, insert tag 54 (transaction amount) and recompute tag 63 (CRC-16/CCITT
 * FALSE). That is exactly what the functions below do.
 */

export type TLV = { tag: string; value: string };

export type QrisInfo = {
  merchantName: string;
  city: string;
  postalCode: string;
  nmid: string;
  merchantId: string;
  acquirer: string;
  mcc: string;
  currency: string;
  country: string;
  pointOfInitiation: string;
  isDynamic: boolean;
  amount: string | null;
  crc: string;
};

export function tlv(tag: string, value: string): string {
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

export function parseTLV(payload: string): TLV[] {
  const out: TLV[] = [];
  let i = 0;
  while (i + 4 <= payload.length) {
    const tag = payload.slice(i, i + 2);
    const lenRaw = payload.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenRaw)) break;
    const len = Number(lenRaw);
    const value = payload.slice(i + 4, i + 4 + len);
    if (value.length !== len) break;
    out.push({ tag, value });
    i += 4 + len;
  }
  return out;
}

/** CRC-16/CCITT-FALSE — polynomial 0x1021, init 0xFFFF. */
export function crc16(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function cleanPayload(raw: string): string {
  if (typeof raw !== 'string') return '';
  // Only remove line breaks / tabs and outer padding. Spaces inside TLV values
  // (merchant names, cities) are part of the signed payload — stripping them
  // would break the length prefixes and the CRC.
  return raw.replace(/[\r\n\t]+/g, '').trim();
}

/** Removes the 4 CRC characters but keeps the `6304` header. */
export function stripCrc(payload: string): string {
  return cleanPayload(payload).slice(0, -4);
}

export function validateQris(raw: string): { ok: boolean; message: string } {
  const payload = cleanPayload(raw);
  if (payload.length < 20) {
    return { ok: false, message: 'Payload terlalu pendek untuk menjadi QRIS yang valid.' };
  }
  if (!payload.startsWith('000201')) {
    return { ok: false, message: 'Bukan QRIS: tag 00 harus bernilai 01 (payload format indicator).' };
  }
  const tags = parseTLV(payload);
  const last = tags[tags.length - 1];
  if (!last || last.tag !== '63' || !/^[0-9A-Fa-f]{4}$/.test(last.value)) {
    return { ok: false, message: 'Tag CRC (63) tidak ditemukan di akhir payload.' };
  }
  const consumed = tags.reduce((sum, tag) => sum + 4 + tag.value.length, 0);
  if (consumed !== payload.length) {
    return { ok: false, message: 'Struktur TLV tidak lengkap. Pastikan seluruh payload QRIS tersalin.' };
  }
  const body = payload.slice(0, -4);
  const expected = crc16(body);
  if (expected !== last.value.toUpperCase()) {
    return {
      ok: false,
      message: `CRC tidak cocok (payload: ${last.value.toUpperCase()}, seharusnya: ${expected}). Gambar mungkin terpotong.`,
    };
  }
  if (!tags.some((t) => t.tag === '59')) {
    return { ok: false, message: 'Nama merchant (tag 59) tidak ditemukan.' };
  }
  return { ok: true, message: 'QRIS valid dan siap digunakan.' };
}

function subValue(tags: TLV[], tag: string, subTag: string): string {
  const parent = tags.find((t) => t.tag === tag);
  if (!parent) return '';
  return parseTLV(parent.value).find((t) => t.tag === subTag)?.value ?? '';
}

export function readQrisInfo(raw: string): QrisInfo {
  const payload = cleanPayload(raw);
  const tags = parseTLV(payload);
  const get = (tag: string) => tags.find((t) => t.tag === tag)?.value ?? '';
  return {
    merchantName: get('59'),
    city: get('60'),
    postalCode: get('61'),
    nmid: subValue(tags, '51', '02'),
    merchantId: subValue(tags, '51', '01'),
    acquirer: get('52'),
    mcc: get('52'),
    currency: get('53'),
    country: get('58'),
    pointOfInitiation: get('01'),
    isDynamic: get('01') === '12',
    amount: get('54') ? String(Number(get('54')).toFixed(0)) : null,
    crc: get('63'),
  };
}

export type QrisTip = { type: 'percent' | 'fixed'; value: number };

export type QrisTagOptions = {
  /**
   * Opsional: kirim tip/biaya admin sebagai tag 55 (02) + tag 56 (nominal),
   * bukan digabung ke tag 54. Banyak aplikasi QRIS Indonesia mengabaikan tag
   * ini, jadi hanya aktif bila merchant memilihnya sendiri.
   */
  separateTipTag?: boolean;
};

export type DynamicQris = {
  payload: string;
  amount: number;
  tipAmount: number;
  total: number;
  info: QrisInfo;
};

function formatAmount(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/**
 * Converts a static QRIS payload to a dynamic QRIS carrying the amount.
 *
 * By default the tip is folded into tag 54 (transaction amount), because that
 * is the only field bank / e-wallet apps actually debit. Set
 * `separateTipTag` to follow the EMVCo tip/convenience fields instead:
 * tag 55 = 02 (fixed convenience fee) and tag 56 = nominal tip/admin fee,
 * while tag 54 keeps the base bill. Those tags are advisory — many Indonesian
 * wallets ignore them — so the option is opt-in and off by default.
 *
 * Penting: `amount` adalah tagihan TANPA tip. Jangan kirim total yang sudah
 * termasuk tip, karena tag 56 akan menambahkannya lagi dan nominal menjadi dobel.
 */
export function toDynamicQris(
  staticPayload: string,
  amount: number,
  tip?: QrisTip,
  options?: QrisTagOptions,
): DynamicQris {
  const payload = cleanPayload(staticPayload);
  const check = validateQris(payload);
  if (!check.ok) throw new Error(check.message);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Nominal tagihan tidak valid.');

  const tags = parseTLV(stripCrc(payload));
  const map = new Map<string, string>(tags.map((t) => [t.tag, t.value]));

  map.set('01', '12');
  map.delete('54');
  map.delete('55');
  map.delete('56');
  map.delete('57');
  map.delete('63');

  const tipValue = tip ? Math.max(0, Number(tip.value) || 0) : 0;
  const tipAmount =
    tipValue <= 0
      ? 0
      : tip!.type === 'percent'
        ? Math.round((amount * tipValue) / 100)
        : Math.round(tipValue);

  if (options?.separateTipTag && tipAmount > 0) {
    map.set('54', formatAmount(amount));
    map.set('55', '02');
    map.set('56', formatAmount(tipAmount));
  } else {
    map.set('54', formatAmount(amount + tipAmount));
  }

  const ordered = [...map.entries()].sort((a, b) => Number(a[0]) - Number(b[0]));
  let body = ordered.map(([tag, value]) => tlv(tag, value)).join('');
  body += '6304';
  const dynamicPayload = body + crc16(body);

  return {
    payload: dynamicPayload,
    amount,
    tipAmount,
    total: amount + tipAmount,
    info: readQrisInfo(dynamicPayload),
  };
}

/** Deterministic demo payload so the flow can be tried without a real QRIS. */
export function sampleStaticQris(merchantName = 'KOPI SENJA'): string {
  const body =
    tlv('00', '01') +
    tlv('01', '11') +
    tlv(
      '26',
      tlv('00', 'COM.GO-JEK.WWW') +
        tlv('01', '936009140000000000') +
        tlv('02', 'G000000000') +
        tlv('03', 'UMI'),
    ) +
    tlv('51', tlv('00', 'ID.CO.QRIS.WWW') + tlv('02', 'ID1020000000000') + tlv('03', 'UMI')) +
    tlv('52', '5411') +
    tlv('53', '360') +
    tlv('58', 'ID') +
    tlv('59', merchantName) +
    tlv('60', 'JAKARTA') +
    tlv('61', '12345') +
    tlv('62', tlv('07', '03')) +
    '6304';
  return body + crc16(body);
}

/** Reads QR data out of an image file using jsQR. */
export async function decodeQrisImage(file: File): Promise<string> {
  const { default: jsQR } = await import('jsqr');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas tidak tersedia di browser ini.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' });
    if (!code || !code.data) {
      throw new Error('QR code tidak terdeteksi. Gunakan gambar QRIS yang jelas dan tidak terpotong.');
    }
    return cleanPayload(code.data);
  } finally {
    URL.revokeObjectURL(url);
  }
}
