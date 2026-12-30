import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import type { OrderType } from '../types';
import { ORDER_TYPE_LABEL, isDigitalOnlyCart, nextQueueNumber } from '../lib/orders';
import { rupiah } from '../lib/format';
import { notifyEvent } from '../lib/notify';
import {
  RECEIVABLE_WA_TEMPLATES,
  receivableWhatsAppMessage,
  type ReceivableWaTemplateId,
} from '../lib/receivables';
import { isValidPhone, normalizePhone, waLink } from '../lib/whatsapp';
import { Icon } from './Icons';
import { WhatsAppIcon } from './WhatsAppIcon';
import { OrderOptions } from './pay/OrderOptions';
import { useMarketplaceFee } from './pay/useMarketplaceFee';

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
  const [shippingLink, setShippingLink] = useState('');
  const [schedule, setSchedule] = useState('');
  const [shipping, setShipping] = useState('');
  const marketplaceFee = useMarketplaceFee({
    enabled: orderType === 'online',
    subtotal: Math.max(0, totals.subtotal - totals.discount),
    items: cart,
  });
  const [note, setNote] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [waTemplate, setWaTemplate] = useState<ReceivableWaTemplateId>('reminder');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setOrderType(digitalOnly ? 'online' : 'dine-in');
    setTableNo('');
    setQueueNo('');
    setResi('');
    setShippingLink('');
    setSchedule('');
    setShipping('');
    marketplaceFee.reset();
    setNote('');
    setCustomerPhone('');
    setWaTemplate('reminder');
    setError('');
  }, [open, digitalOnly]);

  // Pesanan yang seluruh itemnya digital selalu memakai jenis Online.
  useEffect(() => {
    if (!open || !digitalOnly) return;
    setOrderType('online');
  }, [open, digitalOnly]);

  useEffect(() => {
    if (!open) return;
    if (!settings.autoQueueEnabled) {
      setQueueNo('');
      return;
    }
    setQueueNo(nextQueueNumber(transactions, orderType));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderType, settings.autoQueueEnabled]);

  if (!open) return null;

  const shippingNum = orderType === 'online' ? Math.max(0, Number(shipping || 0)) : 0;
  const total = totals.total + shippingNum;
  const phoneTrim = customerPhone.trim();
  const phoneValid = isValidPhone(phoneTrim);
  const templatePreview = receivableWhatsAppMessage(
    { customer: customer.trim(), orderNo: '(otomatis)', createdAt: new Date().toISOString(), total },
    settings,
    waTemplate,
  );

  const payBeforeBlocked = settings.payBeforeProcess;

  function save(sendWhatsApp = false) {
    setError('');
    if (payBeforeBlocked) {
      setError('Alur pembayaran: bayar sebelum diproses. Pesanan harus dibayar lunas dulu sebelum diproses.');
      return;
    }
    if (phoneTrim && !phoneValid) {
      setError('Nomor WhatsApp pelanggan belum valid. Contoh: 0812-3456-7890.');
      return;
    }
    try {
      const phone = phoneValid ? normalizePhone(phoneTrim) : '';
      const created = checkout({
        method: 'cash',
        paid: 0,
        deferred: true,
        orderType,
        tableNo: orderType === 'dine-in' ? tableNo : '',
        queueNo: queueNo.trim(),
        resi: orderType === 'online' ? resi : '',
        shippingLink: orderType === 'online' ? shippingLink : '',
        schedule: orderType === 'online' ? schedule : '',
        shipping: shippingNum,
        platformName: orderType === 'online' ? marketplaceFee.platformName || undefined : undefined,
        platformFee: orderType === 'online' ? marketplaceFee.platformFee || undefined : undefined,
        note,
        customerPhone: phone || undefined,
      });
      notifyEvent({
        title: `Piutang ${created.queueNo || created.orderNo}`,
        message: `${ORDER_TYPE_LABEL[orderType]} • ${rupiah(created.total)} — bayar nanti dari halaman Piutang.`,
        tone: 'warning',
        motion: 'due',
      });
      if (sendWhatsApp && phone) {
        const tab = window.open(
          waLink(phone, receivableWhatsAppMessage(created, settings, waTemplate)),
          '_blank',
        );
        if (!tab) {
          notifyEvent({
            title: 'Tab WhatsApp diblokir',
            message: 'Izinkan pop-up untuk situs ini, lalu tagih piutang dari halaman Piutang.',
            tone: 'warning',
            motion: 'due',
          });
        }
      }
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
          {payBeforeBlocked && (
            <div className="alert alert-warn">
              <Icon name="alert" size={16} /> Alur pembayaran sedang “Bayar sebelum diproses”. Bayar lunas
              pesanan lewat Bayar Sekarang; Bayar Nanti dinonaktifkan.
            </div>
          )}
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
            shippingLink={shippingLink}
            schedule={schedule}
            shipping={shipping}
            onOrderType={(next) => {
              if (digitalOnly) return;
              setOrderType(next);
            }}
            onTableNo={setTableNo}
            onQueueNo={setQueueNo}
            onResi={setResi}
            onShippingLink={setShippingLink}
            onSchedule={setSchedule}
            onShipping={setShipping}
            onChange={() => setError('')}
            locked={digitalOnly}
            autoQueue={settings.autoQueueEnabled}
            marketplaceFee={marketplaceFee}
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

          <div className="deferred-wa">
            <div className="receivable-wa-head">
              <WhatsAppIcon size={18} />
              <div>
                <strong>Tagih via WhatsApp</strong>
                <span>Opsional — simpan nomor dan pilih template pesan pengingat piutang.</span>
              </div>
            </div>
            <div className="deferred-wa-grid">
              <label className="field">
                <span>
                  Nomor WhatsApp pelanggan <em>(opsional)</em>
                </span>
                <input
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(event) => {
                    setCustomerPhone(event.target.value);
                    setError('');
                  }}
                  placeholder="0812-3456-7890"
                  maxLength={20}
                />
              </label>
              <label className="field">
                <span>Template pesan</span>
                <select
                  value={waTemplate}
                  onChange={(event) => setWaTemplate(event.target.value as ReceivableWaTemplateId)}
                >
                  {RECEIVABLE_WA_TEMPLATES.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {customerPhone.trim() && !phoneValid && (
              <div className="field-note">Nomor belum valid. Contoh: 0812-3456-7890.</div>
            )}
            <div className="wa-template-preview">{templatePreview}</div>
          </div>

          {error && (
            <div className="alert alert-danger">
              <Icon name="alert" size={16} /> {error}
            </div>
          )}
        </div>

        <div className="modal-foot deferred-foot">
          <button
            type="button"
            className="btn btn-primary btn-block btn-lg"
            onClick={() => save(false)}
            disabled={!cart.length || payBeforeBlocked}
          >
            <Icon name="receipt" size={18} /> Simpan ke Piutang {rupiah(total)}
          </button>
          <button
            type="button"
            className="btn btn-wa btn-block btn-lg"
            onClick={() => save(true)}
            disabled={!cart.length || !phoneValid || payBeforeBlocked}
            title={phoneValid ? 'Simpan piutang lalu buka chat WhatsApp' : 'Isi nomor WhatsApp pelanggan dulu'}
          >
            <WhatsAppIcon size={17} /> Simpan &amp; Tagih via WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
