/**
 * Helper WhatsApp: normalisasi nomor Indonesia, tautan resmi wa.me /
 * WhatsApp Web, template pesan, jadwal kirim, dan parsing daftar kontak bulk.
 */
export type WaScheduleStatus = 'pending' | 'due' | 'opened' | 'sent' | 'cancelled';

export type WaSchedule = {
  id: string;
  phone: string;
  name: string;
  message: string;
  /** Waktu kirim (ISO). */
  sendAt: string;
  createdAt: string;
  status: WaScheduleStatus;
  openedAt?: string;
};

export type WaBulkContact = {
  id: string;
  phone: string;
  name: string;
  status: 'pending' | 'sent' | 'skipped';
};

export type WaDraft = {
  raw: string;
  template: string;
  /** Jeda custom antar pesan bulk (detik) agar tidak dianggap spam. */
  delaySec?: number;
};

/** Jeda bawaan bulk sender dan batas aman yang bisa diatur kasir. */
export const WA_DELAY_DEFAULT = 8;
export const WA_DELAY_MAX = 120;

export const WA_GREEN = '#25d366';

export const WA_TEMPLATES: { id: string; label: string; body: string }[] = [
  {
    id: 'greet',
    label: 'Sapaan',
    body: 'Halo {nama}, terima kasih sudah mampir ke {toko}. Ada yang bisa kami bantu?',
  },
  {
    id: 'ready',
    label: 'Pesanan siap',
    body: 'Halo {nama}, pesanan Anda di {toko} sudah siap. Silakan diambil, terima kasih sudah menunggu!',
  },
  {
    id: 'thanks',
    label: 'Terima kasih',
    body: 'Terima kasih {nama} sudah berbelanja di {toko}. Sampai jumpa lagi!',
  },
];

/** Ubah nomor apa pun menjadi format internasional tanpa tanda plus (62…). */
export function normalizePhone(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  let phone = digits;
  if (phone.startsWith('620')) phone = `62${phone.slice(3)}`;
  if (phone.startsWith('0')) phone = `62${phone.slice(1)}`;
  if (!phone.startsWith('62') && phone.length >= 8) phone = `62${phone}`;
  return phone;
}

export function isValidPhone(raw: string): boolean {
  const phone = normalizePhone(raw);
  return phone.length >= 9 && phone.length <= 15 && phone.startsWith('62');
}

/** Tampilkan nomor dalam bentuk lokal: 0812-3456-7890. */
export function displayPhone(raw: string): string {
  const phone = normalizePhone(raw);
  const local = phone.startsWith('62') ? `0${phone.slice(2)}` : phone;
  return local.replace(/(\d{4})(?=\d)/g, '$1-');
}

export function fillTemplate(template: string, vars: { name?: string; store?: string }): string {
  const name = (vars.name || '').trim();
  const store = (vars.store || '').trim();
  return template
    .replace(/\{\{\s*nama\s*\}\}|\{\s*nama\s*\}|\[nama\]/gi, () => name || 'Kak')
    .replace(/\{\{\s*toko\s*\}\}|\{\s*toko\s*\}|\[toko\]/gi, () => store || 'toko kami');
}

/** Tautan resmi click-to-chat (wa.me) — dipakai untuk membuka chat. */
export function waLink(phone: string, message = ''): string {
  const number = normalizePhone(phone);
  const text = message.trim();
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Buka langsung di WhatsApp Web (web.whatsapp.com) alih-alih aplikasi. */
export function webWaLink(phone: string, message = ''): string {
  const number = normalizePhone(phone);
  const text = message.trim();
  return `https://web.whatsapp.com/send?phone=${number}${text ? `&text=${encodeURIComponent(text)}` : ''}`;
}

export type ParsedContacts = { contacts: WaBulkContact[]; invalid: number };

/**
 * Satu kontak per baris. Format yang diterima: "0812…, Budi" (nomor dulu) atau
 * "Budi, 0812…" — pemisah koma, titik koma, atau tab.
 */
export function parseContacts(raw: string, startId = 0): ParsedContacts {
  const seen = new Set<string>();
  const contacts: WaBulkContact[] = [];
  let invalid = 0;
  raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line, index) => {
      const parts = line.split(/[,;\t]/).map((part) => part.trim()).filter(Boolean);
      const phonePart = parts.find((part) => (part.replace(/\D/g, '').length >= 8 ? part : false));
      if (!phonePart || !isValidPhone(phonePart)) {
        invalid += 1;
        return;
      }
      const phone = normalizePhone(phonePart);
      if (seen.has(phone)) return;
      seen.add(phone);
      const name = parts.find((part) => part !== phonePart) ?? '';
      contacts.push({
        id: `wa-${startId}-${index}-${phone.slice(-4)}`,
        phone,
        name,
        status: 'pending',
      });
    });
  return { contacts, invalid };
}

/**
 * Baca isi file CSV berisi nomor & nama (urutan kolom bebas, pemisah koma,
 * titik koma, atau tab). Baris judul dan baris tanpa nomor valid dilewati,
 * lalu tiap baris diubah menjadi format "nomor, nama" seperti kotak kontak.
 */
export function csvToContactLines(text: string): { lines: string[]; skipped: number } {
  const rows = (text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean);
  const lines: string[] = [];
  let skipped = 0;
  rows.forEach((row) => {
    const cells = row
      .split(/[,;\t]/)
      .map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').trim())
      .filter(Boolean);
    const phoneCell = cells.find((cell) => cell.replace(/\D/g, '').length >= 8);
    if (!phoneCell || !isValidPhone(phoneCell)) {
      skipped += 1;
      return;
    }
    const nameCell = cells.find((cell) => cell !== phoneCell) ?? '';
    lines.push(nameCell ? `${phoneCell}, ${nameCell}` : phoneCell);
  });
  return { lines, skipped };
}

/** ISO → nilai input datetime-local waktu setempat. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

export const WA_STATUS_LABEL: Record<WaScheduleStatus, string> = {
  pending: 'Menunggu',
  due: 'Perlu dibuka',
  opened: 'Sudah dibuka',
  sent: 'Terkirim',
  cancelled: 'Dibatalkan',
};
