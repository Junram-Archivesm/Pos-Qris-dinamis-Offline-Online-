import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  NEW_YEAR_COUNTDOWN_WINDOW_DAYS,
  NEW_YEAR_COUNTDOWN_WINDOW_MS,
  NEW_YEAR_FIREWORKS_MS,
  countdownParts,
  countdownSkipKey,
  fireworksSkipKey,
  newYearPhaseAt,
  readSkipFlag,
  writeSkipFlag,
} from '../lib/newYear';
import { useStore } from '../state/store';
import { enterFullscreen, isFullscreenActive, isStandaloneDisplay } from '../lib/fullscreen';

// Three.js dimuat malas supaya bundle utama tetap ringan di luar malam tahun baru.
const FireworksCanvas = lazy(() => import('./FireworksCanvas'));

type NewYearView =
  | { kind: 'idle' }
  | { kind: 'countdown'; year: number; target: number }
  | { kind: 'fireworks'; year: number };

function pad2(value: number): string {
  return String(Math.max(0, value)).padStart(2, '0');
}

function initialView(): NewYearView {
  const phase = newYearPhaseAt(new Date());
  if (phase.kind === 'countdown' && !readSkipFlag(countdownSkipKey(phase.year))) {
    return phase;
  }
  if (phase.kind === 'fireworks' && !readSkipFlag(fireworksSkipKey(phase.year))) {
    return phase;
  }
  return { kind: 'idle' };
}

/**
 * Perayaan Tahun Baru otomatis:
 * - 7 hari sebelum pergantian tahun (mulai 25 Desember): hitung mundur ke
 *   1 Januari pukul 00.00 aktif otomatis.
 * - Tepat 00.00 (10 detik pertama): kembang api 3D + ucapan selama 10 detik.
 * - Klik area gelap (atau Esc) untuk melewati hitung mundur / kembang api.
 */
export function NewYearCelebration() {
  const { settings } = useStore();
  const [view, setView] = useState<NewYearView>(initialView);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const viewRef = useRef(view);
  viewRef.current = view;

  // Pantau jam lokal: masuk fase hitung mundur / kembang api secara otomatis.
  useEffect(() => {
    const sync = () => {
      const phase = newYearPhaseAt(new Date());
      setView((current) => {
        // Kembang api yang sudah berjalan ditutup oleh timer 10 detik atau skip.
        if (current.kind === 'fireworks') return current;
        if (phase.kind === 'countdown') {
          if (readSkipFlag(countdownSkipKey(phase.year))) {
            return current.kind === 'idle' ? current : { kind: 'idle' };
          }
          if (current.kind === 'countdown' && current.year === phase.year && current.target === phase.target) {
            return current;
          }
          return phase;
        }
        if (phase.kind === 'fireworks') {
          if (readSkipFlag(fireworksSkipKey(phase.year))) {
            return current.kind === 'idle' ? current : { kind: 'idle' };
          }
          return phase;
        }
        return current.kind === 'idle' ? current : { kind: 'idle' };
      });
    };
    sync();
    const timer = window.setInterval(sync, 250);
    return () => window.clearInterval(timer);
  }, []);

  // Detak hitung mundur hanya berjalan saat fase hitung mundur aktif.
  useEffect(() => {
    if (view.kind !== 'countdown') return undefined;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [view.kind]);

  const finishFireworks = useCallback((year: number) => {
    writeSkipFlag(fireworksSkipKey(year));
    setView((current) =>
      current.kind === 'fireworks' && current.year === year ? { kind: 'idle' } : current,
    );
  }, []);

  // Kembang api tampil otomatis 10 detik lalu menutup sendiri.
  useEffect(() => {
    if (view.kind !== 'fireworks') return undefined;
    const year = view.year;
    const timer = window.setTimeout(() => finishFireworks(year), NEW_YEAR_FIREWORKS_MS);
    return () => window.clearTimeout(timer);
  }, [view, finishFireworks]);

  // Saat mode layar penuh aktif, hitung mundur dan kembang api ikut layar penuh
  // supaya bilah URL tidak tampil. Permintaan tanpa gestur bisa ditolak
  // peramban, jadi sentuhan/klik berikutnya mencoba lagi lebih dulu.
  useEffect(() => {
    if (view.kind === 'idle' || !settings.fullscreenEnabled || isStandaloneDisplay()) return undefined;
    if (!isFullscreenActive()) void enterFullscreen();
    const retry = () => {
      if (!isFullscreenActive()) void enterFullscreen();
    };
    window.addEventListener('pointerup', retry, true);
    window.addEventListener('touchend', retry, true);
    return () => {
      window.removeEventListener('pointerup', retry, true);
      window.removeEventListener('touchend', retry, true);
    };
  }, [view.kind, settings.fullscreenEnabled]);

  const skip = useCallback(() => {
    const current = viewRef.current;
    if (current.kind === 'countdown') writeSkipFlag(countdownSkipKey(current.year));
    if (current.kind === 'fireworks') writeSkipFlag(fireworksSkipKey(current.year));
    setNowMs(Date.now());
    setView({ kind: 'idle' });
  }, []);

  // Esc juga melewati, dan halaman di belakang tidak ikut tergulir.
  useEffect(() => {
    if (view.kind === 'idle') return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') skip();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [view.kind, skip]);

  const parts = useMemo(() => {
    if (view.kind !== 'countdown') return null;
    return countdownParts(view.target - nowMs);
  }, [view, nowMs]);

  if (view.kind === 'idle') return null;

  if (view.kind === 'countdown' && parts) {
    const remainingMs = Math.max(0, view.target - nowMs);
    const dayProgress = Math.min(
      100,
      Math.max(0, 100 - (remainingMs / NEW_YEAR_COUNTDOWN_WINDOW_MS) * 100),
    );
    return (
      <div
        className="ny-overlay ny-overlay-countdown"
        role="dialog"
        aria-modal="true"
        aria-label={`Hitung mundur Tahun Baru ${view.year}`}
        onClick={skip}
        onPointerUp={(event) => {
          if (event.pointerType === 'touch' && event.target === event.currentTarget) skip();
        }}
      >
        <div className="ny-countdown-panel" onClick={(event) => event.stopPropagation()}>
          <span className="ny-glow" aria-hidden="true" />
          <div className="ny-eyebrow">
            {NEW_YEAR_COUNTDOWN_WINDOW_DAYS} hari menuju {view.year} • mulai 25 Desember {view.year - 1}
          </div>
          <h2 className="ny-count-title">Hitung Mundur Tahun Baru</h2>
          <div className="ny-count-grid" role="timer" aria-label="Sisa waktu menuju tahun baru">
            <div className="ny-count-box">
              <span className="ny-count-value">{pad2(parts.hours)}</span>
              <span className="ny-count-label">Jam</span>
            </div>
            <span className="ny-count-sep" aria-hidden="true">:</span>
            <div className="ny-count-box">
              <span className="ny-count-value">{pad2(parts.minutes)}</span>
              <span className="ny-count-label">Menit</span>
            </div>
            <span className="ny-count-sep" aria-hidden="true">:</span>
            <div className="ny-count-box">
              <span className="ny-count-value ny-tick" key={parts.seconds}>
                {pad2(parts.seconds)}
              </span>
              <span className="ny-count-label">Detik</span>
            </div>
          </div>
          <p className="ny-count-note">
            Tepat pukul 00.00, kembang api 3D akan menyala otomatis selama 10 detik.
          </p>
          <div className="ny-count-bar" aria-hidden="true">
            <span style={{ width: `${dayProgress.toFixed(2)}%` }} />
          </div>
          <small className="ny-hint">Tekan area gelap untuk melewati hitung mundur</small>
        </div>
      </div>
    );
  }

  return (
    <div
      className="ny-overlay ny-overlay-fireworks"
      role="dialog"
      aria-modal="true"
      aria-label={`Selamat Tahun Baru ${view.year}`}
      onClick={skip}
      onPointerUp={(event) => {
        if (event.pointerType === 'touch' && event.target === event.currentTarget) skip();
      }}
    >
      <Suspense fallback={<div className="ny-fx-fallback" aria-hidden="true" />}>
        <FireworksCanvas durationMs={NEW_YEAR_FIREWORKS_MS} />
      </Suspense>
      <div className="ny-fireworks-content">
        <div className="ny-eyebrow ny-fireworks-eyebrow">1 Januari {view.year} • 00.00</div>
        <h2 className="ny-fireworks-title">
          <span>Selamat</span>
          <strong>Tahun Baru {view.year}</strong>
        </h2>
        <p className="ny-fireworks-sub">
          Semoga tahun ini penuh rezeki, sehat, dan usaha makin ramai.
        </p>
      </div>
      <div className="ny-fireworks-timer" aria-hidden="true">
        <span />
      </div>
      <small className="ny-hint ny-fireworks-hint">
        Tekan area gelap untuk melewati • menutup otomatis dalam 10 detik
      </small>
    </div>
  );
}
