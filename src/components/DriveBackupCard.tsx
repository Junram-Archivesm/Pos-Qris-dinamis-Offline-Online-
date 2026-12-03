/**
 * Kartu pengaturan “Cadangan Google Drive / Sheets”.
 *
 * Semua proses berjalan di sisi klien: GIS meminta token OAuth 2.0 (scope
 * drive.file, prompt select_account), lalu CSV diunggah ke Drive REST v3.
 * Token hanya disimpan di state komponen — tidak pernah ditulis ke localStorage.
 */
import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { formatDateTime } from '../lib/format';
import { BACKUP_DATASETS, buildBackupFile, type BackupDatasetKey } from '../lib/driveBackup';
import {
  DRIVE_FILE_SCOPE,
  DRIVE_SETUP_STEPS,
  GAPI_CLIENT_REFERENCE,
  GIS_SCRIPT_SRC,
  loadGoogleIdentityScript,
  requestDriveAccessToken,
  rowsToCsv,
  uploadCsvToDrive,
  type DriveToken,
} from '../lib/googleDrive';
import { Icon } from './Icons';

export function DriveBackupCard() {
  const {
    settings,
    updateSettings,
    transactions,
    products,
    financeEntries,
    payrolls,
    notes,
    stampCards,
  } = useStore();
  const [clientId, setClientId] = useState(settings.driveClientId);
  const [token, setToken] = useState<DriveToken | null>(null);
  const [busy, setBusy] = useState<'connect' | 'backup' | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [links, setLinks] = useState<{ name: string; url?: string }[]>([]);
  const [dataset, setDataset] = useState<'all' | BackupDatasetKey>('all');

  useEffect(() => {
    setClientId(settings.driveClientId);
  }, [settings.driveClientId]);

  const connected = Boolean(token);

  async function connect() {
    const id = clientId.trim();
    if (!id) {
      setError('Isi Client ID OAuth terlebih dahulu. Panduan singkatnya ada di bagian bawah kartu ini.');
      return;
    }
    if (!id.endsWith('.apps.googleusercontent.com')) {
      setError('Client ID biasanya berakhiran .apps.googleusercontent.com. Salin ulang dari Google Cloud Console.');
      return;
    }
    setBusy('connect');
    setError('');
    setNote('');
    setLinks([]);
    try {
      await loadGoogleIdentityScript();
      const next = await requestDriveAccessToken(id);
      setToken(next);
      updateSettings({ driveClientId: id });
      setNote(
        `Akun Google terhubung dengan izin drive.file. Token berlaku sampai ${formatDateTime(
          new Date(next.expiresAt).toISOString(),
        )}.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function backupNow() {
    const id = clientId.trim() || settings.driveClientId;
    if (!id) {
      setError('Hubungkan akun Google dulu supaya file bisa diunggah ke Drive.');
      return;
    }
    setBusy('backup');
    setError('');
    setNote('');
    setLinks([]);
    try {
      await loadGoogleIdentityScript();
      const active =
        token && token.expiresAt > Date.now() + 30_000 ? token : await requestDriveAccessToken(id);
      setToken(active);
      updateSettings({ driveClientId: id });

      const source = { transactions, products, financeEntries, payrolls, notes, stampCards };
      const keys = dataset === 'all' ? BACKUP_DATASETS.map((item) => item.key) : [dataset];
      const convertToSheet = settings.driveBackupFormat === 'sheet';
      const saved: { name: string; url?: string }[] = [];

      for (const key of keys) {
        const file = buildBackupFile(key, source);
        const result = await uploadCsvToDrive({
          accessToken: active.accessToken,
          fileName: file.fileName,
          csv: rowsToCsv(file.rows, file.columns),
          convertToSheet,
        });
        saved.push({ name: result.name, url: result.webViewLink });
      }

      updateSettings({ driveLastBackupAt: new Date().toISOString() });
      setLinks(saved);
      setNote(
        `${saved.length} file tersimpan di Google Drive${
          convertToSheet ? ' sebagai Google Sheets' : ' sebagai CSV'
        }. Izin drive.file hanya memberi akses ke file yang dibuat aplikasi ini.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card drive-card">
      <div className="card-head">
        <div>
          <div className="card-title">
            Cadangan Google Drive / Sheets <em>(opsional)</em>
          </div>
          <div className="page-sub">
            Kirim data toko ke akun Google Anda sendiri. Tidak ada server perantara — file diunggah
            langsung dari browser.
          </div>
        </div>
        <span className={`badge ${connected ? 'badge-green' : 'badge-gray'}`}>
          {connected ? 'Terhubung' : 'Belum terhubung'}
        </span>
      </div>

      <div className="card-body drive-body">
        <div className="drive-connect">
          <label className="field">
            <span>OAuth Client ID (Web application)</span>
            <input
              value={clientId}
              onChange={(event) => {
                setClientId(event.target.value);
                setError('');
              }}
              placeholder="1234567890-abc123.apps.googleusercontent.com"
              aria-label="Google OAuth Client ID"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <div className="drive-connect-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void connect()}
              disabled={busy !== null}
            >
              <Icon name="user" size={14} />{' '}
              {busy === 'connect'
                ? 'Menghubungkan…'
                : connected
                  ? 'Hubungkan ulang'
                  : 'Hubungkan Google Drive'}
            </button>
            {connected && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setToken(null);
                  setNote('Koneksi Google diputus di perangkat ini. File di Drive tetap aman.');
                }}
                disabled={busy !== null}
              >
                Putuskan
              </button>
            )}
          </div>
        </div>

        <div className="form-grid drive-target">
          <label className="field">
            <span>Data yang dicadangkan</span>
            <select
              value={dataset}
              onChange={(event) => setDataset(event.target.value as 'all' | BackupDatasetKey)}
              aria-label="Pilih data yang dicadangkan"
            >
              <option value="all">Semua data (6 file)</option>
              {BACKUP_DATASETS.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Format tujuan</span>
            <select
              value={settings.driveBackupFormat}
              onChange={(event) =>
                updateSettings({ driveBackupFormat: event.target.value as 'sheet' | 'csv' })
              }
              aria-label="Format file cadangan"
            >
              <option value="sheet">Google Sheets</option>
              <option value="csv">CSV (text/csv)</option>
            </select>
          </label>
        </div>

        <div className="drive-actions">
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => void backupNow()}
            disabled={busy !== null}
          >
            <Icon name="upload" size={14} />{' '}
            {busy === 'backup' ? 'Mengunggah…' : 'Cadangkan sekarang'}
          </button>
          <span className="drive-last">
            Cadangan terakhir:{' '}
            {settings.driveLastBackupAt ? formatDateTime(settings.driveLastBackupAt) : 'belum pernah'}
          </span>
        </div>

        <div className="drive-auto">
          <div>
            <strong>Cadangan otomatis harian</strong>
            <div className="page-sub">
              Saat aplikasi dibuka dan sudah 24 jam sejak cadangan terakhir, data dikirim diam-diam
              memakai izin yang sama.
            </div>
          </div>
          <button
            type="button"
            className={`giveaway-switch ${settings.driveAutoBackup ? 'on' : ''}`}
            aria-pressed={settings.driveAutoBackup}
            onClick={() => updateSettings({ driveAutoBackup: !settings.driveAutoBackup })}
            disabled={!settings.driveClientId}
            title={
              settings.driveClientId
                ? undefined
                : 'Simpan Client ID dan hubungkan akun Google terlebih dahulu'
            }
          >
            <span className="giveaway-knob" />
            {settings.driveAutoBackup ? 'Aktif' : 'Nonaktif'}
          </button>
        </div>

        {error && (
          <div className="alert alert-danger" role="alert">
            <Icon name="alert" size={16} /> {error}
          </div>
        )}
        {note && (
          <div className="alert alert-success" role="status">
            <Icon name="check" size={16} /> {note}
          </div>
        )}
        {links.length > 0 && (
          <div className="drive-links">
            {links.map((item) => (
              <span key={item.name}>
                <Icon name="download" size={13} />{' '}
                {item.url ? (
                  <a href={item.url} target="_blank" rel="noreferrer">
                    {item.name}
                  </a>
                ) : (
                  item.name
                )}
              </span>
            ))}
          </div>
        )}

        <details className="drive-guide">
          <summary>Panduan singkat: Client ID &amp; Authorized JavaScript Origins</summary>
          <ol>
            {DRIVE_SETUP_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className="drive-origin">
            <span>Origin aplikasi ini (tempel apa adanya di Authorized JavaScript origins)</span>
            <code>{window.location.origin}</code>
          </div>
          <p className="field-note">
            Dimuat dari <code>{GIS_SCRIPT_SRC}</code> (Google Identity Services); REST Drive v3
            dipanggil dengan <code>fetch</code> mengikuti pustaka resmi{' '}
            <a href={GAPI_CLIENT_REFERENCE} target="_blank" rel="noreferrer">
              google-api-javascript-client
            </a>
            . Scope yang diminta hanya <code>{DRIVE_FILE_SCOPE}</code> — aplikasi tidak bisa membaca
            file Drive lain milik Anda.
          </p>
          <p className="field-note">
            Jika muncul “origin mismatch”, berarti origin di atas belum terdaftar pada OAuth Client
            ID. Tambahkan lewat Credentials → OAuth 2.0 Client IDs → Authorized JavaScript origins,
            lalu tunggu beberapa menit.
          </p>
        </details>
      </div>
    </section>
  );
}
