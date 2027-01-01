import { useEffect, useRef, useState } from 'react';
import {
  EYE_MOTION_THRESHOLD,
  FACE_MATCH_THRESHOLD,
  LIP_MOTION_THRESHOLD,
  createLivenessDetector,
  extractFaceDescriptor,
  faceIdForUser,
  faceIdSupport,
  faceSimilarity,
  saveFaceId,
} from '../lib/faceId';
import { Icon } from './Icons';

export type FaceIdPanelProps = {
  mode: 'register' | 'verify';
  username: string;
  onSuccess: () => void;
  onCancel?: () => void;
  /** Ganti ke sidik jari / biometrik bila kamera tidak bisa dipakai. */
  onFallback?: () => void;
  fallbackLabel?: string;
};

const MAX_ATTEMPTS = 3;

/**
 * Panel kamera Face ID: pengguna diminta berkedip (gerak mata) dan menggerakkan
 * bibir sebagai liveness. Setelah kedua gerakan terdeteksi, wajah didaftarkan
 * atau dicocokkan dengan template tersimpan.
 */
export function FaceIdPanel({
  mode,
  username,
  onSuccess,
  onCancel,
  onFallback,
  fallbackLabel = 'Pakai sidik jari',
}: FaceIdPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const detectorRef = useRef<ReturnType<typeof createLivenessDetector> | null>(null);
  const eyeRef = useRef(false);
  const lipRef = useRef(false);
  const busyRef = useRef(false);
  const attemptsRef = useRef(0);
  const doneRef = useRef(false);

  const [runId, setRunId] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [eyeDone, setEyeDone] = useState(false);
  const [lipDone, setLipDone] = useState(false);
  const [note, setNote] = useState(
    mode === 'register'
      ? 'Daftar Face ID (wajib). Posisikan wajah di oval, lalu kedipkan mata dan gerakkan bibir.'
      : 'Verifikasi Face ID. Posisikan wajah di oval, lalu kedipkan mata dan gerakkan bibir.',
  );

  useEffect(() => {
    let cancelled = false;
    const stop = () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      detectorRef.current?.reset();
      detectorRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const video = videoRef.current;
      if (video) video.srcObject = null;
    };

    eyeRef.current = false;
    lipRef.current = false;
    busyRef.current = false;
    attemptsRef.current = 0;
    doneRef.current = false;
    setEyeDone(false);
    setLipDone(false);
    setError('');
    setNote(
      mode === 'register'
        ? 'Daftar Face ID (wajib). Posisikan wajah di oval, lalu kedipkan mata dan gerakkan bibir.'
        : 'Verifikasi Face ID. Posisikan wajah di oval, lalu kedipkan mata dan gerakkan bibir.',
    );

    const support = faceIdSupport();
    if (!support.ok) {
      setStatus('error');
      setError(support.reason);
      return undefined;
    }
    setStatus('loading');

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        if (cancelled) return;
        setStatus('ready');
        const detector = createLivenessDetector();
        detectorRef.current = detector;
        let tickBusy = false;

        const tick = () => {
          if (cancelled || doneRef.current || tickBusy) return;
          const current = videoRef.current;
          if (!current || current.readyState < 2) return;
          tickBusy = true;
          try {
            const delta = detector.sample(current);
            if (!eyeRef.current && delta.eye >= EYE_MOTION_THRESHOLD) {
              eyeRef.current = true;
              setEyeDone(true);
            }
            if (!lipRef.current && delta.lip >= LIP_MOTION_THRESHOLD) {
              lipRef.current = true;
              setLipDone(true);
            }
            if (!eyeRef.current || !lipRef.current || busyRef.current) return;

            busyRef.current = true;
            const descriptor = extractFaceDescriptor(current);
            if (!descriptor) {
              busyRef.current = false;
              return;
            }
            if (mode === 'register') {
              saveFaceId({ registered: true, username, descriptor, updatedAt: Date.now() });
              doneRef.current = true;
              stop();
              setNote('Wajah berhasil didaftarkan sebagai Face ID.');
              onSuccess();
              return;
            }
            const saved = faceIdForUser(username);
            const score = saved ? faceSimilarity(saved.descriptor, descriptor) : 0;
            if (saved && score >= FACE_MATCH_THRESHOLD) {
              doneRef.current = true;
              stop();
              setNote('Wajah cocok. Membuka kasir…');
              onSuccess();
              return;
            }
            attemptsRef.current += 1;
            if (attemptsRef.current >= MAX_ATTEMPTS) {
              doneRef.current = true;
              stop();
              setStatus('error');
              setError(
                saved
                  ? 'Wajah belum cocok setelah beberapa percobaan. Pastikan pencahayaan terang dan wajah menghadap kamera.'
                  : 'Face ID belum terdaftar di perangkat ini.',
              );
              return;
            }
            setNote(
              `Wajah belum cocok (${Math.round(score * 100)}%). Ulangi kedip mata dan gerak bibir, lalu coba lagi.`,
            );
            eyeRef.current = false;
            lipRef.current = false;
            setEyeDone(false);
            setLipDone(false);
            detector.reset();
            busyRef.current = false;
          } finally {
            tickBusy = false;
          }
        };

        timerRef.current = window.setInterval(tick, 140);
      } catch {
        if (cancelled) return;
        setStatus('error');
        setError(
          'Kamera tidak dapat dibuka untuk Face ID. Izinkan akses kamera, atau matikan Face ID di Pengaturan → Akun & Keamanan untuk memakai sidik jari.',
        );
      }
    };
    void start();
    return () => {
      cancelled = true;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, username, runId]);

  return (
    <div className="faceid-panel">
      <div className="faceid-head">
        <strong>{mode === 'register' ? 'Daftar Face ID (wajib)' : 'Verifikasi Face ID'}</strong>
        <span>{username}</span>
      </div>

      <div className="faceid-camera">
        <video ref={videoRef} muted playsInline />
        {status === 'ready' && (
          <>
            <span className="faceid-oval" aria-hidden="true" />
            <span className="faceid-scanline" aria-hidden="true" />
          </>
        )}
        {status === 'loading' && <div className="faceid-overlay">Membuka kamera…</div>}
      </div>

      <div className="faceid-chips">
        <span className={`faceid-chip ${eyeDone ? 'done' : ''}`}>
          <Icon name={eyeDone ? 'check' : 'eye'} size={14} /> Gerak mata (kedip)
        </span>
        <span className={`faceid-chip ${lipDone ? 'done' : ''}`}>
          <Icon name={lipDone ? 'check' : 'megaphone'} size={14} /> Gerak bibir
        </span>
      </div>

      <div className="hint-box" role="status">
        {note}
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <Icon name="alert" size={15} /> {error}
        </div>
      )}

      <div className="form-actions">
        {status === 'error' && (
          <button type="button" className="btn btn-primary" onClick={() => setRunId((value) => value + 1)}>
            <Icon name="refresh" size={15} /> Coba lagi
          </button>
        )}
        {onFallback && (
          <button type="button" className="btn btn-soft" onClick={onFallback}>
            <Icon name="fingerprint" size={15} /> {fallbackLabel}
          </button>
        )}
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Kembali ke PIN
          </button>
        )}
      </div>
    </div>
  );
}
