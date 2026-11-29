/**
 * Antrean toast notifikasi di dalam aplikasi. Semua toast menampilkan maskot
 * motion 3D dari `image_to_motion.png`.
 */
import type { MotionName } from '../components/MotionSprite';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export type ToastItem = {
  id: string;
  title: string;
  message?: string;
  tone: ToastTone;
  motion: MotionName;
  duration: number;
  actionLabel?: string;
  onAction?: () => void;
};

type ToastInput = {
  title: string;
  message?: string;
  tone?: ToastTone;
  motion?: MotionName;
  duration?: number;
  actionLabel?: string;
  onAction?: () => void;
};

let items: ToastItem[] = [];
const listeners = new Set<(list: ToastItem[]) => void>();

function emit(): void {
  const snapshot = [...items];
  listeners.forEach((listener) => listener(snapshot));
}

export function pushToast(input: ToastInput): string {
  const id = `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  items = [
    ...items.slice(-2),
    {
      id,
      title: input.title,
      message: input.message,
      tone: input.tone ?? 'info',
      motion: input.motion ?? 'happy',
      duration: input.duration ?? 6000,
      actionLabel: input.actionLabel,
      onAction: input.onAction,
    },
  ];
  emit();
  return id;
}

export function dismissToast(id: string): void {
  items = items.filter((item) => item.id !== id);
  emit();
}

export function clearToasts(): void {
  if (items.length === 0) return;
  items = [];
  emit();
}

export function toastSnapshot(): ToastItem[] {
  return [...items];
}

export function subscribeToasts(listener: (list: ToastItem[]) => void): () => void {
  listeners.add(listener);
  listener([...items]);
  return () => listeners.delete(listener);
}
