import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import type { OrderType } from '../types';
import { ORDER_TYPE_LABEL, isDigitalOnlyCart, nextQueueNumber } from '../lib/orders';
import { rupiah } from '../lib/format';
import { notifyEvent } from '../lib/notify';
import { Icon } from './Icons';
import { OrderOptions } from './pay/OrderOptions';

/**
 * Simpan pesanan sebagai piutang ("Bayar Nanti"): stok langsung dipotong,
 * pembayaran dicatat nanti dari halaman Piutang.
 */
export function DeferredBillModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { cart, totals, settings, customer, transactions, checkout } = useStore();
  const digitalOnly = isDigitalOnlyCart(cart);
  const [orderType, setOrderType] = useState<OrderType>('dine-in');
  const [tableNo, setTableNo] = useState('');
  const [queueNo, setQueueNo] = useState('');
  const [resi, setResi] = useState('');
  const [schedule, setSchedule] = useState('');
  const [shipping, setShipping] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setOrderType(digitalOnly ? 'online' : 'dine-in');
    setTableNo('');
    setQueueNo('');
    setResi('');
    setSchedule('');
    setShipping('');
    setNote('');
    setError('');
  }, [open, digitalOnly]);

  // Pesanan yang seluruh itemnya digital selalu memakai jenis Online.
  useEffect(() => {
    if (!open || !digitalOnly) return;
    setOrderType('online');
  }, [open, digitalOnly]);

  useEffect(() => {
    if (!open) return;
    if (orderType === 'dine-in') {
      setQueueNo('');
      return;
    }
    setQueueNo(nextQueueNumber(transactions));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderType]);

  if (!open) return null;

  const shippingNum = orderType === 'online' ? Math.max(0, Number(shipping || 0)) : 0;
  const total = totals.total + shippingNum;

  function save() {
    setError('');
    try {
      const created = checkout({
        method: 'cash',
        paid: 0,
        deferred: true,
        orderType,
        tableNo: orderType === 'dine-in' ? tableNo : '',
        queueNo: orderType === 'dine-in' ? '' : queueNo,
        resi: orderType === 'online' ? resi : '',
        schedule: orderType === 'online' ? schedule : '',
        shipping: shippingNum,
        note,
      });
      notifyEvent({
        title: `Piutang ${created.queueNo || created.orderNo}`,
        message: `${ORDER_TYPE_LABEL[orderType]} • ${rupiah(created.total)} — bayar nanti dari halaman Piutang.`,
        tone: 'warning',
        motion: 'due',
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Bayar Nanti (Piutang)</div>
            <div className="modal-sub">
              {totals.itemCount} item • {settings.name}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body">
          <div className="pay-total">
            <span>Total piutang</span>
            <strong>{rupiah(total)}</strong>
          </div>
          <div className="hint-box">
            <Icon name="info" size={14} />{' '}
            {digitalOnly
              ? 'Pesanan digital tidak masuk antrean dapur dan jenis pesanannya Online. Sisa stok tidak dipotong, pembayaran dicatat saat pelanggan melunasi.'
              : 'Pesanan langsung masuk antrean dapur dan piutang. Stok dipotong sekarang, pembayaran dicatat saat pelanggan melunasi.'}
          </div>

          <OrderOptions
            orderType={orderType}
            tableNo={tableNo}
            queueNo={queueNo}
            resi={resi}
            schedule={schedule}
            shipping={shipping}
            onOrderType={(next) => {
              if (digitalOnly) return;
              setOrderType(next);
            }}
            onTableNo={setTableNo}
            onQueueNo={setQueueNo}
            onResi={setResi}
            onSchedule={setSchedule}
            onShipping={setShipping}
            onChange={() => setError('')}
            locked={digitalOnly}
          />

          <label className="field">
            <span>
              Catatan pesanan <em>(opsional)</em>
            </span>
            <textarea
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Mis. tanpa sambal, diambil jam 15.00"
              maxLength={160}
            />
          </label>

          <div className="deferred-customer">
            <Icon name="user" size={15} />
            <span>{customer.trim() || 'Pelanggan umum'}</span>
            <em>Ubah nama pelanggan di keranjang bila perlu.</em>
          </div>

          {error && (
            <div className="alert alert-danger">
              <Icon name="alert" size={16} /> {error}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <button className="btn btn-primary btn-block btn-lg" onClick={save} disabled={!cart.length}>
            <Icon name="receipt" size={18} /> Simpan ke Piutang {rupiah(total)}
          </button>
        </div>
      </div>
    </div>
  );
}
