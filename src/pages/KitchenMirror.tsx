import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import type { OrderStatus } from '../types';
import { ORDER_TYPE_LABEL, isKitchenOrder, orderStatusOf } from '../lib/orders';
import { formatTime, relativeTime, rupiah, todayKey } from '../lib/format';
import { useNow } from '../lib/storage';
import { notifyEvent } from '../lib/notify';
import { useThemeColors } from '../lib/theme';
import { ToastCenter } from '../components/ToastCenter';
import { MotionSprite } from '../components/MotionSprite';
import { Icon } from '../components/Icons';

/**
 * Label status versi layar dapur. Tahap `done` di dapur berarti masakan sudah
 * matang dan menunggu diambil kasir — bukan "sudah diambil pelanggan" seperti
 * di halaman Pesanan, jadi labelnya dipisah di sini.
 */
const KITCHEN_STATUS_LABEL: Record<OrderStatus, string> = {
  queued: 'Belum dibuat',
  working: 'Sedang dibuat',
  ready: 'Siap diambil kasir',
  done: 'Sudah diambil pelanggan',
};

/**
 * Live mirror dapur: layar khusus staf dapur di perangkat lain.
 * Data pesanan dibaca dari penyimpanan yang sama (sinkron lewat pairing),
 * jadi status yang diubah di sini langsung muncul di kasir.
 */
export function KitchenMirror() {
  const { settings, transactions, setOrderStatus } = useStore();
  useThemeColors(settings);
  const now = useNow(5000);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  );
  const seen = useRef<Map<string, OrderStatus>>(new Map());
  const ready = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    document.title = `Dapur • ${settings.name}`;
    return () => {
      document.title = 'Kasir Pro Gen Z — Point of Sale';
    };
  }, [settings.name]);

  const orders = useMemo(() => {
    const key = todayKey();
    return transactions
      .filter((tx) => todayKey(tx.createdAt) === key && isKitchenOrder(tx))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [transactions]);

  // Notifikasi saat pesanan baru masuk ke layar dapur.
  useEffect(() => {
    if (!ready.current) {
      orders.forEach((tx) => seen.current.set(tx.id, orderStatusOf(tx)));
      ready.current = true;
      return;
    }
    orders.forEach((tx) => {
      if (seen.current.has(tx.id)) return;
      seen.current.set(tx.id, orderStatusOf(tx));
      notifyEvent({
        title: `Pesanan baru ${tx.queueNo || tx.orderNo}`,
        message: `${ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}${tx.tableNo ? ` • meja ${tx.tableNo}` : ''} • ${tx.items.reduce((sum, item) => sum + item.qty, 0)} item`,
        tone: 'info',
        motion: 'alert',
        tag: `dapur-${tx.id}`,
      });
    });
  }, [orders]);

  const grouped = useMemo(() => {
    const map: Record<OrderStatus, typeof orders> = { queued: [], working: [], ready: [], done: [] };
    orders.forEach((tx) => map[orderStatusOf(tx)].push(tx));
    return map;
  }, [orders]);

  function update(id: string, status: OrderStatus, label: string) {
    setOrderStatus(id, status);
    notifyEvent({
      title: `Pesanan ${label} → ${KITCHEN_STATUS_LABEL[status]}`,
      message:
        status === 'ready'
          ? `Pesanan ${label} sudah matang, siap diambil kasir.`
          : status === 'working'
            ? `Dapur mulai mengerjakan pesanan ${label}.`
            : `Pesanan ${label} dikembalikan ke antrean.`,
      tone: status === 'ready' ? 'success' : 'info',
      motion: status === 'ready' ? 'happy' : 'due',
      tag: `dapur-${id}`,
    });
  }

  const columns: { status: OrderStatus; title: string; hint: string }[] = [
    { status: 'queued', title: 'Belum dibuat', hint: 'Pesanan baru masuk' },
    { status: 'working', title: 'Sedang dibuat', hint: 'Sedang dikerjakan' },
    { status: 'ready', title: 'Siap diambil kasir', hint: 'Sudah matang • menunggu kasir' },
  ];

  return (
    <div className="kitchen-page">
      <header className="kitchen-head">
        <div className="mirror-brand">
          <div className="mirror-mark">{settings.name.charAt(0).toUpperCase()}</div>
          <div>
            <div className="mirror-store">{settings.name}</div>
            <div className="mirror-sub">Layar dapur • pesanan real-time</div>
          </div>
        </div>
        <div className="kitchen-head-right">
          <span className="kitchen-clock mono">{clock}</span>
          <span className="mirror-live">
            <span className="live-dot" /> LIVE
          </span>
        </div>
      </header>

      <main className="kitchen-board">
        {columns.map((column) => (
          <section className={`kitchen-column kitchen-column-${column.status}`} key={column.status}>
            <div className="kitchen-column-head">
              <div>
                <strong>{column.title}</strong>
                <span>{column.hint}</span>
              </div>
              <span className="kitchen-count mono">{grouped[column.status].length}</span>
            </div>

            <div className="kitchen-list">
              {grouped[column.status].length === 0 ? (
                <div className="kitchen-empty">
                  <MotionSprite motion="idle" size={70} animated={settings.animationsEnabled} />
                  <span>Belum ada pesanan</span>
                </div>
              ) : (
                grouped[column.status].map((tx) => {
                  const locked = settings.payBeforeProcess && tx.paymentStatus === 'unpaid';
                  return (
                  <article className="kitchen-card" key={`${tx.id}-${column.status}`}>
                    <header className="kitchen-card-head">
                      <span className="kitchen-queue mono">{tx.queueNo || tx.orderNo}</span>
                      <span className={`badge order-badge-${column.status}`}>
                        {KITCHEN_STATUS_LABEL[column.status]}
                      </span>
                    </header>
                    <div className="kitchen-meta">
                      <span>{formatTime(tx.createdAt)}</span>
                      <span>{relativeTime(tx.createdAt, now)}</span>
                    </div>
                    <div className="order-tags">
                      <span className="badge badge-gray">{ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}</span>
                      {tx.tableNo && <span className="badge badge-gray">Meja {tx.tableNo}</span>}
                      {locked && <span className="badge badge-amber">Belum lunas — bayar dulu</span>}
                    </div>
                    <ul className="kitchen-items">
                      {tx.items.map((item, index) => (
                        <li key={`${tx.id}-${item.productId}-${index}`}>
                          <span className="kitchen-qty mono">{item.qty}×</span>
                          <span>
                            {item.name}
                            {item.digital ? <span className="badge badge-green digital-item-tag">Digital</span> : null}
                            {item.addOns?.length ? <em className="item-addon"> ({item.addOns.join(', ')})</em> : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {tx.note && <p className="kitchen-note">{tx.note}</p>}
                    <footer className="kitchen-card-foot">
                      <strong className="mono">{rupiah(tx.total)}</strong>
                      <div className="kitchen-actions">
                        {locked && (
                          <span className="order-wait">
                            <Icon name="alert" size={12} /> Bayar dulu sebelum diproses
                          </span>
                        )}
                        {!locked && column.status === 'queued' && (
                          <button
                            className="btn btn-sm btn-soft"
                            onClick={() => update(tx.id, 'working', tx.queueNo || tx.orderNo)}
                          >
                            Pesanan Sedang Dibuat
                          </button>
                        )}
                        {!locked && (column.status === 'queued' || column.status === 'working') && (
                          <button
                            className="btn btn-sm btn-primary kitchen-ready-btn"
                            // Tombol matang terkunci selama pesanan belum mulai dibuat.
                            disabled={column.status === 'queued'}
                            title={
                              column.status === 'queued'
                                ? 'Tekan “Pesanan Sedang Dibuat” dulu sebelum menandai pesanan matang.'
                                : undefined
                            }
                            onClick={() => update(tx.id, 'ready', tx.queueNo || tx.orderNo)}
                          >
                            <Icon name="check" size={13} /> Makanan Sudah Matang — Siap Diambil Kasir
                          </button>
                        )}
                        {!locked && column.status === 'ready' && (
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => update(tx.id, 'queued', tx.queueNo || tx.orderNo)}
                          >
                            <Icon name="refresh" size={13} /> Kembalikan
                          </button>
                        )}
                      </div>
                    </footer>
                  </article>
                  );
                })
              )}
            </div>
          </section>
        ))}
      </main>

      <footer className="mirror-foot">
        Pesanan dari kasir tampil di sini otomatis • status tersinkron dua arah
      </footer>
      <ToastCenter />
    </div>
  );
}
