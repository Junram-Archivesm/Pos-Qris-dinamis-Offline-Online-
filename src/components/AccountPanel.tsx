import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from '../state/store';
import { useAuth } from '../lib/useAuth';
import {
  changeCredentials,
  disableTotp,
  enableTotp,
  signOut,
  startTotpSetup,
  PASSWORD_POLICY_TEXT,
} from '../lib/auth';
import { changePin, PIN_LENGTH, pinIsDefault } from '../lib/pin';
import { formatSecret } from '../lib/totp';
import { renderQrDataUrl } from '../lib/qrRender';
import {
  biometricSupport,
  clearBiometric,
  enrollBiometric,
  readBiometric,
  saveBiometric,
  type BiometricState,
} from '../lib/biometric';
import { clearFaceId, readFaceId, type FaceIdState } from '../lib/faceId';
import { Icon } from './Icons';
import { FaceIdPanel } from './FaceIdPanel';

/** Kartu Pengaturan untuk akun login, ubah kredensial, dan biometrik. */
export function AccountPanel() {
  const auth = useAuth();
  const { settings, updateSettings } = useStore();
  const [username, setUsername] = useState(auth.username);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [biometric, setBiometric] = useState<BiometricState | null>(() => readBiometric());
  const [bioBusy, setBioBusy] = useState(false);
  const [bioError, setBioError] = useState('');
  const [support, setSupport] = useState<{ ok: boolean; reason: string }>({
    ok: false,
    reason: 'Memeriksa sensor perangkat…',
  });
  const [pinCurrent, setPinCurrent] = useState('');
  const [pinNext, setPinNext] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinNote, setPinNote] = useState('');
  const [pinDefault, setPinDefault] = useState(() => pinIsDefault());
  const [totpActive, setTotpActive] = useState(Boolean(auth.record?.totp));
  const [totpSetup, setTotpSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [totpQr, setTotpQr] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpError, setTotpError] = useState('');
  const [totpNote, setTotpNote] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disabling, setDisabling] = useState(false);
  const [faceId, setFaceId] = useState<FaceIdState | null>(() => readFaceId());
  const [facePanel, setFacePanel] = useState(false);
  const [faceNote, setFaceNote] = useState('');
  const [faceError, setFaceError] = useState('');

  useEffect(() => {
    setUsername(auth.username);
    setBiometric(readBiometric());
    setFaceId(readFaceId());
    setTotpActive(Boolean(auth.record?.totp));
  }, [auth.username, auth.record?.totp?.enabledAt]);

  useEffect(() => {
    let cancelled = false;
    void biometricSupport().then((result) => {
      if (!cancelled) setSupport(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const bioActive = Boolean(biometric?.enabled && biometric.username === auth.username);
  const faceActive = Boolean(
    faceId?.registered && faceId.username.toLowerCase() === auth.username.toLowerCase(),
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNote('');
    if (!current) {
      setError('Masukkan password saat ini untuk menyimpan perubahan.');
      return;
    }
    if (next && next !== confirm) {
      setError('Konfirmasi password baru belum sama.');
      return;
    }
    setBusy(true);
    const result = await changeCredentials({ currentPassword: current, username, newPassword: next });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCurrent('');
    setNext('');
    setConfirm('');
    setNote('Akun tersimpan di perangkat ini dan di server lokal.');
    setBiometric(readBiometric());
  }

  function savePin() {
    setPinError('');
    setPinNote('');
    if (!pinCurrent) {
      setPinError('Masukkan PIN saat ini untuk mengganti PIN.');
      return;
    }
    if (pinNext !== pinConfirm) {
      setPinError('Ulangi PIN baru belum sama.');
      return;
    }
    setPinBusy(true);
    const result = changePin(pinCurrent, pinNext);
    setPinBusy(false);
    if (!result.ok) {
      setPinError(result.error);
      return;
    }
    setPinCurrent('');
    setPinNext('');
    setPinConfirm('');
    setPinDefault(pinIsDefault());
    setPinNote('PIN buka kasir tersimpan di perangkat ini.');
  }

  async function toggleBiometric() {
    setBioBusy(true);
    setBioError('');
    if (bioActive) {
      clearBiometric();
      setBiometric(null);
      setBioBusy(false);
      return;
    }
    const result = await enrollBiometric(auth.username);
    setBioBusy(false);
    if (!result.ok) {
      setBioError(result.error);
      return;
    }
    const saved: BiometricState = {
      enabled: true,
      credentialId: result.credentialId,
      username: auth.username,
      updatedAt: Date.now(),
    };
    saveBiometric(saved);
    setBiometric(saved);
  }

  async function beginTotp() {
    setTotpError('');
    setTotpNote('');
    const setup = startTotpSetup();
    setTotpSetup(setup);
    setTotpCode('');
    setTotpQr('');
    try {
      setTotpQr(await renderQrDataUrl(setup.uri, 220, { margin: 1 }));
    } catch {
      setTotpQr('');
    }
  }

  async function confirmTotp() {
    if (!totpSetup) return;
    setTotpBusy(true);
    setTotpError('');
    const result = await enableTotp(totpSetup.secret, totpCode);
    setTotpBusy(false);
    if (!result.ok) {
      setTotpError(result.error);
      return;
    }
    setTotpActive(true);
    setTotpSetup(null);
    setTotpQr('');
    setTotpCode('');
    setTotpNote('TOTP aktif. Simpan aplikasi authenticator Anda untuk pemulihan password & PIN.');
  }

  async function stopTotp() {
    setDisabling(true);
    setTotpError('');
    const result = await disableTotp(disableCode);
    setDisabling(false);
    if (!result.ok) {
      setTotpError(result.error);
      return;
    }
    setTotpActive(false);
    setDisableCode('');
    setTotpNote('Pemulihan TOTP dimatikan.');
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Akun &amp; Keamanan</div>
          <div className="page-sub">
            Login kasir dengan username dan password. Kredensial disimpan sebagai hash di perangkat ini dan di
            server lokal.
          </div>
        </div>
        <span className={`badge ${auth.record?.isDefault ? 'badge-amber' : 'badge-green'}`}>
          {auth.record?.isDefault ? 'Password bawaan' : 'Password kustom'}
        </span>
      </div>
      <div className="card-body">
        <div className="account-grid">
          <div className="backend-cell">
            <span>Username aktif</span>
            <strong>{auth.username || '—'}</strong>
          </div>
          <div className="backend-cell">
            <span>Sinkron server</span>
            <strong>{auth.pending ? 'Belum tersinkron' : 'Tersimpan'}</strong>
          </div>
        </div>

        <form className="account-form" onSubmit={save}>
          <label className="field">
            <span>Username</span>
            <input
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setError('');
              }}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Username baru"
            />
            <span className="field-note">3–32 karakter: huruf, angka, titik, garis bawah, atau strip.</span>
          </label>

          <label className="field">
            <span>Password saat ini</span>
            <div className="auth-pass">
              <input
                type={showCurrent ? 'text' : 'password'}
                value={current}
                onChange={(event) => {
                  setCurrent(event.target.value);
                  setError('');
                }}
                autoComplete="current-password"
                aria-label="Password saat ini"
              />
              <button
                type="button"
                className="eye-btn"
                onClick={() => setShowCurrent((value) => !value)}
                aria-label={showCurrent ? 'Sembunyikan password saat ini' : 'Tampilkan password saat ini'}
                title={showCurrent ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                <Icon name={showCurrent ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
          </label>

          <div className="form-grid">
            <label className="field">
              <span>Password baru</span>
              <div className="auth-pass">
                <input
                  type={showNext ? 'text' : 'password'}
                  value={next}
                  onChange={(event) => {
                    setNext(event.target.value);
                    setError('');
                  }}
                  autoComplete="new-password"
                  placeholder="Kosongkan bila tetap"
                  aria-label="Password baru"
                />
                <button
                  type="button"
                  className="eye-btn"
                  onClick={() => setShowNext((value) => !value)}
                  aria-label={showNext ? 'Sembunyikan password baru' : 'Tampilkan password baru'}
                  title={showNext ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  <Icon name={showNext ? 'eyeOff' : 'eye'} size={17} />
                </button>
              </div>
              <span className="field-note">{PASSWORD_POLICY_TEXT}</span>
            </label>

            <label className="field">
              <span>Ulangi password baru</span>
              <input
                type={showNext ? 'text' : 'password'}
                value={confirm}
                onChange={(event) => {
                  setConfirm(event.target.value);
                  setError('');
                }}
                autoComplete="new-password"
                aria-label="Ulangi password baru"
              />
            </label>
          </div>

          {error && (
            <div className="alert alert-danger" role="alert">
              <Icon name="alert" size={15} /> {error}
            </div>
          )}
          {note && (
            <div className="alert alert-success" role="status">
              <Icon name="check" size={15} /> {note}
            </div>
          )}
          {auth.pending && (
            <div className="hint-box">
              Perubahan akun tersimpan di perangkat ini, tetapi server lokal belum terjangkau. Perubahan akan
              dikirim otomatis saat server kembali online.
            </div>
          )}

          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>
              <Icon name="check" size={16} /> {busy ? 'Menyimpan…' : 'Simpan akun'}
            </button>
          </div>
        </form>

        <div className="giveaway-settings account-faceid">
          <div className="giveaway-settings-head">
            <div>
              <strong>Face ID (pengenalan wajah)</strong>
              <span>
                Aktif secara default. Setelah PIN benar, wajah didaftarkan (wajib bila belum ada) atau
                diverifikasi dengan gesture gerak mata (kedip) dan gerak bibir. Matikan switch untuk
                menggantinya dengan sidik jari / biometrik.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.faceIdEnabled}
              className={`giveaway-switch ${settings.faceIdEnabled ? 'on' : ''}`}
              onClick={() => updateSettings({ faceIdEnabled: !settings.faceIdEnabled })}
            >
              <span className="giveaway-knob" />
              {settings.faceIdEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
          <div className="account-grid">
            <div className="backend-cell">
              <span>Status Face ID</span>
              <strong>{faceActive ? 'Terdaftar di perangkat ini' : 'Belum terdaftar'}</strong>
            </div>
            <div className="backend-cell">
              <span>Pengenalan wajah setelah PIN</span>
              <strong>{settings.faceIdEnabled ? 'Face ID + gerak mata & bibir' : 'Sidik jari / biometrik'}</strong>
            </div>
          </div>
          {facePanel ? (
            <FaceIdPanel
              mode="register"
              username={auth.username}
              onSuccess={() => {
                setFacePanel(false);
                setFaceId(readFaceId());
                setFaceError('');
                setFaceNote('Face ID berhasil didaftarkan di perangkat ini.');
              }}
              onCancel={() => setFacePanel(false)}
            />
          ) : (
            <div className="form-actions">
              <button
                className="btn btn-soft"
                type="button"
                onClick={() => {
                  setFacePanel(true);
                  setFaceError('');
                  setFaceNote('');
                }}
              >
                <Icon name="scan" size={16} /> {faceActive ? 'Daftar ulang Face ID' : 'Daftar Face ID'}
              </button>
              {faceActive && (
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => {
                    clearFaceId();
                    setFaceId(null);
                    setFaceNote('Face ID dihapus dari perangkat ini.');
                  }}
                >
                  <Icon name="trash" size={16} /> Hapus Face ID
                </button>
              )}
            </div>
          )}
          {faceError && (
            <div className="alert alert-warn" role="alert">
              <Icon name="alert" size={15} /> {faceError}
            </div>
          )}
          {faceNote && (
            <div className="alert alert-success" role="status">
              <Icon name="check" size={15} /> {faceNote}
            </div>
          )}
          <div className="field-note">
            Template wajah disimpan lokal di perangkat ini dan tidak ikut sinkron. Saat Face ID aktif, daftar
            Face ID wajib setelah PIN. Bila kamera tidak tersedia, gunakan sidik jari atau matikan Face ID.
          </div>
        </div>

        <div className="giveaway-settings account-bio">
          <div className="giveaway-settings-head">
            <div>
              <strong>Sidik jari / biometrik (pengganti Face ID)</strong>
              <span>
                {support.ok
                  ? 'Dipakai setelah PIN saat Face ID dinonaktifkan. Bisa juga untuk login cepat.'
                  : support.reason}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={bioActive}
              className={`giveaway-switch ${bioActive ? 'on' : ''}`}
              onClick={() => void toggleBiometric()}
              disabled={bioBusy || (!support.ok && !bioActive)}
            >
              <span className="giveaway-knob" />
              {bioActive ? 'Aktif' : bioBusy ? 'Menunggu…' : 'Nonaktif'}
            </button>
          </div>
          {bioError && (
            <div className="alert alert-warn" role="alert">
              <Icon name="alert" size={15} /> {bioError}
            </div>
          )}
          <div className="field-note">
            Biometrik terikat ke perangkat ini saja dan hanya berjalan di HTTPS atau localhost. Matikan sakelar
            untuk kembali memakai password manual.
          </div>
        </div>

        <div className="giveaway-settings account-pin">
          <div className="giveaway-settings-head">
            <div>
              <strong>PIN buka kasir</strong>
              <span>
                Diminta setiap login sebelum layar kasir terbuka. Setelah PIN, verifikasi dilanjutkan dengan
                Face ID (bawaan aktif) atau sidik jari bila Face ID dimatikan.
              </span>
            </div>
            <span className={`badge ${pinDefault ? 'badge-amber' : 'badge-green'}`}>
              {pinDefault ? 'PIN bawaan' : 'PIN kustom'}
            </span>
          </div>

          <form
            className="account-pin-form"
            onSubmit={(event) => {
              event.preventDefault();
              savePin();
            }}
          >
          <div className="form-grid">
            <label className="field">
              <span>PIN saat ini</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={PIN_LENGTH}
                value={pinCurrent}
                onChange={(event) => {
                  setPinCurrent(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
                  setPinError('');
                }}
                aria-label="PIN saat ini"
              />
            </label>
            <label className="field">
              <span>PIN baru</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={PIN_LENGTH}
                value={pinNext}
                onChange={(event) => {
                  setPinNext(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
                  setPinError('');
                }}
                aria-label="PIN baru"
              />
            </label>
            <label className="field">
              <span>Ulangi PIN baru</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={PIN_LENGTH}
                value={pinConfirm}
                onChange={(event) => {
                  setPinConfirm(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
                  setPinError('');
                }}
                aria-label="Ulangi PIN baru"
              />
            </label>
          </div>
          <span className="field-note">{PIN_LENGTH} angka. PIN hanya berlaku di perangkat ini.</span>

          {pinError && (
            <div className="alert alert-danger" role="alert">
              <Icon name="alert" size={15} /> {pinError}
            </div>
          )}
          {pinNote && (
            <div className="alert alert-success" role="status">
              <Icon name="check" size={15} /> {pinNote}
            </div>
          )}

          <div className="form-actions">
            <button className="btn btn-soft" type="submit" disabled={pinBusy}>
              <Icon name="check" size={16} /> {pinBusy ? 'Menyimpan…' : 'Simpan PIN'}
            </button>
          </div>
          </form>
        </div>

        <div className="giveaway-settings account-totp">
          <div className="giveaway-settings-head">
            <div>
              <strong>Pemulihan password &amp; PIN (TOTP)</strong>
              <span>
                Kode 6 angka dari aplikasi authenticator menggantikan password atau PIN yang lupa — tanpa
                menghapus data toko.
              </span>
            </div>
            <span className={`badge ${totpActive ? 'badge-green' : 'badge-amber'}`}>
              {totpActive ? 'Aktif' : 'Belum aktif'}
            </span>
          </div>

          {!totpActive && !totpSetup && (
            <div className="form-actions">
              <button className="btn btn-soft" type="button" onClick={() => void beginTotp()}>
                <Icon name="fingerprint" size={16} /> Aktifkan TOTP
              </button>
            </div>
          )}

          {totpSetup && (
            <div className="totp-setup">
              {totpQr && <img src={totpQr} alt="QR TOTP" className="totp-qr" />}
              <div className="totp-copy">
                <span className="field-note">
                  Pindai QR ini dengan Google Authenticator / Aegis / Microsoft Authenticator, atau ketik
                  secret di bawah bila kamera tidak tersedia.
                </span>
                <code className="totp-secret">{formatSecret(totpSetup.secret)}</code>
                <label className="field">
                  <span>Kode 6 angka dari aplikasi</span>
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totpCode}
                    onChange={(event) => {
                      setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                      setTotpError('');
                    }}
                    aria-label="Kode TOTP"
                  />
                </label>
                <div className="form-actions">
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={() => void confirmTotp()}
                    disabled={totpBusy || totpCode.length !== 6}
                  >
                    <Icon name="check" size={16} /> {totpBusy ? 'Memeriksa…' : 'Aktifkan'}
                  </button>
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => {
                      setTotpSetup(null);
                      setTotpQr('');
                      setTotpCode('');
                    }}
                  >
                    Batal
                  </button>
                </div>
              </div>
            </div>
          )}

          {totpActive && !totpSetup && (
            <div className="totp-disable">
              <label className="field">
                <span>Matikan TOTP (masukkan kode saat ini)</span>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={disableCode}
                  onChange={(event) => {
                    setDisableCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                    setTotpError('');
                  }}
                  aria-label="Kode TOTP untuk mematikan"
                />
              </label>
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => void stopTotp()}
                disabled={disabling || disableCode.length !== 6}
              >
                Matikan
              </button>
            </div>
          )}

          {totpError && (
            <div className="alert alert-danger" role="alert">
              <Icon name="alert" size={15} /> {totpError}
            </div>
          )}
          {totpNote && (
            <div className="alert alert-success" role="status">
              <Icon name="check" size={15} /> {totpNote}
            </div>
          )}

          <div className="field-note">
            Secret ikut tersimpan di server lokal agar pemulihan bisa dipakai dari perangkat lain. Jangan
            bagikan secret atau kode 6 angka ke siapa pun.
          </div>
        </div>

        <div className="form-actions">
          <button className="btn btn-ghost" type="button" onClick={() => signOut()}>
            <Icon name="logout" size={16} /> Keluar dari akun
          </button>
        </div>
      </div>
    </section>
  );
}
