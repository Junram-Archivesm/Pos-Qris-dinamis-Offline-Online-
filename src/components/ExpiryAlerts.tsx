import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { todayKey } from '../lib/format';
import {
  EXPIRY_ALERT_DAYS,
  expiryMessage,
  expiryState,
  expiringProducts,
  markExpiryNotified,
  readExpiryNotified,
} from '../lib/expiry';
import { notifyEvent } from '../lib/notify';
import { Icon } from './Icons';
import { MotionSprite } from './MotionSprite';

const CHECK_INTERVAL = 60_000;

/**
 * Pengingat kadaluarsa produk: toast + push browser + animasi maskot.
 * Setiap produk hanya diingatkan sekali per hari agar tidak mengganggu.
 */
export function ExpiryAlerts({ onOpenProducts }: { onOpenProducts: () => void }) {
  const { products, settings } = useStore();
  const [dismissedKey, setDismissedKey] = useState('');

  const alerts = useMemo(() => {
    if (!settings.notificationsEnabled) return [];
    return expiringProducts(products, EXPIRY_ALERT_DAYS);
  }, [products, settings.notificationsEnabled]);

  const alertKey = useMemo(() => alerts.map((product) => `${product.id}:${product.expiryDate}`).join(','), [alerts]);

  useEffect(() => {
    if (!alerts.length) return;
    let cancelled = false;

    const run = () => {
      if (cancelled) return;
      const day = todayKey();
      const notified = readExpiryNotified();
      const fresh = alerts.filter((product) => notified[product.id] !== day);
      if (!fresh.length) return;
      fresh.slice(0, 3).forEach((product, index) => {
        const expired = expiryState(product) === 'expired';
        window.setTimeout(() => {
          if (cancelled) return;
          notifyEvent({
            title: expired ? 'Produk sudah kadaluarsa' : 'Produk sudah mendekati masa kadaluarsa',
            message: expiryMessage(product),
            tone: expired ? 'danger' : 'warning',
            motion: expired ? 'alert' : 'due',
            push: true,
            tag: `expiry-${product.id}`,
            voiceText: expired
              ? `Perhatian, ${product.name} sudah kadaluarsa. Segera periksa stok.`
              : `Perhatian, ${product.name} sudah mendekati masa kadaluarsa.`,
          });
        }, index * 700);
      });
      markExpiryNotified(fresh.map((product) => product.id), day);
    };

    run();
    const timer = window.setInterval(run, CHECK_INTERVAL);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [alerts]);

  if (!alerts.length || dismissedKey === alertKey) return null;

  const expiredCount = alerts.filter((product) => expiryState(product) === 'expired').length;

  return (
    <div className="expiry-alert" role="status" aria-live="polite">
      <span className="expiry-alert-sprite">
        <MotionSprite
          motion={expiredCount > 0 ? 'alert' : 'due'}
          size={70}
          animated={settings.animationsEnabled}
          label={expiredCount > 0 ? 'Maskot peringatan produk kadaluarsa' : 'Maskot pengingat kadaluarsa produk'}
        />
      </span>
      <div className="expiry-alert-main">
        <strong>
          {expiredCount > 0
            ? `${expiredCount} produk sudah kadaluarsa`
            : `${alerts.length} produk mendekati kadaluarsa`}
        </strong>
        <ul className="expiry-alert-list">
          {alerts.slice(0, 3).map((product) => (
            <li key={product.id}>
              <span className={`expiry-tag ${expiryState(product) === 'expired' ? 'expired' : 'soon'}`}>
                {expiryState(product) === 'expired' ? 'Lewat' : 'Segera'}
              </span>
              <span className="expiry-name">{product.name}</span>
              <span className="expiry-date mono">{product.expiryDate}</span>
            </li>
          ))}
          {alerts.length > 3 && <li className="expiry-more">+{alerts.length - 3} produk lainnya</li>}
        </ul>
        <div className="expiry-alert-actions">
          <button className="btn btn-sm btn-ghost" onClick={onOpenProducts}>
            Buka Produk
          </button>
          <button className="link-btn" onClick={() => setDismissedKey(alertKey)}>
            Tutup
          </button>
        </div>
      </div>
      <button
        className="icon-btn sm expiry-alert-close"
        onClick={() => setDismissedKey(alertKey)}
        aria-label="Tutup pengingat kadaluarsa"
      >
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}
