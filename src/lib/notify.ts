/**
 * Satu pintu untuk semua notifikasi penting: toast di dalam aplikasi (selalu
 * memakai maskot motion 3D) dan notifikasi push browser bila diizinkan.
 */
import { pushToast, type ToastTone } from './toast';
import { sendPush } from './push';
import { sweetAlert } from './sweet';
import { announce } from './voice';
import type { MotionName } from '../components/MotionSprite';

/** Tiap jenis notifikasi memakai motion maskot yang berbeda. */
const TONE_MOTION: Record<ToastTone, MotionName> = {
  info: 'idle',
  success: 'happy',
  warning: 'due',
  danger: 'alert',
};

/**
 * Id pesanan yang suaranya sudah dibacakan bersama pengumuman pembayaran,
 * supaya OrderNotifier tidak membacakan pesanan yang sama dua kali.
 */
const orderVoiceAnnounced = new Set<string>();

export function markOrderVoiceAnnounced(orderId: string): void {
  orderVoiceAnnounced.add(orderId);
  if (orderVoiceAnnounced.size > 50) {
    const oldest = orderVoiceAnnounced.values().next().value;
    if (oldest) orderVoiceAnnounced.delete(oldest);
  }
}

/** True sekali saja bila suara pesanan ini sudah diumumkan bersama pembayaran. */
export function consumeOrderVoiceAnnounced(orderId: string): boolean {
  return orderVoiceAnnounced.delete(orderId);
}

export function notifyEvent({
  title,
  message,
  tone = 'info',
  motion,
  push = false,
  sweet = false,
  tag,
  actionLabel,
  onAction,
  voice = true,
  voiceText,
}: {
  title: string;
  message?: string;
  tone?: ToastTone;
  motion?: MotionName;
  push?: boolean;
  /** Tampilkan juga popup SweetAlert2 untuk peringatan penting. */
  sweet?: boolean;
  tag?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Set false untuk notifikasi yang tidak perlu dibacakan. */
  voice?: boolean;
  /** Kalimat khusus untuk suara; bawaan memakai judul + pesan. */
  voiceText?: string;
}): void {
  const picked = motion ?? TONE_MOTION[tone];
  pushToast({ title, message, tone, motion: picked, actionLabel, onAction });
  if (sweet) void sweetAlert(title, message ?? '', tone);
  if (push) void sendPush(title, message ?? '', { tag, motion: picked });
  if (voice) announce(voiceText ?? `${title}. ${message ?? ''}`);
}
