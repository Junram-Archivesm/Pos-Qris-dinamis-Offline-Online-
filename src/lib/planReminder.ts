import type { Note } from '../types';
import { computeNoteStatus } from './noteStatus';

export type PlanAlert = { note: Note; kind: 'due' | 'overdue' };

const NOTIFIED_KEY = 'kasir.planNotified.v1';

/** Rencana yang jatuh tempo hari ini atau sudah terlewat. */
export function collectPlanAlerts(notes: Note[], today: string): PlanAlert[] {
  return notes
    .filter((note) => Boolean(note.planDate))
    .map((note) => ({ note, kind: computeNoteStatus(note, today) }))
    .filter((entry): entry is PlanAlert => entry.kind === 'due' || entry.kind === 'overdue')
    .sort((a, b) => (a.note.planDate as string).localeCompare(b.note.planDate as string));
}

export function readPlanNotifications(): Record<string, string> {
  try {
    const raw = localStorage.getItem(NOTIFIED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Tandai rencana sudah diberitahukan hari ini supaya tidak berulang tiap menit. */
export function markPlanNotified(ids: string[], day: string): void {
  try {
    const current = readPlanNotifications();
    ids.forEach((id) => {
      current[id] = day;
    });
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify(current));
  } catch {
    /* localStorage bisa penuh atau diblokir */
  }
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function sendPlanNotification(alert: PlanAlert, icon?: string): boolean {
  if (notificationPermission() !== 'granted') return false;
  const overdue = alert.kind === 'overdue';
  try {
    new Notification(overdue ? 'Rencana terlewat tenggat' : 'Tenggat rencana hari ini', {
      body: overdue
        ? `"${alert.note.title}" sudah melewati tanggal rencana. Segera tindak lanjuti.`
        : `"${alert.note.title}" harus selesai hari ini.`,
      tag: `kasir-plan-${alert.note.id}`,
      icon: icon || undefined,
      badge: icon || undefined,
    });
    return true;
  } catch {
    return false;
  }
}
