import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { Icon, type IconName } from './Icons';
import {
  collectPlanAlerts,
  type PlanAlert,
} from '../lib/planReminder';
import {
  expiringProducts,
  expiryLabel,
  expiryShortDate,
  expiryState,
} from '../lib/expiry';
import { availableStock } from '../lib/catalog';
import { isKitchenOrder, ORDER_TYPE_LABEL } from '../lib/orders';
import { PAYROLL_PERIOD_LABEL, payrollIsDue } from '../lib/payroll';
import { paymentLabel } from '../lib/payment';
import { useActivityLog, type ActivityEntry } from '../lib/activityLog';
import { formatDateOnly, relativeTime, rupiah, todayKey } from '../lib/format';
import type { Payroll, Product, Transaction } from '../types';
import type { FocusLink, NotificationTarget } from '../lib/focusTarget';

export type { NotificationTarget } from '../lib/focusTarget';

type NotificationTone = 'info' | 'success' | 'warning' | 'danger';

type LiveNotification = {
  id: string;
  tone: NotificationTone;
  icon: IconName;
  title: string;
  message: string;
  /** Waktu ISO untuk notifikasi berbasis kejadian; kosong untuk peringatan. */
  time?: string;
  tag?: string;
  target: NotificationTarget;
  focus?: FocusLink;
};

const READ_KEY = 'kasir.liveNotifRead.v1';
const READ_LIMIT = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Jangan berbunyi saat data toko baru dimuat pertama kali. */
const BOOT_QUIET_MS = 1200;
const RING_MS = 1600;
const LOW_STOCK_LIMIT = 10;
/** Notifikasi aktivitas hanya untuk kejadian penting (status Peringatan) sehari terakhir. */
const ACTIVITY_NOTIFY_WINDOW_MS = 24 * 60 * 60 * 1000;
const ACTIVITY_NOTIFY_LIMIT = 5;

/**
 * Notifikasi yang sudah dibaca: id → waktu dibaca (ms). Data lama berbentuk
 * daftar id saja tetap dibaca dan dianggap baru dibaca.
 */
function readReadMap(): Map<string, number> {
  const map = new Map<string, number>();
  try {
    const raw = localStorage.getItem(READ_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return map;
    const fallbackAt = Date.now();
    parsed.forEach((item) => {
      if (typeof item === 'string' && item) {
        map.set(item, fallbackAt);
      } else if (item && typeof item === 'object') {
        const record = item as { id?: unknown; readAt?: unknown };
        if (typeof record.id === 'string' && record.id) {
          const readAt =
            typeof record.readAt === 'number' && Number.isFinite(record.readAt)
              ? record.readAt
              : fallbackAt;
          map.set(record.id, readAt);
        }
      }
    });
    // Urutan dari yang paling lama dibaca ke yang terbaru, agar batas READ_LIMIT
    // membuang yang paling lama lebih dulu.
    const sorted = [...map.entries()].sort((a, b) => a[1] - b[1]).slice(-READ_LIMIT);
    return new Map(sorted);
  } catch {
    return map;
  }
}

function saveReadMap(map: Map<string, number>): void {
  try {
    const entries = [...map.entries()].sort((a, b) => a[1] - b[1]).slice(-READ_LIMIT);
    localStorage.setItem(
      READ_KEY,
      JSON.stringify(entries.map(([id, readAt]) => ({ id, readAt }))),
    );
  } catch {
    /* localStorage bisa diblokir */
  }
}

/** Batas waktu notifikasi yang sudah dibaca sebelum dihapus otomatis. */
function readExpiry(readAt: number, months: number): number {
  const date = new Date(readAt);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return date.getTime();
}

/** Kumpulkan notifikasi live dari data toko (pesanan, piutang, stok, rencana, gaji, transaksi, log aktivitas). */
function buildNotifications({
  products,
  transactions,
  notes,
  payrolls,
  activities,
  enabled,
}: {
  products: Product[];
  transactions: Transaction[];
  notes: ReturnType<typeof useStore>['notes'];
  payrolls: Payroll[];
  activities: ActivityEntry[];
  enabled: boolean;
}): LiveNotification[] {
  if (!enabled) return [];
  const today = todayKey();
  const list: LiveNotification[] = [];

  // Pesanan yang sudah matang dan siap diambil kasir.
  transactions
    .filter((tx) => tx.orderStatus === 'ready' && isKitchenOrder(tx))
    .forEach((tx) => {
      list.push({
        id: `ready:${tx.id}:${tx.statusUpdatedAt ?? tx.orderStatus}`,
        tone: 'success',
        icon: 'clock',
        title: `Pesanan ${tx.queueNo || tx.orderNo} siap diambil`,
        message: `${ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}${
          tx.tableNo ? ` • meja ${tx.tableNo}` : ''
        } • ${rupiah(tx.total)}`,
        time: tx.statusUpdatedAt ?? tx.createdAt,
        target: 'orders',
        focus: { kind: 'order', id: tx.id },
      });
    });

  // Piutang yang belum lunas.
  transactions
    .filter((tx) => tx.paymentStatus === 'unpaid')
    .forEach((tx) => {
      list.push({
        id: `piutang:${tx.id}`,
        tone: 'warning',
        icon: 'cash',
        title: `Piutang ${tx.orderNo} belum lunas`,
        message: `${tx.customer || 'Pelanggan umum'} • ${rupiah(tx.total)}`,
        time: tx.createdAt,
        target: 'receivables',
        focus: { kind: 'receivable', id: tx.id },
      });
    });

  // Produk kadaluarsa / mendekati kadaluarsa.
  expiringProducts(products).forEach((product) => {
    const expired = expiryState(product) === 'expired';
    list.push({
      id: `kadaluarsa:${product.id}:${product.expiryDate}`,
      tone: expired ? 'danger' : 'warning',
      icon: 'alert',
      title: expired ? `Produk kadaluarsa: ${product.name}` : `Produk mendekati kadaluarsa: ${product.name}`,
      message: `Kadaluarsa ${expiryShortDate(product.expiryDate ?? '')} • ${expiryLabel(product)}`,
      tag: expiryShortDate(product.expiryDate ?? ''),
      target: 'products',
      focus: { kind: 'product', id: product.id },
    });
  });

  // Rencana dari Catatan yang jatuh tempo hari ini atau terlewat.
  collectPlanAlerts(notes, today).forEach((alert: PlanAlert) => {
    const overdue = alert.kind === 'overdue';
    const body = alert.note.body.trim();
    list.push({
      id: `rencana:${alert.note.id}:${alert.note.planDate}:${alert.kind}`,
      tone: overdue ? 'danger' : 'warning',
      icon: 'note',
      title: overdue ? `Rencana terlewat: ${alert.note.title}` : `Rencana jatuh tempo: ${alert.note.title}`,
      message: body ? body.slice(0, 90) : `Dijadwalkan ${formatDateOnly(alert.note.planDate ?? '')}`,
      tag: alert.note.planDate ?? '',
      target: 'notes',
      focus: { kind: 'note', id: alert.note.id },
    });
  });

  // Stok menipis / habis (produk digital tanpa batas stok tidak dihitung).
  products
    .filter((product) => product.active !== false && !product.digital)
    .map((product) => ({ product, stock: availableStock(product, products) }))
    .filter(({ stock }) => Number.isFinite(stock) && stock <= LOW_STOCK_LIMIT)
    .sort((a, b) => a.stock - b.stock)
    .slice(0, 6)
    .forEach(({ product, stock }) => {
      const empty = stock <= 0;
      list.push({
        id: `stok:${product.id}:${stock}`,
        tone: empty ? 'danger' : 'warning',
        icon: 'box',
        title: empty ? `Stok habis: ${product.name}` : `Stok menipis: ${product.name}`,
        message: empty
          ? 'Segera isi ulang agar tidak kehabisan saat melayani pelanggan.'
          : `Tersisa ${stock} ${product.unit || 'pcs'} (batas aman ${LOW_STOCK_LIMIT}).`,
        tag: 'Stok',
        target: 'products',
        focus: { kind: 'product', id: product.id },
      });
    });

  // Gaji yang sudah jatuh tempo dan belum dibayar.
  payrolls
    .filter((payroll) => payrollIsDue(payroll, today))
    .forEach((payroll) => {
      list.push({
        id: `gaji:${payroll.id}:${payroll.dueDate}`,
        tone: 'warning',
        icon: 'wallet',
        title: `Gaji ${payroll.name} jatuh tempo`,
        message: `${PAYROLL_PERIOD_LABEL[payroll.period]} • ${rupiah(payroll.amount)} • ${formatDateOnly(payroll.dueDate)}`,
        tag: payroll.dueDate,
        target: 'finance',
        focus: { kind: 'payroll', id: payroll.id },
      });
    });

  // Log aktivitas berstatus Peringatan (hapus data, login gagal, PIN salah,
  // dan sejenisnya) yang tercatat dalam 24 jam terakhir.
  const activityCutoff = Date.now() - ACTIVITY_NOTIFY_WINDOW_MS;
  activities
    .filter((entry) => entry.tone === 'warn' && entry.at >= activityCutoff)
    .slice(0, ACTIVITY_NOTIFY_LIMIT)
    .forEach((entry) => {
      const critical = entry.action === 'Hapus semua transaksi';
      list.push({
        id: `log:${entry.id}`,
        tone: critical ? 'danger' : 'warning',
        icon: critical ? 'alert' : 'activity',
        title: `Log aktivitas: ${entry.action}`,
        message: `${entry.detail || 'Tanpa detail'} • ${entry.actor}`,
        time: new Date(entry.at).toISOString(),
        target: 'activity',
        focus: { kind: 'activity', id: entry.id },
      });
    });

  // Transaksi terbaru hari ini sebagai feed live. Piutang belum lunas sudah
  // tampil di bagian piutang, jadi tidak diulang dengan label metode bayar.
  transactions
    .filter((tx) => todayKey(tx.createdAt) === today && tx.paymentStatus !== 'unpaid')
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5)
    .forEach((tx) => {
      list.push({
        id: `trx:${tx.id}`,
        tone: 'info',
        icon: 'receipt',
        title: `Transaksi ${tx.orderNo}`,
        message: `${rupiah(tx.total)} • ${paymentLabel(tx.method)}${
          tx.customer ? ` • ${tx.customer}` : ''
        }`,
        time: tx.createdAt,
        target: 'transactions',
        focus: { kind: 'transaction', id: tx.id },
      });
    });

  return list;
}

export function NotificationBell({
  onNavigate,
}: {
  onNavigate: (page: NotificationTarget, focus?: FocusLink) => void;
}) {
  const { products, transactions, notes, payrolls, settings } = useStore();
  const activities = useActivityLog();
  const enabled = settings.notificationsEnabled;
  const animated = settings.animationsEnabled;

  const [open, setOpen] = useState(false);
  const [readMap, setReadMap] = useState<Map<string, number>>(() => readReadMap());
  const [ringKey, setRingKey] = useState(0);
  const [ringing, setRinging] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const wrapRef = useRef<HTMLDivElement>(null);
  const knownRef = useRef<Set<string> | null>(null);
  const mountedAtRef = useRef(Date.now());
  const ringTimerRef = useRef(0);

  // Lama notifikasi yang sudah dibaca tetap tampil sebelum dihapus otomatis.
  const retentionMonths = Math.min(
    24,
    Math.max(1, Math.round(Number(settings.notificationRetentionMonths) || 1)),
  );

  const allNotifications = useMemo(
    () => buildNotifications({ products, transactions, notes, payrolls, activities, enabled }),
    [products, transactions, notes, payrolls, activities, enabled],
  );

  // Notifikasi yang sudah dibaca dan melewati masa simpan dihapus otomatis dari
  // daftar. Catatan waktunya tetap disimpan agar notifikasi yang sama tidak
  // muncul lagi sebagai belum dibaca.
  const notifications = useMemo(
    () =>
      allNotifications.filter((item) => {
        const readAt = readMap.get(item.id);
        return readAt === undefined || readExpiry(readAt, retentionMonths) > now;
      }),
    [allNotifications, readMap, retentionMonths, now],
  );

  const unreadCount = useMemo(
    () => notifications.reduce((count, item) => count + (readMap.has(item.id) ? 0 : 1), 0),
    [notifications, readMap],
  );

  // Jam relatif diperbarui berkala supaya teks "x menit lalu" tetap live.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Deteksi notifikasi baru → bunyikan animasi 3D lonceng.
  useEffect(() => {
    const ids = notifications.map((item) => item.id);
    if (knownRef.current === null) {
      knownRef.current = new Set(ids);
      return;
    }
    const known = knownRef.current;
    const fresh = ids.filter((id) => !known.has(id));
    fresh.forEach((id) => known.add(id));
    if (fresh.length === 0) return;
    if (!animated) return;
    if (Date.now() - mountedAtRef.current < BOOT_QUIET_MS) return;
    setRingKey((value) => value + 1);
    setRinging(true);
    window.clearTimeout(ringTimerRef.current);
    ringTimerRef.current = window.setTimeout(() => setRinging(false), RING_MS);
  }, [notifications, animated]);

  useEffect(
    () => () => {
      window.clearTimeout(ringTimerRef.current);
    },
    [],
  );

  // Tutup panel saat klik di luar atau tekan Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const markRead = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setReadMap((prev) => {
      const next = new Map(prev);
      let changed = false;
      const stamp = Date.now();
      ids.forEach((id) => {
        if (!next.has(id)) {
          next.set(id, stamp);
          changed = true;
        }
      });
      if (!changed) return prev;
      while (next.size > READ_LIMIT) {
        const oldest = next.keys().next().value;
        if (!oldest) break;
        next.delete(oldest);
      }
      saveReadMap(next);
      return next;
    });
  }, []);

  const openItem = (item: LiveNotification) => {
    markRead([item.id]);
    if (item.target) {
      setOpen(false);
      onNavigate(item.target, item.focus);
    }
  };

  const markAllRead = () => markRead(notifications.map((item) => item.id));

  const bellLabel = unreadCount > 0
    ? `Notifikasi live, ${unreadCount} belum dibaca`
    : 'Notifikasi live';

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`icon-btn notif-bell${animated ? ' animated' : ''}${
          ringing ? ' ringing' : ''
        }${unreadCount > 0 ? ' has-unread' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-label={bellLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Notifikasi live"
      >
        <span className="notif-bell-stage" key={ringKey} aria-hidden="true">
          <span className="notif-bell-glow" />
          <span className="notif-bell-wave" />
          <span className="notif-bell-icon">
            <Icon name="bell" size={19} />
          </span>
        </span>
        {unreadCount > 0 && (
          <span className="notif-badge" aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className={`notif-panel${animated ? ' animated' : ''}`} role="dialog" aria-label="Panel notifikasi live">
          <div className="notif-head">
            <div className="notif-head-title">
              <span className="notif-head-bell" aria-hidden="true">
                <Icon name="bell" size={15} />
              </span>
              <strong>Notifikasi</strong>
              <span className="notif-live">
                <span className="live-dot" /> Live
              </span>
            </div>
            {unreadCount > 0 && (
              <button type="button" className="link-btn notif-read-all" onClick={markAllRead}>
                Tandai dibaca
              </button>
            )}
          </div>

          {!enabled ? (
            <div className="notif-empty">
              <span className="notif-empty-icon" aria-hidden="true">
                <Icon name="bell" size={22} />
              </span>
              <strong>Notifikasi sedang dimatikan</strong>
              <p>Aktifkan notifikasi di Pengaturan agar lonceng menampilkan info toko secara live.</p>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setOpen(false);
                  onNavigate('settings');
                }}
              >
                Buka Pengaturan
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="notif-empty">
              <span className="notif-empty-icon" aria-hidden="true">
                <Icon name="bell" size={22} />
              </span>
              <strong>Belum ada notifikasi</strong>
              <p>Notifikasi penting akan muncul otomatis saat ada pesanan, piutang, stok, rencana, atau aktivitas penting di log.</p>
            </div>
          ) : (
            <div className="notif-list">
              {notifications.map((item) => {
                const readAt = readMap.get(item.id);
                const unread = readAt === undefined;
                const daysLeft =
                  readAt === undefined
                    ? null
                    : Math.max(1, Math.ceil((readExpiry(readAt, retentionMonths) - now) / DAY_MS));
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`notif-item tone-${item.tone}${unread ? ' unread' : ''}`}
                    onClick={() => openItem(item)}
                    title="Klik untuk membuka detail terkait"
                  >
                    <span className={`notif-item-icon tone-${item.tone}`} aria-hidden="true">
                      <Icon name={item.icon} size={15} />
                    </span>
                    <span className="notif-item-main">
                      <strong>{item.title}</strong>
                      <span className="notif-item-msg">{item.message}</span>
                      <span className="notif-item-meta">
                        {item.time ? relativeTime(item.time, now) : item.tag}
                        {daysLeft !== null && ` • dihapus dalam ${daysLeft} hari`}
                      </span>
                    </span>
                    {unread && <span className="notif-unread-dot" aria-label="Belum dibaca" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="notif-foot">
            <span className="notif-foot-dot" aria-hidden="true" />
            <span className="notif-foot-text">
              Dibaca dihapus otomatis setelah {retentionMonths} bulan
            </span>
            <button
              type="button"
              className="link-btn notif-retention-btn"
              onClick={() => {
                setOpen(false);
                onNavigate('settings');
              }}
            >
              Atur
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
