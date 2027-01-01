import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from '../state/store';
import { useThemeColors } from '../lib/theme';
import { useAuth } from '../lib/useAuth';
import {
  completeBiometricSignIn,
  PASSWORD_POLICY_TEXT,
  recoverPassword,
  signIn,
} from '../lib/auth';
import { biometricSupport, readBiometric, verifyBiometric } from '../lib/biometric';
import { Icon } from './Icons';
import { MotionSprite } from './MotionSprite';

/**
 * Gerbang login aplikasi kasir. Tampilan mirror pelanggan/dapur tidak memakai
 * layar ini; hanya aplikasi kasir yang butuh akun.
 */
export function LoginScreen() {
  const { settings } = useStore();
  useThemeColors(settings);
  const auth = useAuth();

  const [username, setUsername] = useState(auth.username || auth.record?.username || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bioSupported, setBioSupported] = useState(false);
  const [bioReason, setBioReason] = useState('');
  const [biometric, setBiometric] = useState(() => readBiometric());
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recCode, setRecCode] = useState('');
  const [recPass, setRecPass] = useState('');
  const [recConfirm, setRecConfirm] = useState('');
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState('');
  const [recNote, setRecNote] = useState('');

  useEffect(() => {
    let cancelled = false;
    void biometricSupport().then((result) => {
      if (cancelled) return;
      setBioSupported(result.ok);
      setBioReason(result.reason);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setBiometric(readBiometric());
    setUsername((prev) => prev || auth.username);
  }, [auth.signedIn, auth.username]);

  const bioReady = Boolean(
    bioSupported &&
      biometric?.enabled &&
      biometric.username.toLowerCase() === auth.username.toLowerCase(),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Username dan password wajib diisi.');
      return;
    }
    const result = signIn(username, password);
    if (!result.ok) setError(result.error);
  }

  /** Lupa password: kode TOTP akun menggantikan password lama. */
  async function resetPassword() {
    setRecError('');
    setRecNote('');
    if (recPass !== recConfirm) {
      setRecError('Konfirmasi password baru belum sama.');
      return;
    }
    setRecBusy(true);
    const result = await recoverPassword(recCode, recPass);
    setRecBusy(false);
    if (!result.ok) {
      setRecError(result.error);
      return;
    }
    setRecoverOpen(false);
    setRecCode('');
    setRecPass('');
    setRecConfirm('');
    setPassword('');
    setRecNote('Password berhasil diperbarui. Silakan masuk dengan password baru.');
  }

  async function loginWithBiometric() {
    if (!biometric) return;
    setBusy(true);
    setError('');
    const result = await verifyBiometric(biometric);
    setBusy(false);
    if (result.ok) {
      completeBiometricSignIn();
      return;
    }
    setError(result.error);
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          {settings.qrisLogo ? (
            <div className="brand-mark">
              <img src={settings.qrisLogo} alt="Logo toko" />
            </div>
          ) : (
            <MotionSprite motion="idle" size={58} animated={settings.animationsEnabled} />
          )}
          <div>
            <div className="auth-title">Masuk ke Kasir Pro Gen Z</div>
            <div className="auth-sub">{settings.name} • Point of Sale</div>
          </div>
        </div>

        <div className="auth-secure" role="status">
          <Icon name="shield" size={15} /> Web ini aktif Ter encrypt secara sempurna.
        </div>

        <form className="auth-form" onSubmit={submit}>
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
              placeholder="username"
              aria-label="Username"
              autoFocus
            />
          </label>

          <label className="field">
            <span>Password</span>
            <div className="auth-pass">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError('');
                }}
                autoComplete="current-password"
                placeholder="password"
                aria-label="Password"
              />
              <button
                type="button"
                className="eye-btn"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                aria-pressed={showPassword}
                title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
          </label>

          {error && (
            <div className="alert alert-danger" role="alert">
              <Icon name="alert" size={15} /> {error}
            </div>
          )}

          <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={busy}>
            <Icon name="logout" size={17} /> Masuk
          </button>
        </form>

        {recNote && (
          <div className="alert alert-success" role="status">
            <Icon name="check" size={15} /> {recNote}
          </div>
        )}

        {recoverOpen && (
          <form
            className="recovery-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void resetPassword();
            }}
          >
            <div className="recovery-head">
              <strong>Pulihkan password dengan TOTP</strong>
              <span>
                Masukkan kode 6 angka dari aplikasi authenticator akun <strong>{auth.username}</strong>, lalu
                tentukan password baru.
              </span>
            </div>
            <label className="field">
              <span>Kode TOTP</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={recCode}
                onChange={(event) => {
                  setRecCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setRecError('');
                }}
                aria-label="Kode TOTP pemulihan password"
              />
            </label>
            <label className="field">
              <span>Password baru</span>
              <input
                type={showPassword ? 'text' : 'password'}
                value={recPass}
                onChange={(event) => {
                  setRecPass(event.target.value);
                  setRecError('');
                }}
                autoComplete="new-password"
                aria-label="Password baru hasil pemulihan"
              />
              <span className="field-note">{PASSWORD_POLICY_TEXT}</span>
            </label>
            <label className="field">
              <span>Ulangi password baru</span>
              <input
                type={showPassword ? 'text' : 'password'}
                value={recConfirm}
                onChange={(event) => {
                  setRecConfirm(event.target.value);
                  setRecError('');
                }}
                autoComplete="new-password"
                aria-label="Ulangi password baru hasil pemulihan"
              />
            </label>
            {recError && (
              <div className="alert alert-danger" role="alert">
                <Icon name="alert" size={15} /> {recError}
              </div>
            )}
            <div className="form-actions">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={recBusy || recCode.length !== 6}
              >
                <Icon name="check" size={16} /> {recBusy ? 'Memeriksa…' : 'Simpan password baru'}
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  setRecoverOpen(false);
                  setRecError('');
                }}
              >
                Batal
              </button>
            </div>
            <div className="field-note">
              {auth.record?.totp
                ? 'Kode berlaku ±30 detik dan hanya bisa dipakai sekali.'
                : 'TOTP belum aktif. Masuk dulu ke kasir, lalu aktifkan di Pengaturan → Akun & Keamanan.'}
            </div>
          </form>
        )}

        <div className="auth-recover-toggle">
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              setRecoverOpen((value) => !value);
              setRecError('');
              setRecNote('');
            }}
          >
            Lupa password?
          </button>
        </div>

        {bioReady && (
          <button className="btn btn-soft btn-block auth-bio" type="button" onClick={loginWithBiometric} disabled={busy}>
            <Icon name="fingerprint" size={18} /> Masuk dengan sidik jari / biometrik
          </button>
        )}

        {!bioSupported && bioReason && <div className="auth-note">{bioReason}</div>}

        {auth.record?.isDefault && (
          <div className="hint-box">
            Akun bawaan: <strong>userme1</strong> / <strong>passme1234</strong>. Ganti username &amp; password di
            Pengaturan → Akun &amp; Keamanan agar layar ini tidak lagi memakai akun awal.
          </div>
        )}

        <div className="auth-foot">
          Data toko tetap tersimpan di perangkat ini. Tekan “Tampilkan password” untuk memeriksa ketikan.
        </div>
      </div>
    </div>
  );
}
