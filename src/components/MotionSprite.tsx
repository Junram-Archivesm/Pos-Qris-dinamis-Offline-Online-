/**
 * Maskot notifikasi dari 26 frame `image_to_motion.png` (hasil potong
 * `karakter_motion.jpg` mengikuti garis putus-putus di tiap karakter).
 *
 * Sheet ini bukan grid rata 7×4, jadi tiap frame dipotong memakai kotak hasil
 * pengukuran di `lib/spriteFrames`. Frame berganti mengikuti motion yang
 * diminta (idle / happy / due / alert / overdue). Tiap frame ditumpuk sebagai
 * lapisan sendiri supaya pergantian pose memudar mulus (crossfade), dan
 * panggungnya diberi gerak 3D halus (miring + mengambang) lewat CSS.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { MOTIONS, SHEET_URL, frameById, type MotionName } from '../lib/spriteFrames';

export type { MotionName };

/** Lama satu pose tampil dan lama pudar antar pose (ms). */
const FRAME_MS = 480;
const FADE_MS = 380;

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function MotionSprite({
  motion = 'idle',
  frames,
  size = 78,
  animated = true,
  label = 'Maskot notifikasi',
  className = '',
}: {
  motion?: MotionName;
  /** Daftar id frame (1–26) untuk animasi khusus. */
  frames?: number[];
  size?: number;
  animated?: boolean;
  label?: string;
  className?: string;
}) {
  const sequence = frames && frames.length > 0 ? frames : MOTIONS[motion];
  const sequenceKey = sequence.join('|');
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!animated || sequence.length < 2) {
      setStep(0);
      return;
    }
    const timer = window.setInterval(() => {
      setStep((value) => (value + 1) % sequence.length);
    }, FRAME_MS);
    return () => window.clearInterval(timer);
  }, [animated, sequence.length, sequenceKey]);

  // Satu lapisan per frame unik; lapisan aktif yang opasitasnya 1.
  const layers = useMemo(() => {
    const seen = new Set<number>();
    const ids: number[] = [];
    sequence.forEach((id) => {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    });
    return ids.map(frameById);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequenceKey]);

  const activeId = sequence[step % sequence.length] ?? sequence[0];
  const rootRef = useRef<HTMLSpanElement>(null);
  // Sprite kecil (toast 58px, alert 70–76px) memakai ayunan lebih rapat agar tidak terpotong.
  const compact = size <= 80;

  // Tilt 3D mengikuti kursor supaya karakter terasa punya kedalaman.
  function handlePointerMove(event: ReactPointerEvent<HTMLSpanElement>) {
    if (!animated || reducedMotion()) return;
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const maxY = compact ? 12 : 20;
    const maxX = compact ? 10 : 18;
    el.style.setProperty('--tilt-y', `${((px - 0.5) * maxY).toFixed(2)}deg`);
    el.style.setProperty('--tilt-x', `${((0.5 - py) * maxX).toFixed(2)}deg`);
    el.style.setProperty('--shine-x', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--shine-y', `${(py * 100).toFixed(1)}%`);
  }

  function resetTilt() {
    const el = rootRef.current;
    if (!el) return;
    el.style.removeProperty('--tilt-y');
    el.style.removeProperty('--tilt-x');
    el.style.removeProperty('--shine-x');
    el.style.removeProperty('--shine-y');
  }

  return (
    <span
      ref={rootRef}
      className={`motion-sprite ${compact ? 'compact' : ''} ${animated ? 'animated' : ''} ${className}`.trim()}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      onPointerCancel={resetTilt}
    >
      <span className="motion-sprite-aura" aria-hidden="true" />
      <span className="motion-sprite-rig" aria-hidden="true">
        <span className="motion-sprite-stage">
          {layers.map((frame) => (
            <span
              key={frame.id}
              className={`motion-sprite-frame ${frame.id === activeId ? 'active' : ''}`.trim()}
              style={{
                backgroundImage: `url(${SHEET_URL})`,
                backgroundSize: `${frame.bgX}% ${frame.bgY}%`,
                backgroundPosition: `${frame.posX}% ${frame.posY}%`,
                transitionDuration: `${FADE_MS}ms, ${FADE_MS + 120}ms, ${FADE_MS}ms`,
              }}
            />
          ))}
          <span className="motion-sprite-gloss" />
        </span>
      </span>
      <span className="motion-sprite-shadow" aria-hidden="true" />
    </span>
  );
}
