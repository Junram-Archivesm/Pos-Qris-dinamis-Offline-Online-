/**
 * PIN "Buka Kasir".
 *
 * PIN dipakai setiap kali login untuk membuka layar kasir. Disimpan sebagai
 * hash berlapis SHA-256 + bcrypt + salt (bukan angka biasa) di localStorage
 * perangkat ini saja — PIN adalah kunci layar operasional, bukan kredensial
 * akun yang dibagikan.
 */
import { BCRYPT_COST, hashPassword, isBcryptHash, legacyHashPassword } from './auth';

export const DEFAULT_PIN = '123456';
export const PIN_LENGTH = 6;

const KEY = 'kasir.pin.v1';
const PIN_RE = /^\d{6}$/;

type PinRecord = {
  salt: string;
  hash: string;
  iterations: number;
  updatedAt: number;
  isDefault: boolean;
};

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function build(pin: string): PinRecord {
  const salt = randomSalt();
  return {
    salt,
    hash: hashPassword(pin, salt),
    iterations: BCRYPT_COST,
    updatedAt: Date.now(),
    isDefault: pin === DEFAULT_PIN,
  };
}

function read(): PinRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PinRecord>;
    if (!parsed?.salt || !parsed?.hash) return null;
    return {
      salt: String(parsed.salt),
      hash: String(parsed.hash),
      iterations: Number(parsed.iterations) || BCRYPT_COST,
      updatedAt: Number(parsed.updatedAt) || 0,
      isDefault: Boolean(parsed.isDefault),
    };
  } catch {
    return null;
  }
}

function write(record: PinRecord): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

/** Buat PIN bawaan saat perangkat belum punya PIN. */
export function ensurePin(): void {
  if (!read()) write(build(DEFAULT_PIN));
}

export function pinIsDefault(): boolean {
  const record = read();
  return record ? record.isDefault : true;
}

export function verifyPin(pin: string): boolean {
  if (!PIN_RE.test(pin)) return false;
  const record = read();
  if (!record) return pin === DEFAULT_PIN;
  if (isBcryptHash(record.hash)) return hashPassword(pin, record.salt) === record.hash;
  // PIN lama (PBKDF2): verifikasi lalu simpan ulang dengan bcrypt.
  if (legacyHashPassword(pin, record.salt, record.iterations) !== record.hash) return false;
  write({ ...record, hash: hashPassword(pin, record.salt), iterations: BCRYPT_COST });
  return true;
}

export function changePin(currentPin: string, nextPin: string): { ok: true } | { ok: false; error: string } {
  if (!verifyPin(currentPin)) return { ok: false, error: 'PIN saat ini salah.' };
  if (!PIN_RE.test(nextPin)) return { ok: false, error: `PIN baru harus ${PIN_LENGTH} angka.` };
  if (nextPin === currentPin) return { ok: false, error: 'PIN baru masih sama dengan PIN saat ini.' };
  write(build(nextPin));
  return { ok: true };
}

/**
 * Ganti PIN tanpa PIN lama. Dipanggil hanya setelah kode TOTP akun terverifikasi
 * (pemulihan saat PIN lupa di layar Buka Kasir).
 */
export function setPinDirect(nextPin: string): { ok: true } | { ok: false; error: string } {
  if (!PIN_RE.test(nextPin)) return { ok: false, error: `PIN baru harus ${PIN_LENGTH} angka.` };
  write(build(nextPin));
  return { ok: true };
}
