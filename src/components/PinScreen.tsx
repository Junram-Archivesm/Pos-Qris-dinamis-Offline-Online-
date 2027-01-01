import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { useThemeColors } from '../lib/theme';
import { useAuth } from '../lib/useAuth';
import { signOut, verifyRecoveryCode } from '../lib/auth';
import { DEFAULT_PIN, PIN_LENGTH, pinIsDefault, setPinDirect, verifyPin } from '../lib/pin';
import { biometricSupport, readBiometric, verifyBiometric } from '../lib/biometric';
import { faceIdForUser } from '../lib/faceId';
import { recordActivity } from '../lib/activityLog';
import { Icon } from './Icons';
import { FaceIdPanel } from './FaceIdPanel';
import { MotionSprite } from './MotionSprite';

/**
 * Gerbang PIN setelah login: kasir harus memasukkan PIN 6 angka atau memakai
 * sidik jari / Face ID sebelum layar kasir terbuka.
 */
export function PinScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const { settings, updateSettings } = useStore();
  useThemeColors(settings);
  const auth = useAuth();

  const [digits, setDigits] = useState('');
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [bioSupported, setBioSupported] = useState(false);
  const [biometric] = useState(() => readBiometric());
  const [defaultPin, setDefaultPin] = useState(() => pinIsDefault());
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recCode, setRecCode] = useState('');
  const [recPin, setRecPin] = useState('');
  const [recConfirm, setRecConfirm] = useState('');
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState('');
  const [recNote, setRecNote] = useState('');
  const [faceStep, setFaceStep] = useState<'idle' | 'register' | 'verify'>('idle');

  useEffect(() => {
    let cancelled = false;
    void biometricSupport().then((result) => {
      if (!cancelled) setBioSupported(result.ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const canUseBiometric = Boolean(
    bioSupported &&
      biometric?.enabled &&
      biometric.username.toLowerCase() === auth.username.toLowerCase(),
  );

  function submit(pin: string) {
    if (pin.length !== PIN_LENGTH) {
      setError(`Masukkan ${PIN_LENGTH} angka PIN.`);
      return;
    }
    setBusy(true);
    const ok = verifyPin(pin);
    setBusy(false);
    if (!ok) {
      recordActivity({ action: 'PIN salah', tone: 'warn', actor: auth.username });
      setError('PIN salah. Coba lagi.');
      setDigits('');
      if (settings.animationsEnabled) setShake((value) => value + 1);
      return;
    }
    if (settings.faceIdEnabled) {
      const saved = faceIdForUser(auth.username);
      recordActivity({ action: 'PIN benar', tone: 'success', actor: auth.username });
      setDigits('');
      setFaceStep(saved ? 'verify' : 'register');
      return;
    }
    recordActivity({ action: 'Buka kunci PIN', tone: 'success', actor: auth.username });
    if (canUseBiometric) {
      setDigits('');
      void unlockWithBiometric();
      return;
    }
    onUnlocked();
  }

  function finishFaceId() {
    recordActivity({
      action: faceStep === 'register' ? 'Daftar Face ID' : 'Buka kunci Face ID',
      tone: 'success',
      actor: auth.username,
    });
    setFaceStep('idle');
    onUnlocked();
  }

  async function fallbackFromFaceId() {
    if (canUseBiometric && biometric) {
      await unlockWithBiometric();
      return;
    }
    // Kamera tidak tersedia dan sidik jari belum terdaftar: matikan Face ID
    // agar pengguna bisa memakai PIN saja.
    updateSettings({ faceIdEnabled: false });
    recordActivity({ action: 'Buka kunci tanpa Face ID', tone: 'warn', actor: auth.username });
    setFaceStep('idle');
    onUnlocked();
  }

  // Getarkan kartu setiap PIN salah. Animasi diulang dari awal walau salah
  // berkali-kali berturut-turut, dan kartu tidak perlu dipasang ulang.
  useEffect(() => {
    if (shake === 0) return;
    const card = cardRef.current;
    if (!card) return;
    card.classList.remove('is-shaking');
    void card.offsetWidth;
    card.classList.add('is-shaking');
  }, [shake]);

  function press(key: string) {
    if (busy) return;
    setError('');
    if (key === 'back') {
      setDigits((value) => value.slice(0, -1));
      return;
    }
    if (key === 'ok') {
      submit(digits);
      return;
    }
    setDigits((value) => (value.length >= PIN_LENGTH ? value : `${value}${key}`));
  }

  /** Pulihkan PIN dengan kode TOTP akun (tanpa PIN lama). */
  async function recoverPin() {
    setRecError('');
    setRecNote('');
    if (recPin.length !== PIN_LENGTH) {
      setRecError(`PIN baru harus ${PIN_LENGTH} angka.`);
      return;
    }
    if (recPin !== recConfirm) {
      setRecError('Ulangi PIN baru belum sama.');
      return;
    }
    setRecBusy(true);
    const check = await verifyRecoveryCode(recCode);
    if (!check.ok) {
      setRecBusy(false);
      setRecError(check.error);
      return;
    }
    const result = setPinDirect(recPin);
    setRecBusy(false);
    if (!result.ok) {
      setRecError(result.error);
      return;
    }
    setRecoverOpen(false);
    setRecCode('');
    setRecPin('');
    setRecConfirm('');
    setDigits('');
    setDefaultPin(pinIsDefault());
    setRecNote('PIN baru tersimpan di perangkat ini. Silakan buka kasir dengan PIN tersebut.');
  }

  async function unlockWithBiometric() {
    if (!biometric) return;
    setBusy(true);
    setError('');
    const result = await verifyBiometric(biometric);
    setBusy(false);
    if (result.ok) {
      recordActivity({ action: 'Buka kunci biometrik', tone: 'success', actor: auth.username });
      onUnlocked();
      return;
    }
    setError(result.error);
  }

  return (
    <div className="auth-page pin-page">
      <div
        className="auth-card pin-card"
        ref={cardRef}
        onAnimationEnd={() => cardRef.current?.classList.remove('is-shaking')}
      >
        <div className="auth-brand">
          <MotionSprite motion="idle" size={54} animated={settings.animationsEnabled} />
          <div>
            <div className="auth-title">Buka Kasir</div>
            <div className="auth-sub">
              {settings.name} • {auth.username}
            </div>
          </div>
        </div>

        {faceStep !== 'idle' ? (
          <FaceIdPanel
            mode={faceStep}
            username={auth.username}
            onSuccess={finishFaceId}
            onCancel={() => {
              setFaceStep('idle');
              setDigits('');
              setError('');
            }}
            onFallback={() => void fallbackFromFaceId()}
            fallbackLabel={canUseBiometric ? 'Pakai sidik jari' : 'Matikan Face ID & buka'}
          />
        ) : (
        <>
        <div className="pin-dots" role="status" aria-label={`PIN ${digits.length} dari ${PIN_LENGTH} angka`}>
          {Array.from({ length: PIN_LENGTH }, (_, index) => (
            <span key={index} className={`pin-dot ${index < digits.length ? 'filled' : ''}`} />
          ))}
        </div>

        {error && (
          <div className="alert alert-danger" role="alert">
            <Icon name="alert" size={15} /> {error}
          </div>
        )}

        <div className="pin-pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
            <button key={key} type="button" className="pin-key" onClick={() => press(key)} aria-label={key}>
              {key}
            </button>
          ))}
          <button type="button" className="pin-key pin-key-soft" onClick={() => press('back')} aria-label="Hapus angka">
            <Icon name="close" size={16} />
          </button>
          <button type="button" className="pin-key" onClick={() => press('0')} aria-label="0">
            0
          </button>
          <button
            type="button"
            className="pin-key pin-key-ok"
            onClick={() => press('ok')}
            aria-label="Buka kasir"
            disabled={busy || digits.length === 0}
          >
            <Icon name="check" size={18} />
          </button>
        </div>

        {!settings.faceIdEnabled && canUseBiometric && (
          <button className="btn btn-soft btn-block" type="button" onClick={unlockWithBiometric} disabled={busy}>
            <Icon name="fingerprint" size={18} /> Buka dengan sidik jari
          </button>
        )}

        {defaultPin && (
          <div className="hint-box">
            PIN bawaan masih <strong>{DEFAULT_PIN}</strong>. Ganti lewat Pengaturan → Akun &amp; Keamanan.
          </div>
        )}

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
              void recoverPin();
            }}
          >
            <div className="recovery-head">
              <strong>Pulihkan PIN dengan TOTP</strong>
              <span>Masukkan kode 6 angka dari aplikasi authenticator akun {auth.username}.</span>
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
                aria-label="Kode TOTP pemulihan PIN"
              />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>PIN baru</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={PIN_LENGTH}
                  value={recPin}
                  onChange={(event) => {
                    setRecPin(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
                    setRecError('');
                  }}
                  aria-label="PIN baru hasil pemulihan"
                />
              </label>
              <label className="field">
                <span>Ulangi PIN baru</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={PIN_LENGTH}
                  value={recConfirm}
                  onChange={(event) => {
                    setRecConfirm(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
                    setRecError('');
                  }}
                  aria-label="Ulangi PIN baru hasil pemulihan"
                />
              </label>
            </div>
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
                <Icon name="check" size={16} /> {recBusy ? 'Memeriksa…' : 'Simpan PIN baru'}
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
              Pemulihan butuh TOTP yang sudah aktif di Pengaturan → Akun &amp; Keamanan.
            </div>
          </form>
        )}

        </>
        )}

        <div className="pin-foot">
          <span>PIN hanya berlaku di perangkat ini.</span>
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              setRecoverOpen((value) => !value);
              setRecError('');
              setRecNote('');
            }}
          >
            Lupa PIN?
          </button>
          <button className="link-btn" type="button" onClick={() => signOut()}>
            Keluar akun
          </button>
        </div>
      </div>
    </div>
  );
}
