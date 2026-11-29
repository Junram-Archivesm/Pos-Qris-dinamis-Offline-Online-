import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { todayKey } from '../lib/format';
import { Icon } from './Icons';
import { MotionSprite } from './MotionSprite';
import { mascotIconUrl } from '../lib/motionIcon';
import { MOTION_ICON_FRAME } from '../lib/spriteFrames';
import {
  collectPlanAlerts,
  markPlanNotified,
  notificationPermission,
  readPlanNotifications,
  sendPlanNotification,
  type PlanAlert,
} from '../lib/planReminder';

const CHECK_INTERVAL = 60_000;

/**
 * Pengingat tenggat rencana dari menu Catatan.
 * Memakai Notification API browser (butuh izin) plus toast di dalam aplikasi sebagai cadangan.
 */
export function PlanAlerts({ onOpenNotes }: { onOpenNotes: () => void }) {
  const { notes, settings } = useStore();
  const [alerts, setAlerts] = useState<PlanAlert[]>([]);
  const [dismissedKey, setDismissedKey] = useState('');

  useEffect(() => {
    if (!settings.notificationsEnabled) {
      setAlerts([]);
      return;
    }
    let cancelled = false;

    async function check() {
      const today = todayKey();
      const found = collectPlanAlerts(notes, today);
      if (cancelled) return;
      setAlerts(found);

      const notified = readPlanNotifications();
      const fresh = found.filter((alert) => notified[alert.note.id] !== today);
      if (fresh.length === 0 || notificationPermission() !== 'granted') return;

      // Ikon push memakai frame maskot "due" yang sama dengan toast pengingat.
      const icon = await mascotIconUrl(MOTION_ICON_FRAME.due, 128);
      if (cancelled) return;
      fresh.forEach((alert) => sendPlanNotification(alert, icon));
      markPlanNotified(
        fresh.map((alert) => alert.note.id),
        today,
      );
    }

    void check();
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [notes, settings.notificationsEnabled]);

  const alertKey = useMemo(() => alerts.map((alert) => alert.note.id).join(','), [alerts]);

  if (alerts.length === 0 || dismissedKey === alertKey) return null;

  const overdueCount = alerts.filter((alert) => alert.kind === 'overdue').length;

  return (
    <div className="plan-alert" role="status" aria-live="polite">
      <span className="plan-alert-sprite">
        <MotionSprite
          motion={overdueCount > 0 ? 'overdue' : 'due'}
          size={76}
          animated={settings.animationsEnabled}
          label={overdueCount > 0 ? 'Maskot pengingat rencana terlewat' : 'Maskot pengingat tenggat rencana'}
        />
      </span>
      <div className="plan-alert-main">
        <strong>
          {overdueCount > 0
            ? `${overdueCount} rencana sudah lewat tenggat`
            : `${alerts.length} rencana jatuh tempo hari ini`}
        </strong>
        <ul className="plan-alert-list">
          {alerts.slice(0, 3).map((alert) => (
            <li key={alert.note.id}>
              <span className={`plan-alert-tag ${alert.kind}`}>
                {alert.kind === 'overdue' ? 'Terlewat' : 'Hari ini'}
              </span>
              {alert.note.title}
            </li>
          ))}
          {alerts.length > 3 && <li className="plan-alert-more">+{alerts.length - 3} rencana lainnya</li>}
        </ul>
        <div className="plan-alert-actions">
          <button className="btn btn-sm btn-ghost" onClick={onOpenNotes}>
            Buka Catatan
          </button>
          <button className="link-btn" onClick={() => setDismissedKey(alertKey)}>
            Tutup
          </button>
        </div>
      </div>
      <button
        className="icon-btn sm plan-alert-close"
        onClick={() => setDismissedKey(alertKey)}
        aria-label="Tutup pengingat rencana"
      >
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}
