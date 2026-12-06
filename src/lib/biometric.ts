/**
 * Login biometrik (sidik jari / Face ID) lewat WebAuthn platform authenticator.
 *
 * Kredensial WebAuthn terikat ke perangkat, jadi ID-nya disimpan lokal
 * (localStorage) dan tidak ikut disinkronkan ke perangkat lain. Bila sensor
 * atau konteks aman tidak tersedia, pengguna tetap bisa masuk dengan password.
 */

export type BiometricState = {
  enabled: boolean;
  credentialId: string;
  username: string;
  updatedAt: number;
};

const KEY = 'kasir.auth.biometric.v1';

type Result = { ok: true } | { ok: false; error: string };

export function readBiometric(): BiometricState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BiometricState>;
    if (!parsed?.credentialId) return null;
    return {
      enabled: Boolean(parsed.enabled),
      credentialId: String(parsed.credentialId),
      username: String(parsed.username ?? ''),
      updatedAt: Number(parsed.updatedAt) || 0,
    };
  } catch {
    return null;
  }
}

export function saveBiometric(next: BiometricState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function clearBiometric(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

function toBase64Url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): ArrayBuffer {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return buffer;
}

function inIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function describe(error: unknown): string {
  const name = (error as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError') {
    if (inIframe()) {
      return 'Biometrik tidak bisa dibuka di dalam iframe/preview. Buka aplikasi di tab browser langsung, lalu coba lagi.';
    }
    return 'Biometrik dibatalkan atau tidak cocok. Coba lagi, pastikan sensor perangkat aktif, atau pakai password.';
  }
  if (name === 'SecurityError') return 'Biometrik hanya berjalan di HTTPS atau localhost.';
  if (name === 'InvalidStateError') return 'Perangkat ini sudah terdaftar. Matikan lalu aktifkan ulang.';
  if (name === 'NotSupportedError') return 'Perangkat ini belum mendukung biometrik untuk aplikasi web.';
  return 'Biometrik gagal dijalankan. Gunakan password sebagai gantinya.';
}

/** Cek apakah perangkat & konteks halaman mendukung biometrik platform. */
export async function biometricSupport(): Promise<{ ok: boolean; reason: string }> {
  if (typeof window === 'undefined') return { ok: false, reason: 'Biometrik tidak tersedia di server.' };
  if (!window.isSecureContext) {
    return { ok: false, reason: 'Biometrik hanya berjalan di HTTPS atau localhost, bukan alamat IP http.' };
  }
  const api = window.PublicKeyCredential as
    | { isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean> }
    | undefined;
  if (!api) return { ok: false, reason: 'Browser ini belum mendukung WebAuthn.' };
  try {
    const available = (await api.isUserVerifyingPlatformAuthenticatorAvailable?.()) ?? false;
    if (!available) return { ok: false, reason: 'Perangkat ini belum punya sensor sidik jari / Face ID.' };
    return { ok: true, reason: 'Sensor sidik jari / Face ID siap dipakai di perangkat ini.' };
  } catch {
    return { ok: false, reason: 'Pemeriksaan biometrik gagal di browser ini.' };
  }
}

/** Daftarkan sidik jari / Face ID perangkat ini untuk akun yang sedang aktif. */
export async function enrollBiometric(username: string): Promise<{ ok: true; credentialId: string } | { ok: false; error: string }> {
  const support = await biometricSupport();
  if (!support.ok) return { ok: false, error: support.reason };

  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'Kasir Pro Gen Z' },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: username,
          displayName: username,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential) return { ok: false, error: 'Pendaftaran biometrik dibatalkan.' };
    return { ok: true, credentialId: toBase64Url(credential.rawId) };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}

/** Minta verifikasi sidik jari / Face ID untuk kredensial yang tersimpan. */
export async function verifyBiometric(saved: BiometricState): Promise<Result> {
  const support = await biometricSupport();
  if (!support.ok) return { ok: false, error: support.reason };

  try {
    const credential = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [
          {
            id: fromBase64Url(saved.credentialId),
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    });
    if (!credential) return { ok: false, error: 'Verifikasi biometrik dibatalkan.' };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}
