import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import type { OrderStatus, Transaction } from '../types';
import {
  ORDER_STATUS_LABEL,
  ORDER_STATUS_ORDER,
  ORDER_TYPE_LABEL,
  isDigitalOnlyOrder,
  orderStatusOf,
  queueSpeechNo,
} from '../lib/orders';
import { formatTime, relativeTime, rupiah, todayKey } from '../lib/format';
import { kitchenMirrorUrl } from '../lib/mirror';
import { openChildWindow } from '../lib/fullscreen';
import { useNow } from '../lib/storage';
import { isLaundryOrder } from '../lib/laundry';
import { announce } from '../lib/voice';
import { Icon } from '../components/Icons';
import type { FocusRequest } from '../lib/focusTarget';

const STATUS_META: Record<OrderStatus, { tone: string; hint: string; title: string }> = {
  queued: { tone: 'queued', hint: 'Menunggu dikerjakan dapur', title: 'Antrean' },
  working: { tone: 'working', hint: 'Sedang dibuat dapur', title: 'Dikerjakan' },
  ready: { tone: 'ready', hint: 'Matang • siap diambil kasir', title: 'Siap diambil' },
  done: { tone: 'done', hint: 'Sudah diserahkan ke pelanggan', title: 'Sudah diambil' },
};

export function OrdersPage({ focus }: { focus?: FocusRequest | null }) {
  const { transactions, setOrderStatus, settings, updateSettings } = useStore();
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [called, setCalled] = useState<Transaction | null>(null);
  const [focusedOrder, setFocusedOrder] = useState<string | null>(null);
  const callTimer = useRef<number | undefined>(undefined);
  const now = useNow(5000);

  useEffect(() => () => window.clearTimeout(callTimer.current), []);

  // Dibuka dari notifikasi: pastikan kartu pesanan terlihat lalu sorot detailnya.
  useEffect(() => {
    if (focus?.kind !== 'order') return undefined;
    const tx = transactions.find((item) => item.id === focus.id);
    if (!tx) return undefined;
    setScope(todayKey(tx.createdAt) === todayKey() ? 'today' : 'all');
    setFocusedOrder(tx.id);
    const scrollTimer = window.setTimeout(() => {
      document
        .querySelector(`[data-order-id="${tx.id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 160);
    const clearTimer = window.setTimeout(() => setFocusedOrder(null), 5500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
    // Hanya bereaksi saat tautan notifikasi baru masuk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  /** Panggilan antrean pelanggan, lalu tampilkan banner. */
  function callCustomer(tx: Transaction) {
    const label = tx.queueNo?.trim();
    if (!label) return;
    setCalled(tx);
    window.clearTimeout(callTimer.current);
    callTimer.current = window.setTimeout(() => setCalled(null), 9000);
    announce(`Panggilan untuk antrean ${queueSpeechNo(label)}. Silakan menuju kasir.`, { force: true });
  }

  const orders = useMemo(() => {
    const key = todayKey();
    // Pesanan Mode Laundry & tagihan rental punya antrean sendiri di halamannya masing-masing.
    const nonLaundry = transactions.filter((tx) => !isLaundryOrder(tx) && !tx.rental);
    const list = scope === 'today'
      ? nonLaundry.filter((tx) => todayKey(tx.createdAt) === key)
      : nonLaundry;
    return [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [transactions, scope]);

  // Pesanan yang seluruh itemnya digital dipisah dari antrean dapur.
  const kitchenOrders = useMemo(() => orders.filter((tx) => !isDigitalOnlyOrder(tx)), [orders]);
  const digitalOrders = useMemo(() => orders.filter(isDigitalOnlyOrder), [orders]);

  const grouped = useMemo(() => {
    const map: Record<OrderStatus, typeof kitchenOrders> = { queued: [], working: [], ready: [], done: [] };
    kitchenOrders.forEach((tx) => map[orderStatusOf(tx)].push(tx));
    return map;
  }, [kitchenOrders]);

  function move(id: string, status: OrderStatus) {
    // Toast status dikirim OrderNotifier supaya tidak dobel di layar kasir.
    setOrderStatus(id, status);
  }

  return (
    <div className="page-stack">
      {called && (
        <div className="queue-call-banner" role="status" aria-live="assertive" key={called.id}>
          <Icon name="megaphone" size={22} />
          <div className="queue-call-text">
            <span>Panggilan untuk antrean</span>
            <strong className="mono">{called.queueNo}</strong>
          </div>
          <div className="queue-call-actions">
            <button type="button" className="btn btn-sm queue-call-repeat" onClick={() => callCustomer(called)}>
              Ulangi panggilan
            </button>
            <button type="button" className="queue-call-close" onClick={() => setCalled(null)} aria-label="Tutup panggilan antrean">
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>
      )}
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Pesanan {scope === 'today' ? 'hari ini' : 'semua'}</div>
            <div className="stat-value">{orders.length}</div>
            <div className="stat-foot">
              {orders.reduce((sum, tx) => sum + tx.total, 0) === 0 ? 'Belum ada omzet' : rupiah(orders.reduce((sum, tx) => sum + tx.total, 0))}
              {digitalOrders.length > 0 ? ` • ${digitalOrders.length} pesanan digital` : ''}
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Antrean</div>
            <div className="stat-value">{grouped.queued.length}</div>
            <div className="stat-foot">Belum disentuh dapur</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Sedang dikerjakan</div>
            <div className="stat-value">{grouped.working.length}</div>
            <div className="stat-foot">Sedang dibuat</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Siap diambil</div>
            <div className="stat-value">{grouped.ready.length}</div>
            <div className="stat-foot">Sudah matang, tunggu kasir</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Sudah diambil</div>
            <div className="stat-value">{grouped.done.length}</div>
            <div className="stat-foot">Pesanan selesai</div>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Antrean Pesanan</div>
            <div className="page-sub">
              Antrean → Dikerjakan → Siap diambil → Sudah diambil. Kasir baru bisa menyerahkan pesanan
              setelah dapur menekan tombol “Makanan Sudah Matang — Siap Diambil Kasir”.
              {settings.laundryEnabled
                ? ' Mode Laundry aktif: pesanan laundry berjalan terpisah di menu Laundry.'
                : ''}
            </div>
          </div>
          <div className="head-actions">
            <span
              className={`badge ${settings.payBeforeProcess ? 'badge-green' : 'badge-blue'}`}
              title="Alur pembayaran pesanan di Pengaturan"
            >
              {settings.payBeforeProcess ? 'Bayar sebelum diproses' : 'Bayar setelah diterima'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoQueueEnabled}
              className={`giveaway-switch order-auto-switch ${settings.autoQueueEnabled ? 'on' : ''}`}
              title="Setiap pesanan baru otomatis mendapat nomor antrean"
              onClick={() => updateSettings({ autoQueueEnabled: !settings.autoQueueEnabled })}
            >
              <span className="giveaway-knob" />
              Auto tampilkan no antrean
            </button>
            <div className="seg">
              <button className={scope === 'today' ? 'active' : ''} onClick={() => setScope('today')}>
                Hari ini
              </button>
              <button className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}>
                Semua
              </button>
            </div>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => openChildWindow(kitchenMirrorUrl(), 'kasir-dapur')}
              title="Buka layar dapur di tab lain"
            >
              <Icon name="pos" size={15} /> Layar Dapur
            </button>
          </div>
        </div>

        <div className="order-board">
          {ORDER_STATUS_ORDER.map((status) => (
            <div className={`order-column order-column-${STATUS_META[status].tone}`} key={status}>
              <div className="order-column-head">
                <span>{STATUS_META[status].title}</span>
                <strong>{grouped[status].length}</strong>
              </div>

              {grouped[status].length === 0 ? (
                <div className="order-empty">Belum ada pesanan</div>
              ) : (
                grouped[status].map((tx) => (
                  <article
                    className={`order-card${focusedOrder === tx.id ? ' order-card-focus' : ''}`}
                    data-order-id={tx.id}
                    key={`${tx.id}-${status}`}
                  >
                    <header className="order-card-head">
                      <div>
                        <div className="order-no mono">{tx.queueNo || tx.orderNo}</div>
                        <div className="order-time">
                          {formatTime(tx.createdAt)} • {relativeTime(tx.createdAt, now)}
                        </div>
                      </div>
                      <span className={`badge order-badge-${STATUS_META[status].tone}`}>
                        {ORDER_STATUS_LABEL[status]}
                      </span>
                    </header>

                    <div className="order-tags">
                      <span className="badge badge-gray">{ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}</span>
                      {tx.items.some((item) => item.digital) && (
                        <span className="badge badge-green">Ada produk digital</span>
                      )}
                      {tx.tableNo && <span className="badge badge-gray">Meja {tx.tableNo}</span>}
                      {tx.customer && <span className="badge badge-gray">{tx.customer}</span>}
                      {tx.resi && <span className="badge badge-gray mono">Resi {tx.resi}</span>}
                    </div>

                    {tx.note && (
                      <p className="order-note">
                        <Icon name="note" size={13} />
                        <span>{tx.note}</span>
                      </p>
                    )}

                    <ul className="order-items">
                      {tx.items.map((item, index) => (
                        <li key={`${tx.id}-${item.productId}-${index}`}>
                          <span className="order-qty mono">{item.qty}×</span>
                          <span className="order-item-name">
                            {item.name}
                            {item.digital ? <span className="badge badge-green digital-item-tag">Digital</span> : null}
                            {item.addOns?.length ? <em className="item-addon"> ({item.addOns.join(', ')})</em> : null}
                          </span>
                          <span className="order-item-price mono">{rupiah(item.price * item.qty)}</span>
                        </li>
                      ))}
                    </ul>

                    <footer className="order-card-foot">
                      <strong className="order-total mono">{rupiah(tx.total)}</strong>
                      <div className="order-actions">
                        {/* Status antrean hanya boleh diubah dari Layar Dapur; antrean kasir
                            menampilkan progres apa adanya sampai makanan matang. */}
                        {settings.payBeforeProcess && tx.paymentStatus === 'unpaid' && (
                          <span
                            className="order-wait"
                            title="Alur bayar sebelum diproses: lunasi dulu di halaman Piutang agar pesanan bisa diproses."
                          >
                            <Icon name="alert" size={12} /> Belum lunas — bayar dulu
                          </span>
                        )}
                        {!(
                          settings.payBeforeProcess && tx.paymentStatus === 'unpaid'
                        ) &&
                          (status === 'queued' || status === 'working') && (
                            <span
                              className="order-wait"
                              title="Menunggu dapur menandai makanan matang. Kasir tidak bisa mengambil lebih dulu."
                            >
                              <Icon name="clock" size={12} /> Menunggu dapur
                            </span>
                          )}
                        {!(
                          settings.payBeforeProcess && tx.paymentStatus === 'unpaid'
                        ) &&
                          status === 'ready' &&
                          tx.queueNo && (
                            <button
                              className="btn btn-sm btn-soft"
                              title={`Panggilan untuk antrean ${tx.queueNo}`}
                              onClick={() => callCustomer(tx)}
                            >
                              <Icon name="megaphone" size={13} /> Panggil antrean
                            </button>
                          )}
                        {!(
                          settings.payBeforeProcess && tx.paymentStatus === 'unpaid'
                        ) &&
                          status === 'ready' && (
                            <button
                              className="btn btn-sm btn-primary"
                              onClick={() => move(tx.id, 'done')}
                            >
                              <Icon name="check" size={13} /> Serahkan ke pelanggan
                            </button>
                          )}
                        {status === 'done' && (
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => move(tx.id, 'ready')}
                          >
                            <Icon name="refresh" size={13} /> Kembalikan
                          </button>
                        )}
                      </div>
                    </footer>
                  </article>
                ))
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Pesanan Digital</div>
            <div className="page-sub">
              Pesanan yang seluruh itemnya produk digital dipisah dari antrean dapur. Produk fisik atau
              campuran fisik + digital tetap masuk antrean di atas.
            </div>
          </div>
          <span className="badge badge-green">{digitalOrders.length} pesanan</span>
        </div>

        {digitalOrders.length === 0 ? (
          <div className="order-empty">Belum ada pesanan digital</div>
        ) : (
          <div className="digital-order-grid">
            {[...digitalOrders].reverse().map((tx) => (
              <article
                className={`order-card digital-order-card${focusedOrder === tx.id ? ' order-card-focus' : ''}`}
                data-order-id={tx.id}
                key={tx.id}
              >
                <header className="order-card-head">
                  <div>
                    <div className="order-no mono">{tx.orderNo}</div>
                    <div className="order-time">
                      {formatTime(tx.createdAt)} • {relativeTime(tx.createdAt, now)}
                    </div>
                  </div>
                  <span className="badge badge-green">Digital</span>
                </header>

                <div className="order-tags">
                  <span className="badge badge-gray">{ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}</span>
                  {tx.customer && <span className="badge badge-gray">{tx.customer}</span>}
                  {tx.resi && <span className="badge badge-gray mono">Resi {tx.resi}</span>}
                </div>

                {tx.note && (
                  <p className="order-note">
                    <Icon name="note" size={13} />
                    <span>{tx.note}</span>
                  </p>
                )}

                <ul className="order-items">
                  {tx.items.map((item, index) => (
                    <li key={`${tx.id}-${item.productId}-${index}`}>
                      <span className="order-qty mono">{item.qty}×</span>
                      <span className="order-item-name">
                        {item.name}
                        {item.digital ? <span className="badge badge-green digital-item-tag">Digital</span> : null}
                        {item.addOns?.length ? <em className="item-addon"> ({item.addOns.join(', ')})</em> : null}
                      </span>
                      <span className="order-item-price mono">{rupiah(item.price * item.qty)}</span>
                    </li>
                  ))}
                </ul>

                <footer className="order-card-foot">
                  <strong className="order-total mono">{rupiah(tx.total)}</strong>
                  <span className="order-wait">
                    <Icon name={tx.paymentStatus === 'unpaid' ? 'clock' : 'check'} size={12} />
                    {tx.paymentStatus === 'unpaid' ? 'Belum dibayar' : 'Sudah dibayar • tanpa dapur'}
                  </span>
                </footer>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
