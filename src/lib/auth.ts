/**
 * Akun & sesi login Kasir Pro.
 *
 * Kredensial disimpan sebagai hash berlapis: password di-hash SHA-256
 * bersama salt, lalu di-hash bcrypt dengan salt acak per akun (bukan teks
 * biasa). Hash dicerminkan ke backend lokal lewat `/api/auth`, sehingga
 * perangkat lain yang terhubung memakai username & password yang sama.
 * Data toko tetap offline-first: login juga bisa diverifikasi tanpa server.
 * Record lama berformat PBKDF2-SHA256 tetap bisa masuk lalu di-upgrade.
 */
import bcrypt from 'bcryptjs';
import { pbkdf2, sha256 } from './sha256';
import { recordActivity } from './activityLog';
import {
  generateTotpSecret,
  normalizeTotp,
  otpauthUri,
  verifyTotp,
  type TotpConfig,
} from './totp';

export const DEFAULT_USERNAME = 'userme1';
export const DEFAULT_PASSWORD = 'passme1234';
export const MIN_PASSWORD = 8;
/** Keterangan aturan password baru untuk formulir ubah/lupa password. */
export const PASSWORD_POLICY_TEXT = `Minimal ${MIN_PASSWORD} karakter, harus ada huruf besar (A-Z), huruf kecil (a-z), angka (0-9), dan simbol unik (mis. !@#).`;

/** Periksa kekuatan password baru; null berarti memenuhi aturan. */
export function passwordPolicyError(password: string): string | null {
  if (password.length < MIN_PASSWORD) {
    return `Password baru minimal ${MIN_PASSWORD} karakter.`;
  }
  const missing: string[] = [];
  if (!/[a-z]/.test(password)) missing.push('huruf kecil (a-z)');
  if (!/[A-Z]/.test(password)) missing.push('huruf besar (A-Z)');
  if (!/[0-9]/.test(password)) missing.push('angka (0-9)');
  if (!/[^A-Za-z0-9\s]/.test(password)) missing.push('simbol unik (mis. !@#)');
  if (missing.length) return `Password baru harus mengandung ${missing.join(', ')}.`;
  return null;
}
export const ITERATIONS = 12000;
/** Biaya bcrypt untuk hash password (2^10 putaran). */
export const BCRYPT_COST = 10;
/** Format hash bcrypt, mis. `$2b$10$...`. */
export const BCRYPT_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

const RECORD_KEY = 'kasir.auth.v1';
const SESSION_KEY = 'kasir.auth.session.v1';
const PENDING_KEY = 'kasir.auth.pending.v1';
const USERNAME_RE = /^[A-Za-z0-9._-]{3,32}$/;

export type AuthRecord = {
  username: string;
  salt: string;
  hash: string;
  iterations: number;
  updatedAt: number;
  /** true selama password masih sama dengan akun bawaan. */
  isDefault: boolean;
  /** Secret TOTP untuk pemulihan password & PIN (opsional). */
  totp?: TotpConfig;
};

export type AuthState = {
  ready: boolean;
  record: AuthRecord | null;
  signedIn: boolean;
  username: string;
  /** true bila perubahan akun belum berhasil dikirim ke backend. */
  pending: boolean;
};

export type AuthResult = { ok: true } | { ok: false; error: string };

/* ---------- Utilitas hash ---------- */

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function fromHex(value: string): Uint8Array {
  const clean = value.replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function randomHex(size: number): string {
  const bytes = new Uint8Array(size);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < size; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return toHex(bytes);
}

/* ---------- Hash berlapis: SHA-256 + bcrypt + salt ---------- */

/** Salt bcrypt 22 karakter yang diturunkan dari salt heksadesimal akun. */
function bcryptSaltFor(saltHex: string): string {
  const bytes = fromHex(saltHex).slice(0, 16);
  const full = new Uint8Array(16);
  full.set(bytes);
  const encoded = bcrypt.encodeBase64(full, 16);
  return `$2b$${String(BCRYPT_COST).padStart(2, '0')}$${encoded}`;
}

/** SHA-256 dari `salt:password`, hasil heksadesimal 64 karakter. */
function mixSha256(password: string, salt: string): string {
  return toHex(sha256(new TextEncoder().encode(`${salt}:${password}`)));
}

/** Hash lama PBKDF2-SHA256; hanya untuk memverifikasi record lama. */
export function legacyHashPassword(password: string, salt: string, iterations = ITERATIONS): string {
  return toHex(pbkdf2(password, fromHex(salt), iterations, 32));
}

export function isBcryptHash(hash: string): boolean {
  return BCRYPT_RE.test(hash);
}

/** Hash password: SHA-256 + salt, lalu bcrypt + salt; dipakai juga oleh backend. */
export function hashPassword(password: string, salt: string, _iterations = ITERATIONS): string {
  return bcrypt.hashSync(mixSha256(password, salt), bcryptSaltFor(salt));
}

function sameHash(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function buildRecord(username: string, password: string, salt = randomHex(16)): AuthRecord {
  return {
    username,
    salt,
    hash: hashPassword(password, salt),
    iterations: BCRYPT_COST,
    updatedAt: Date.now(),
    isDefault: username === DEFAULT_USERNAME && password === DEFAULT_PASSWORD,
  };
}

export function normalizeRecord(value: unknown): AuthRecord | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<AuthRecord>;
  const username = String(raw.username ?? '').trim();
  const salt = String(raw.salt ?? '').toLowerCase();
  // Hash bcrypt peka huruf besar/kecil; jangan diubah ke huruf kecil.
  const rawHash = String(raw.hash ?? '').trim();
  const bcryptHash = isBcryptHash(rawHash);
  const hash = bcryptHash ? rawHash : rawHash.toLowerCase();
  const iterations = Number(raw.iterations);
  const updatedAt = Number(raw.updatedAt);
  if (!USERNAME_RE.test(username)) return null;
  if (!/^[0-9a-f]{16,128}$/.test(salt)) return null;
  if (!bcryptHash && !/^[0-9a-f]{64}$/.test(hash)) return null;
  if (bcryptHash) {
    if (!Number.isFinite(iterations) || iterations < 4 || iterations > 31) return null;
  } else if (!Number.isFinite(iterations) || iterations < 1000 || iterations > 500000) {
    return null;
  }
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return null;
  const totp = normalizeTotp(raw.totp);
  return {
    username,
    salt,
    hash,
    iterations,
    updatedAt,
    isDefault: Boolean(raw.isDefault),
    ...(totp ? { totp } : {}),
  };
}

export function verifyPassword(record: AuthRecord, username: string, password: string): boolean {
  const name = username.trim();
  if (name.toLowerCase() !== record.username.toLowerCase()) return false;
  if (isBcryptHash(record.hash)) {
    try {
      return bcrypt.compareSync(mixSha256(password, record.salt), record.hash);
    } catch {
      return false;
    }
  }
  // Record lama (PBKDF2-SHA256 tanpa bcrypt).
  return sameHash(legacyHashPassword(password, record.salt, record.iterations), record.hash);
}

/* ---------- Penyimpanan lokal ---------- */

function readRecord(): AuthRecord | null {
  try {
    const raw = localStorage.getItem(RECORD_KEY);
    return raw ? normalizeRecord(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeRecord(record: AuthRecord): void {
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(record));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

type Session = { username: string; at: number };

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed?.username) return null;
    return { username: String(parsed.username), at: Number(parsed.at) || Date.now() };
  } catch {
    return null;
  }
}

function writeSession(username: string): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ username, at: Date.now() }));
  } catch {
    /* ignore */
  }
}

function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

function readPending(): boolean {
  try {
    return localStorage.getItem(PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

function writePending(pending: boolean): void {
  try {
    if (pending) localStorage.setItem(PENDING_KEY, '1');
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

/* ---------- Sinkronisasi backend lokal ---------- */

/**
 * Backend lokal hanya ada saat dijalankan lewat server.mjs. Di hosting statis
 * `/api/auth` dibalas halaman SPA, jadi ditandai tidak tersedia supaya akun
 * tidak berstatus "belum tersinkron" dan tidak memicu POST yang ditolak (405).
 */
let remoteAvailable = true;

function respondsWithJson(response: Response): boolean {
  return (response.headers.get('content-type') ?? '').includes('application/json');
}

async function fetchRemote(): Promise<AuthRecord | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);
    const response = await fetch('/api/auth', { signal: controller.signal, cache: 'no-store' });
    window.clearTimeout(timer);
    remoteAvailable = respondsWithJson(response);
    if (!remoteAvailable || !response.ok) return null;
    const data = (await response.json()) as { record?: unknown };
    return normalizeRecord(data?.record);
  } catch {
    return null;
  }
}

async function pushRemote(record: AuthRecord): Promise<boolean> {
  if (!remoteAvailable) {
    writePending(false);
    emit({ pending: false });
    return false;
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record }),
      signal: controller.signal,
      cache: 'no-store',
    });
    window.clearTimeout(timer);
    if (!respondsWithJson(response)) remoteAvailable = false;
    const ok = response.ok && remoteAvailable;
    writePending(!ok);
    emit({ pending: !ok });
    return ok;
  } catch {
    writePending(true);
    emit({ pending: true });
    return false;
  }
}

/* ---------- Status & langganan ---------- */

let state: AuthState = {
  ready: false,
  record: null,
  signedIn: false,
  username: '',
  pending: readPending(),
};
const listeners = new Set<(next: AuthState) => void>();

function emit(patch: Partial<AuthState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener(state));
}

export function authState(): AuthState {
  return state;
}

export function subscribeAuth(listener: (next: AuthState) => void): () => void {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
}

/* ---------- Inisialisasi & sesi ---------- */

let initPromise: Promise<void> | null = null;

/** Muat akun dari localStorage, lalu selaraskan dengan backend bila tersedia. */
export function initAuth(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      let record = readRecord();
      if (!record) {
        record = buildRecord(DEFAULT_USERNAME, DEFAULT_PASSWORD);
        writeRecord(record);
      }

      const remote = await fetchRemote();
      if (remote && remote.updatedAt > record.updatedAt) {
        record = remote;
        writeRecord(record);
      } else if (!remote || record.updatedAt > remote.updatedAt) {
        void pushRemote(record);
      } else {
        writePending(false);
      }

      const session = readSession();
      emit({
        ready: true,
        record,
        username: record.username,
        signedIn: Boolean(session && session.username.toLowerCase() === record.username.toLowerCase()),
        pending: readPending(),
      });
    })();
  }
  return initPromise;
}

export function signIn(username: string, password: string): AuthResult {
  const record = state.record;
  if (!record) return { ok: false, error: 'Akun belum siap. Muat ulang halaman lalu coba lagi.' };
  if (!verifyPassword(record, username, password)) {
    recordActivity({ action: 'Login gagal', detail: `Username: ${username || '-'}`, tone: 'warn', actor: username || 'Tamu' });
    return { ok: false, error: 'Username atau password salah.' };
  }
  writeSession(record.username);
  emit({ signedIn: true, username: record.username });
  recordActivity({ action: 'Login', detail: 'Masuk dengan password', tone: 'success', actor: record.username });
  // Account lama tanpa bcrypt ditingkatkan diam-diam setelah login berhasil.
  if (!isBcryptHash(record.hash)) {
    const upgraded: AuthRecord = {
      ...buildRecord(record.username, password),
      ...(record.totp ? { totp: record.totp } : {}),
    };
    writeRecord(upgraded);
    emit({ record: upgraded });
    void pushRemote(upgraded);
  }
  return { ok: true };
}

/** Dipanggil setelah biometrik berhasil diverifikasi (WebAuthn). */
export function completeBiometricSignIn(): boolean {
  if (!state.record) return false;
  writeSession(state.record.username);
  emit({ signedIn: true, username: state.record.username });
  recordActivity({ action: 'Login biometrik', tone: 'success', actor: state.record.username });
  return true;
}

export function signOut(): void {
  const username = state.record?.username ?? 'Kasir';
  clearSession();
  emit({ signedIn: false });
  recordActivity({ action: 'Keluar', detail: 'Sesi diakhiri', actor: username });
}

/* ---------- Ubah username / password ---------- */

export async function changeCredentials(input: {
  currentPassword: string;
  username: string;
  newPassword: string;
}): Promise<AuthResult> {
  const record = state.record;
  if (!record) return { ok: false, error: 'Akun belum siap. Muat ulang halaman lalu coba lagi.' };

  if (!verifyPassword(record, record.username, input.currentPassword)) {
    return { ok: false, error: 'Password saat ini salah.' };
  }

  const username = input.username.trim();
  if (!USERNAME_RE.test(username)) {
    return {
      ok: false,
      error: 'Username 3–32 karakter: huruf, angka, titik, garis bawah, atau strip.',
    };
  }

  const next = input.newPassword.trim();
  if (next) {
    const policy = passwordPolicyError(next);
    if (policy) return { ok: false, error: policy };
  }
  if (next && next === input.currentPassword) {
    return { ok: false, error: 'Password baru masih sama dengan password saat ini.' };
  }

  const base = buildRecord(username, next || input.currentPassword);
  // Secret TOTP ikut terbawa saat username/password diganti.
  const updated: AuthRecord = record.totp ? { ...base, totp: record.totp } : base;
  writeRecord(updated);
  if (readSession()) writeSession(username);
  emit({ record: updated, username });
  await pushRemote(updated);
  return { ok: true };
}

/* ---------- Pemulihan dengan TOTP ---------- */

/** Mulai penyiapan TOTP: secret baru + URI untuk aplikasi authenticator. */
export function startTotpSetup(): { secret: string; uri: string } {
  const secret = generateTotpSecret();
  return { secret, uri: otpauthUri(secret, state.record?.username ?? DEFAULT_USERNAME) };
}

export function totpStatus(): TotpConfig | null {
  return state.record?.totp ?? null;
}

async function commitRecord(record: AuthRecord): Promise<void> {
  writeRecord(record);
  emit({ record });
  await pushRemote(record);
}

/** Aktifkan TOTP setelah kode dari authenticator dimasukkan. */
export async function enableTotp(secret: string, code: string): Promise<AuthResult> {
  const record = state.record;
  if (!record) return { ok: false, error: 'Akun belum siap. Muat ulang halaman lalu coba lagi.' };
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  const check = verifyTotp(clean, code);
  if (!check.ok) return check;
  await commitRecord({
    ...record,
    updatedAt: Date.now(),
    totp: { secret: clean, enabledAt: Date.now(), lastStep: check.step },
  });
  return { ok: true };
}

/** Verifikasi kode TOTP; satu kode hanya boleh dipakai sekali. */
export async function verifyRecoveryCode(code: string): Promise<AuthResult> {
  const record = state.record;
  if (!record?.totp) {
    return { ok: false, error: 'TOTP belum diaktifkan. Aktifkan dulu di Pengaturan → Akun & Keamanan.' };
  }
  const check = verifyTotp(record.totp.secret, code, { lastStep: record.totp.lastStep });
  if (!check.ok) return check;
  await commitRecord({
    ...record,
    updatedAt: Date.now(),
    totp: { ...record.totp, lastStep: check.step },
  });
  return { ok: true };
}

/** Matikan pemulihan TOTP (butuh kode yang masih berlaku). */
export async function disableTotp(code: string): Promise<AuthResult> {
  const record = state.record;
  if (!record?.totp) return { ok: false, error: 'TOTP belum diaktifkan.' };
  const check = await verifyRecoveryCode(code);
  if (!check.ok) return check;
  const rest: AuthRecord = { ...(state.record ?? record) };
  delete rest.totp;
  await commitRecord({ ...rest, updatedAt: Date.now() });
  return { ok: true };
}

/** Lupa password: kode TOTP menggantikan password lama. */
export async function recoverPassword(code: string, newPassword: string): Promise<AuthResult> {
  const record = state.record;
  if (!record?.totp) {
    return { ok: false, error: 'Pemulihan password butuh TOTP yang sudah aktif di akun ini.' };
  }
  const next = newPassword.trim();
  const policy = passwordPolicyError(next);
  if (policy) return { ok: false, error: policy };
  const check = await verifyRecoveryCode(code);
  if (!check.ok) return check;
  const current = state.record ?? record;
  const rebuilt: AuthRecord = {
    ...buildRecord(current.username, next),
    ...(current.totp ? { totp: current.totp } : {}),
  };
  await commitRecord(rebuilt);
  return { ok: true };
}
