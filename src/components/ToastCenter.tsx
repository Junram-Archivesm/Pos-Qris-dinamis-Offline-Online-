import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { MotionSprite } from './MotionSprite';
import { dismissToast, subscribeToasts, type ToastItem } from '../lib/toast';
import { Icon } from './Icons';

function ToastCard({ item, animated }: { item: ToastItem; animated: boolean }) {
  useEffect(() => {
    const timer = window.setTimeout(() => dismissToast(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration]);

  return (
    <div className={`toast-card toast-${item.tone}`} role="status">
      <span className="toast-sprite">
        <MotionSprite motion={item.motion} size={58} animated={animated} label="Maskot notifikasi" />
      </span>
      <div className="toast-main">
        <strong>{item.title}</strong>
        {item.message && <p>{item.message}</p>}
        {item.actionLabel && item.onAction && (
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              item.onAction?.();
              dismissToast(item.id);
            }}
          >
            {item.actionLabel}
          </button>
        )}
      </div>
      <button className="icon-btn sm toast-close" onClick={() => dismissToast(item.id)} aria-label="Tutup notifikasi">
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

/** Tumpukan toast notifikasi; muncul di semua halaman aplikasi. */
export function ToastCenter() {
  const { settings } = useStore();
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => subscribeToasts(setItems), []);

  if (!settings.notificationsEnabled) return null;

  return (
    <div className="toast-stack" role="region" aria-live="polite" aria-label="Notifikasi">
      {items.map((item) => (
        <ToastCard key={item.id} item={item} animated={settings.animationsEnabled} />
      ))}
    </div>
  );
}
