/**
 * TOTP (RFC 6238) untuk pemulihan password & PIN.
 *
 * Implementasi murni JavaScript (HMAC-SHA1 + Base32) supaya tetap bekerja
 * offline tanpa WebCrypto dan hasilnya mudah diuji dengan vektor RFC.
 */

export const TOTP_DIGITS = 6;
export const TOTP_STEP = 30;

export type TotpConfig = {
  /** Base32 tanpa padding, hasil generateTotpSecret(). */
  secret: string;
  enabledAt: number;
  /** Langkah waktu terakhir yang sudah dipakai (anti pakai ulang kode). */
  lastStep?: number;
};

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(secret: string): Uint8Array {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const index = ALPHABET.indexOf(clean[i]);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function sha1(bytes: Uint8Array): Uint8Array {
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array((bytes.length + 9 + 63) & ~63);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(padded.length - 4, bitLength >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 80; i += 1) {
      const mixed = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (mixed << 1) | (mixed >>> 31);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i += 1) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = ((((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0) >>> 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const shortKey = key.length > blockSize ? sha1(key) : key;
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(shortKey);

  const inner = new Uint8Array(blockSize + message.length);
  const outer = new Uint8Array(blockSize + 20);
  for (let i = 0; i < blockSize; i += 1) {
    inner[i] = paddedKey[i] ^ 0x36;
    outer[i] = paddedKey[i] ^ 0x5c;
  }
  inner.set(message, blockSize);
  outer.set(sha1(inner), blockSize);
  return sha1(outer);
}

function hotp(secretBytes: Uint8Array, counter: number): string {
  const message = new Uint8Array(8);
  const view = new DataView(message.buffer);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const digest = hmacSha1(secretBytes, message);
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

function randomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < size; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/** Secret baru: 20 byte acak (160 bit) dalam Base32 tanpa padding. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(at = Date.now(), step = TOTP_STEP): number {
  return Math.floor(at / 1000 / step);
}

export function totpCode(secret: string, at = Date.now(), step = TOTP_STEP): string {
  const bytes = base32Decode(secret);
  if (!bytes.length) return '';
  return hotp(bytes, totpStep(at, step));
}

export function secondsRemaining(at = Date.now(), step = TOTP_STEP): number {
  return step - Math.floor((at / 1000) % step);
}

export type TotpVerifyResult = { ok: true; step: number } | { ok: false; error: string };

/**
 * Verifikasi kode 6 angka. Toleransi ±1 langkah (30 detik) untuk jam yang
 * sedikit bergeser, dan menolak langkah yang sudah pernah dipakai.
 */
export function verifyTotp(
  secret: string,
  code: string,
  options: { at?: number; window?: number; lastStep?: number; step?: number } = {},
): TotpVerifyResult {
  const digits = code.replace(/\D/g, '');
  if (digits.length !== TOTP_DIGITS) {
    return { ok: false, error: `Kode TOTP harus ${TOTP_DIGITS} angka.` };
  }
  const bytes = base32Decode(secret);
  if (!bytes.length) return { ok: false, error: 'Secret TOTP tidak valid.' };

  const at = options.at ?? Date.now();
  const step = options.step ?? TOTP_STEP;
  const window = options.window ?? 1;
  const current = totpStep(at, step);
  let matched = -1;

  for (let shift = -window; shift <= window; shift += 1) {
    const candidate = current + shift;
    if (candidate < 0) continue;
    if (hotp(bytes, candidate) !== digits) continue;
    matched = candidate;
    break;
  }

  if (matched < 0) return { ok: false, error: 'Kode TOTP salah atau sudah kedaluwarsa.' };
  if (options.lastStep !== undefined && matched <= options.lastStep) {
    return { ok: false, error: 'Kode ini sudah dipakai. Tunggu kode berikutnya (±30 detik).' };
  }
  return { ok: true, step: matched };
}

export function normalizeTotp(value: unknown): TotpConfig | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<TotpConfig>;
  const secret = String(raw.secret ?? '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  const enabledAt = Number(raw.enabledAt);
  const lastStep = Number(raw.lastStep);
  if (!/^[A-Z2-7]{16,64}$/.test(secret)) return undefined;
  if (!Number.isFinite(enabledAt) || enabledAt <= 0) return undefined;
  return {
    secret,
    enabledAt,
    ...(Number.isFinite(lastStep) && lastStep > 0 ? { lastStep } : {}),
  };
}

/** URI untuk dipindai aplikasi authenticator (Google Authenticator, Aegis, dll). */
export function otpauthUri(secret: string, account: string, issuer = 'Kasir Pro Gen Z'): string {
  const label = `${issuer}:${account || 'kasir'}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP),
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

/** Tampilkan secret dalam grup 4 huruf agar mudah diketik manual. */
export function formatSecret(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? []).join(' ');
}
