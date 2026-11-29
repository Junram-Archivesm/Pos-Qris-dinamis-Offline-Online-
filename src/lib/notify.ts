/**
 * Satu pintu untuk semua notifikasi penting: toast di dalam aplikasi (selalu
 * memakai maskot motion 3D) dan notifikasi push browser bila diizinkan.
 */
import { pushToast, type ToastTone } from './toast';
import { sendPush } from './push';
import type { MotionName } from '../components/MotionSprite';

/** Tiap jenis notifikasi memakai motion maskot yang berbeda. */
const TONE_MOTION: Record<ToastTone, MotionName> = {
  info: 'idle',
  success: 'happy',
  warning: 'due',
  danger: 'alert',
};

export function notifyEvent({
  title,
  message,
  tone = 'info',
  motion,
  push = false,
  tag,
  actionLabel,
  onAction,
}: {
  title: string;
  message?: string;
  tone?: ToastTone;
  motion?: MotionName;
  push?: boolean;
  tag?: string;
  actionLabel?: string;
  onAction?: () => void;
}): void {
  const picked = motion ?? TONE_MOTION[tone];
  pushToast({ title, message, tone, motion: picked, actionLabel, onAction });
  if (push) void sendPush(title, message ?? '', { tag, motion: picked });
}
