import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import type { OrderStatus } from '../types';
import {
  ORDER_STATUS_LABEL,
  ORDER_STATUS_ORDER,
  ORDER_TYPE_LABEL,
  orderStatusOf,
} from '../lib/orders';
import { formatTime, relativeTime, rupiah, todayKey } from '../lib/format';
import { kitchenMirrorUrl } from '../lib/mirror';
import { useNow } from '../lib/storage';
import { Icon } from '../components/Icons';

const STATUS_META: Record<OrderStatus, { tone: string; hint: string }> = {
  queued: { tone: 'queued', hint: 'Menunggu dikerjakan dapur' },
  working: { tone: 'working', hint: 'Sedang dibuat dapur' },
  done: { tone: 'done', hint: 'Sudah diambil pelanggan' },
};

export function OrdersPage() {
  const { transactions, setOrderStatus } = useStore();
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const now = useNow(5000);

  const orders = useMemo(() => {
    const key = todayKey();
    const list = scope === 'today'
      ? transactions.filter((tx) => todayKey(tx.createdAt) === key)
      : transactions;
    return [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [transactions, scope]);

  const grouped = useMemo(() => {
    const map: Record<OrderStatus, typeof orders> = { queued: [], working: [], done: [] };
    orders.forEach((tx) => map[orderStatusOf(tx)].push(tx));
    return map;
  }, [orders]);

  function move(id: string, status: OrderStatus) {
    // Toast status dikirim OrderNotifier supaya tidak dobel di layar kasir.
    setOrderStatus(id, status);
  }

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Pesanan {scope === 'today' ? 'hari ini' : 'semua'}</div>
            <div className="stat-value">{orders.length}</div>
            <div className="stat-foot">{orders.reduce((sum, tx) => sum + tx.total, 0) === 0 ? 'Belum ada omzet' : rupiah(orders.reduce((sum, tx) => sum + tx.total, 0))}</div>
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
            <div className="page-sub">Status Antrean → Sedang dikerjakan → Sudah diambil, sinkron dengan layar dapur.</div>
          </div>
          <div className="head-actions">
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
              onClick={() => window.open(kitchenMirrorUrl(), 'kasir-dapur')}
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
                <span>{status === 'queued' ? 'Antrean' : status === 'working' ? 'Dikerjakan' : 'Sudah diambil'}</span>
                <strong>{grouped[status].length}</strong>
              </div>

              {grouped[status].length === 0 ? (
                <div className="order-empty">Belum ada pesanan</div>
              ) : (
                grouped[status].map((tx) => (
                  <article className="order-card" key={`${tx.id}-${status}`}>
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
                      {tx.tableNo && <span className="badge badge-gray">Meja {tx.tableNo}</span>}
                      {tx.customer && <span className="badge badge-gray">{tx.customer}</span>}
                      {tx.resi && <span className="badge badge-gray mono">Resi {tx.resi}</span>}
                    </div>

                    <ul className="order-items">
                      {tx.items.map((item, index) => (
                        <li key={`${tx.id}-${item.productId}-${index}`}>
                          <span className="order-qty mono">{item.qty}×</span>
                          <span className="order-item-name">
                            {item.name}
                            {item.addOns?.length ? <em className="item-addon"> ({item.addOns.join(', ')})</em> : null}
                          </span>
                          <span className="order-item-price mono">{rupiah(item.price * item.qty)}</span>
                        </li>
                      ))}
                    </ul>

                    <footer className="order-card-foot">
                      <strong className="order-total mono">{rupiah(tx.total)}</strong>
                      <div className="order-actions">
                        {status !== 'working' && (
                          <button
                            className="btn btn-sm btn-soft"
                            onClick={() => move(tx.id, 'working')}
                          >
                            <Icon name="clock" size={13} /> Dikerjakan
                          </button>
                        )}
                        {status !== 'done' && (
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={() => move(tx.id, 'done')}
                          >
                            <Icon name="check" size={13} /> Sudah diambil
                          </button>
                        )}
                        {status === 'done' && (
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => move(tx.id, 'queued')}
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
    </div>
  );
}
