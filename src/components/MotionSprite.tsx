/**
 * Maskot notifikasi dari 26 frame `image_to_motion.png`.
 *
 * Sheet ini bukan grid rata 7×4, jadi tiap frame dipotong memakai kotak hasil
 * pengukuran di `lib/spriteFrames`. Frame berganti tiap 260 ms mengikuti motion
 * yang diminta (idle / happy / due / alert / overdue), sementara kotaknya diberi
 * gerak 3D halus lewat CSS.
 */
import { useEffect, useState } from 'react';
import { MOTIONS, SHEET_URL, frameById, type MotionName } from '../lib/spriteFrames';

export type { MotionName };

const FRAME_MS = 260;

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

  const frame = frameById(sequence[step % sequence.length] ?? sequence[0]);

  return (
    <span
      className={`motion-sprite ${animated ? 'animated' : ''} ${className}`.trim()}
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${SHEET_URL})`,
        backgroundSize: `${frame.bgX}% ${frame.bgY}%`,
        backgroundPosition: `${frame.posX}% ${frame.posY}%`,
      }}
      role="img"
      aria-label={label}
    />
  );
}
