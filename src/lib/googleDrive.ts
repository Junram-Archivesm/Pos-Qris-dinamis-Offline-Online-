/**
 * Cadangan Google Drive (opsional) untuk Kasir Pro.
 *
 * Alur: Google Identity Services (GIS) meminta token OAuth 2.0 di browser,
 * lalu file CSV diunggah langsung ke Drive REST API v3 memakai `fetch`
 * (`uploadType=multipart`). Tidak ada backend dan tidak ada SDK gapi.
 *
 * - Script GIS dimuat dari https://accounts.google.com/gsi/client
 * - Pustaka klien resmi sebagai rujukan:
 *   https://github.com/google/google-api-javascript-client
 *   (gapi hanya dibutuhkan untuk discovery document; di sini REST v3 dipanggil
 *   langsung sehingga cukup GIS untuk autentikasi.)
 * - Scope `drive.file` = aplikasi hanya bisa melihat/mengubah file yang dibuat
 *   oleh aplikasi ini sendiri, sehingga aman dan mudah diverifikasi Google.
 */

export const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
export const GAPI_CLIENT_REFERENCE = 'https://github.com/google/google-api-javascript-client';
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const GIS_TIMEOUT_MS = 15_000;

type TokenResponse = {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
};

type GoogleTokenError = { type?: string; message?: string };

type TokenClient = {
  requestAccessToken: (overrides?: { prompt?: string; login_hint?: string }) => void;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: TokenResponse) => void;
            error_callback?: (error: GoogleTokenError) => void;
          }) => TokenClient;
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export type DriveToken = { accessToken: string; expiresAt: number; scope: string };

let gisLoader: Promise<void> | null = null;

/**
 * Muat script Google Identity Services sekali saja.
 * Pesan error dibuat jelas supaya kasir tahu harus berbuat apa.
 */
export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Identity hanya bisa dipakai di browser.'));
  }
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoader) return gisLoader;

  gisLoader = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    const script = existing ?? document.createElement('script');
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    };

    const onLoad = () => {
      if (window.google?.accounts?.oauth2) finish();
      else finish(new Error('Script Google Identity selesai dimuat tetapi API-nya tidak tersedia. Periksa pemblokir iklan lalu muat ulang halaman.'));
    };
    const onError = () =>
      finish(new Error('Gagal memuat script Google Identity. Periksa koneksi internet atau pemblokir iklan, lalu coba lagi.'));

    const timer = window.setTimeout(
      () => finish(new Error('Script Google Identity terlalu lama dimuat. Periksa koneksi internet lalu coba lagi.')),
      GIS_TIMEOUT_MS,
    );

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

    if (!existing) {
      script.src = GIS_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  }).catch((error: unknown) => {
    gisLoader = null;
    throw error;
  });

  return gisLoader;
}

/**
 * Minta token akses Drive.
 *
 * `prompt: 'select_account'` dipakai untuk login manual supaya pengguna dengan
 * banyak akun Google selalu diminta memilih akun tujuan penyimpanan.
 * Mode `silent` (prompt: '') hanya dipakai cadangan otomatis harian.
 */
export function requestDriveAccessToken(
  clientId: string,
  options: { silent?: boolean; loginHint?: string } = {},
): Promise<DriveToken> {
  return new Promise<DriveToken>((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google Identity Services belum dimuat. Muat ulang halaman lalu hubungkan lagi.'));
      return;
    }
    if (!clientId.trim()) {
      reject(new Error('Client ID OAuth belum diisi. Lihat panduan singkat di bagian bawah kartu ini.'));
      return;
    }

    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: DRIVE_FILE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(describeGoogleAuthError(response.error, response.error_description)));
          return;
        }
        const ttl = Number(response.expires_in ?? 3600);
        resolve({
          accessToken: response.access_token,
          expiresAt: Date.now() + (Number.isFinite(ttl) ? ttl : 3600) * 1000,
          scope: response.scope ?? DRIVE_FILE_SCOPE,
        });
      },
      error_callback: (error) => reject(new Error(describeGoogleAuthError(error.type, error.message))),
    });

    client.requestAccessToken({
      prompt: options.silent ? '' : 'select_account',
      ...(options.loginHint ? { login_hint: options.loginHint } : {}),
    });
  });
}

/** Terjemahkan kode error GIS menjadi kalimat yang bisa ditindaklanjuti kasir. */
export function describeGoogleAuthError(code?: string, detail?: string): string {
  const origin = typeof window === 'undefined' ? 'origin aplikasi' : window.location.origin;
  switch (code) {
    case 'access_denied':
      return 'Izin Google Drive ditolak. Cadangan hanya bisa dibuat setelah Anda mencentang izin drive.file.';
    case 'origin_mismatch':
    case 'invalid_request':
      return `Origin ${origin} belum terdaftar di OAuth Client ID. Tambahkan origin tersebut ke Authorized JavaScript Origins di Google Cloud Console.`;
    case 'invalid_client':
    case 'invalid_client_id':
      return 'Client ID tidak valid. Salin ulang Client ID dari Google Cloud Console (akhiran .apps.googleusercontent.com).';
    case 'popup_closed':
    case 'popup_closed_by_user':
      return 'Jendela login Google ditutup sebelum selesai. Coba lagi dan pilih akun Google tujuan.';
    case 'popup_failed_to_open':
      return 'Popup login diblokir browser. Izinkan pop-up untuk situs ini, lalu hubungkan lagi.';
    case 'idpiframe_initialization_failed':
      return 'Login Google gagal disiapkan (cookie pihak ketiga diblokir). Buka situs ini di tab biasa tanpa mode penyamaran.';
    case 'invalid_grant':
      return 'Sesi Google sudah kedaluwarsa. Hubungkan ulang akun Google lalu cadangkan lagi.';
    default:
      if (detail && detail.trim()) return detail.trim();
      return code ? `Login Google gagal (${code}).` : 'Login Google gagal tanpa keterangan. Coba lagi.';
  }
}

export type DriveRow = Record<string, string | number | boolean | null | undefined>;

/** Ubah array objek menjadi teks CSV (RFC 4180) siap diunggah. */
export function rowsToCsv(rows: DriveRow[], columns?: string[]): string {
  const headers = columns?.length
    ? columns
    : [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escape = (value: DriveRow[string]): string => {
    if (value === null || value === undefined) return '';
    const text = String(value);
    return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    headers.map((header) => escape(header)).join(','),
    ...rows.map((row) => headers.map((header) => escape(row[header])).join(',')),
  ].join('\r\n');
}

export type DriveUploadInput = {
  accessToken: string;
  fileName: string;
  csv: string;
  /** true = mimeType tujuan Google Sheets, CSV otomatis dikonversi Drive. */
  convertToSheet: boolean;
  folderId?: string;
};

export type DriveUploadResult = {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
};

/**
 * Unggah CSV dengan `multipart/related` ke Drive v3.
 * Metadata + isi file dikirim dalam satu request supaya nama, tipe, dan isi
 * konsisten (tidak ada file setengah jadi yang perlu dihapus).
 */
export async function uploadCsvToDrive({
  accessToken,
  fileName,
  csv,
  convertToSheet,
  folderId,
}: DriveUploadInput): Promise<DriveUploadResult> {
  const boundary = `kasirpro_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = {
    name: fileName,
    mimeType: convertToSheet ? 'application/vnd.google-apps.spreadsheet' : 'text/csv',
    ...(folderId ? { parents: [folderId] } : {}),
  };

  const body = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\nContent-Type: text/csv; charset=UTF-8\r\n\r\n`,
      csv,
      `\r\n--${boundary}--\r\n`,
    ],
    { type: `multipart/related; boundary=${boundary}` },
  );

  let response: Response;
  try {
    response = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,mimeType,webViewLink`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body,
      },
    );
  } catch {
    throw new Error('Tidak bisa menghubungi Google Drive. Periksa koneksi internet lalu coba lagi.');
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: { message?: string; status?: string; errors?: { reason?: string }[] } }
    | null;

  if (!response.ok) throw new Error(describeDriveError(response.status, payload));
  if (!payload || !('id' in payload)) {
    throw new Error('Google Drive tidak mengembalikan ID file. Coba lagi.');
  }
  return payload as unknown as DriveUploadResult;
}

/** Pesan error Drive yang menyebut penyebab dan langkah perbaikannya. */
export function describeDriveError(
  status: number,
  payload: { error?: { message?: string; errors?: { reason?: string }[] } } | null,
): string {
  const reason = payload?.error?.errors?.[0]?.reason ?? payload?.error?.message ?? '';
  if (status === 401) {
    return 'Token Google kedaluwarsa. Hubungkan ulang akun Google lalu cadangkan lagi.';
  }
  if (status === 403) {
    if (/storageQuota|quota/i.test(reason)) {
      return 'Penyimpanan Google Drive penuh. Kosongkan Drive atau pakai akun lain.';
    }
    if (/insufficientPermissions|insufficientFilePermissions|forbidden/i.test(reason)) {
      return 'Akses drive.file belum disetujui. Hubungkan ulang dan centang izin penyimpanan file.';
    }
    return 'Google Drive menolak permintaan (403). Pastikan Google Drive API aktif untuk Client ID ini.';
  }
  if (status === 404) return 'Folder tujuan tidak ditemukan di Google Drive.';
  if (status === 429) return 'Terlalu banyak permintaan ke Google Drive. Tunggu sebentar lalu coba lagi.';
  if (status >= 500) return 'Server Google Drive sedang bermasalah. Coba lagi beberapa saat.';
  return reason ? `Google Drive menolak unggahan: ${reason}` : `Google Drive menolak unggahan (HTTP ${status}).`;
}

/** Langkah singkat pengaturan Client ID — ditampilkan di dalam kartu pengaturan. */
export const DRIVE_SETUP_STEPS: string[] = [
  'Buka Google Cloud Console → APIs & Services → Library, lalu aktifkan “Google Drive API”.',
  'Isi OAuth consent screen (tipe External). Saat masih Testing, tambahkan email Google Anda sebagai test user.',
  'Credentials → Create credentials → OAuth client ID → tipe “Web application”.',
  'Di Authorized JavaScript origins, tambahkan origin aplikasi ini (lihat kotak di bawah). Jangan isi Authorized redirect URIs.',
  'Salin Client ID (akhiran .apps.googleusercontent.com), tempel di kolom Client ID, lalu tekan Hubungkan Google Drive.',
];
