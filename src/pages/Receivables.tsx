import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import type { PaymentMethod } from '../types';
import {
  RECEIVABLE_STATUS_LABEL,
  RECEIVABLE_WA_TEMPLATES,
  paymentLabel,
  receivableList,
  receivableTotal,
  receivableWhatsAppMessage,
  settledList,
  settledReceivableAt,
  type ReceivableWaTemplateId,
} from '../lib/receivables';
import { isValidPhone, normalizePhone, waLink } from '../lib/whatsapp';
import { WhatsAppIcon } from '../components/WhatsAppIcon';
import { ORDER_TYPE_LABEL } from '../lib/orders';
import { formatDateTime, plainNumber, rupiah } from '../lib/format';
import { validateQris, toDynamicQris } from '../lib/qris';
import { QrImage } from '../components/QrImage';
import { Icon } from '../components/Icons';
import { notifyEvent } from '../lib/notify';
import { useNow } from '../lib/storage';
import type { FocusRequest } from '../lib/focusTarget';

/**
 * Piutang: pesanan "Bayar Nanti" dari kasir. Setiap piutang bisa dilihat
 * detailnya, dibayar dengan tunai atau QRIS, lalu berubah status menjadi lunas
 * dengan notifikasi toast maskot.
 */
export function ReceivablesPage({ focus }: { focus?: FocusRequest | null }) {
  const { transactions, settings, settleReceivable, setReceivablePhone } = useStore();
  const unpaid = useMemo(() => receivableList(transactions), [transactions]);
  const history = useMemo(() => settledList(transactions), [transactions]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cash, setCash] = useState('');
  const [error, setError] = useState('');
  const [waPhone, setWaPhone] = useState('');
  const [waTemplate, setWaTemplate] = useState<ReceivableWaTemplateId>('reminder');
  const [waError, setWaError] = useState('');
  const now = useNow(15000);

  useEffect(() => {
    if (selectedId && unpaid.some((tx) => tx.id === selectedId)) return;
    setSelectedId(unpaid[0]?.id ?? null);
  }, [unpaid, selectedId]);

  // Dibuka dari notifikasi: pilih piutang yang diklik dan tampilkan detailnya.
  useEffect(() => {
    if (focus?.kind !== 'receivable') return undefined;
    if (!unpaid.some((tx) => tx.id === focus.id)) return undefined;
    setSelectedId(focus.id);
    const scrollTimer = window.setTimeout(() => {
      document
        .querySelector(`[data-receivable-id="${focus.id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(scrollTimer);
    // Hanya bereaksi saat tautan notifikasi baru masuk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  const selected = unpaid.find((tx) => tx.id === selectedId) ?? null;
  const cashNum = Number(cash || 0);

  useEffect(() => {
    setMethod('cash');
    setCash('');
    setError('');
    const tx = unpaid.find((item) => item.id === selectedId);
    setWaPhone(tx?.customerPhone || tx?.loyaltyPhone || '');
    setWaError('');
    // Nomor hanya diisi ulang saat pilihan piutang berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const qrisInfo = useMemo<{ payload: string } | { error: string } | null>(() => {
    if (!selected || method !== 'qris' || !settings.staticQris) return null;
    const check = validateQris(settings.staticQris);
    if (!check.ok) return { error: check.message };
    try {
      return { payload: toDynamicQris(settings.staticQris, selected.total, undefined, { separateTipTag: settings.qrisTipTags }).payload };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [selected, method, settings.staticQris, settings.qrisTipTags]);

  function settle() {
    if (!selected) return;
    if (method === 'cash' && cashNum < selected.total) {
      setError(`Uang tunai kurang ${rupiah(selected.total - cashNum)} dari total piutang.`);
      return;
    }
    settleReceivable(selected.id, { method, paid: method === 'cash' ? cashNum : selected.total });
    notifyEvent({
      title: 'Piutang lunas',
      message: `${selected.orderNo} • ${paymentLabel(method)} ${rupiah(selected.total)}${
        method === 'cash' && cashNum > selected.total ? ` • kembalian ${rupiah(cashNum - selected.total)}` : ''
      }`,
      tone: 'success',
      motion: 'happy',
    });
    setCash('');
    setError('');
  }

  /** Buka chat WhatsApp pelanggan berisi pengingat tagihan piutang. */
  function tagihViaWhatsApp() {
    if (!selected) return;
    const raw = waPhone.trim();
    if (!isValidPhone(raw)) {
      setWaError('Nomor WhatsApp pelanggan belum valid. Contoh: 0812-3456-7890.');
      return;
    }
    const phone = normalizePhone(raw);
    if (phone !== (selected.customerPhone ?? '')) setReceivablePhone(selected.id, phone);
    setWaError('');
    const tab = window.open(waLink(phone, receivableWhatsAppMessage(selected, settings, waTemplate)), '_blank');
    if (!tab) {
      setWaError('Tab WhatsApp diblokir browser. Izinkan pop-up untuk situs ini, lalu coba lagi.');
      return;
    }
    notifyEvent({
      title: 'Tagih via WhatsApp',
      message: `Chat untuk ${selected.customer || 'pelanggan'} dibuka dengan pengingat piutang ${rupiah(selected.total)}.`,
      tone: 'info',
      motion: 'idle',
    });
  }

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Total piutang</div>
            <div className="stat-value">{rupiah(receivableTotal(unpaid))}</div>
            <div className="stat-foot">{unpaid.length} pesanan belum dibayar</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Piutang terbesar</div>
            <div className="stat-value">{rupiah(unpaid.reduce((max, tx) => Math.max(max, tx.total), 0))}</div>
            <div className="stat-foot">Satu pesanan</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Sudah dilunasi</div>
            <div className="stat-value">{history.length}</div>
            <div className="stat-foot">Pembayaran piutang terbaru</div>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Piutang Pesanan</div>
            <div className="page-sub">
              Pesanan dari tombol “Bayar Nanti” di kasir. Pilih pesanan untuk melihat detail dan melunasi.
            </div>
          </div>
          <span className="badge badge-amber">{unpaid.length} belum dibayar</span>
        </div>

        {unpaid.length === 0 ? (
          <div className="card-body">
            <div className="empty small">
              Tidak ada piutang. Tekan “Bayar Nanti” di samping tombol Mirror pada halaman Kasir untuk mencatat
              pembayaran yang ditunda.
            </div>
          </div>
        ) : (
          <div className="receivable-layout">
            <div className="receivable-list">
              {unpaid.map((tx) => (
                <button
                  type="button"
                  key={tx.id}
                  className={`receivable-item ${tx.id === selectedId ? 'active' : ''}`}
                  data-receivable-id={tx.id}
                  onClick={() => setSelectedId(tx.id)}
                >
                  <div className="receivable-item-head">
                    <strong className="mono">{tx.queueNo || tx.orderNo}</strong>
                    <span className="badge badge-amber">{RECEIVABLE_STATUS_LABEL.unpaid}</span>
                  </div>
                  <div className="receivable-item-meta">
                    <span>{tx.customer || 'Pelanggan umum'}</span>
                    <span>{formatDateTime(tx.createdAt)}</span>
                  </div>
                  <div className="receivable-item-foot">
                    <span className="badge badge-gray">{ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}</span>
                    {tx.tableNo && <span className="badge badge-gray">Meja {tx.tableNo}</span>}
                    <strong className="mono">{rupiah(tx.total)}</strong>
                  </div>
                </button>
              ))}
            </div>

            <div className="receivable-detail">
              {selected && (
                <>
                  <div className="receivable-detail-head">
                    <div>
                      <div className="card-title mono">{selected.orderNo}</div>
                      <div className="page-sub">
                        {formatDateTime(selected.createdAt)} • {selected.cashier}
                      </div>
                    </div>
                    <span className="badge badge-amber">{RECEIVABLE_STATUS_LABEL.unpaid}</span>
                  </div>

                  <div className="receivable-tags">
                    <span className="badge badge-gray">{ORDER_TYPE_LABEL[selected.orderType ?? 'dine-in']}</span>
                    {selected.tableNo && <span className="badge badge-gray">Meja {selected.tableNo}</span>}
                    {selected.queueNo && <span className="badge badge-gray mono">Antrean {selected.queueNo}</span>}
                    {selected.customer && <span className="badge badge-gray">{selected.customer}</span>}
                  </div>

                  <ul className="receivable-items">
                    {selected.items.map((item, index) => (
                      <li key={`${item.key ?? item.productId}-${index}`}>
                        <span className="mono">{item.qty}×</span>
                        <span>
                          {item.name}
                          {item.addOns?.length ? <em> ({item.addOns.join(', ')})</em> : null}
                        </span>
                        <span className="mono">{rupiah(item.price * item.qty)}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="receivable-totals">
                    <div>
                      <span>Subtotal</span>
                      <strong>{rupiah(selected.subtotal)}</strong>
                    </div>
                    {selected.discount > 0 && (
                      <div>
                        <span>Diskon</span>
                        <strong>-{rupiah(selected.discount)}</strong>
                      </div>
                    )}
                    {selected.tax > 0 && (
                      <div>
                        <span>Pajak</span>
                        <strong>{rupiah(selected.tax)}</strong>
                      </div>
                    )}
                    {(selected.tip ?? 0) > 0 && (
                      <div>
                        <span>Tip</span>
                        <strong>{rupiah(selected.tip ?? 0)}</strong>
                      </div>
                    )}
                    {(selected.shipping ?? 0) > 0 && (
                      <div>
                        <span>Ongkir</span>
                        <strong>{rupiah(selected.shipping ?? 0)}</strong>
                      </div>
                    )}
                    <div className="receivable-grand">
                      <span>Total piutang</span>
                      <strong>{rupiah(selected.total)}</strong>
                    </div>
                  </div>

                  <div className="receivable-wa">
                    <div className="receivable-wa-head">
                      <WhatsAppIcon size={18} />
                      <div>
                        <strong>Tagih via WhatsApp</strong>
                        <span>Kirim pengingat piutang ke nomor WhatsApp pelanggan.</span>
                      </div>
                    </div>
                    <div className="receivable-wa-row">
                      <label className="field">
                        <span>Nomor WhatsApp pelanggan</span>
                        <input
                          inputMode="tel"
                          value={waPhone}
                          onChange={(event) => {
                            setWaPhone(event.target.value);
                            setWaError('');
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
                      <button type="button" className="btn btn-wa" onClick={tagihViaWhatsApp}>
                        <WhatsAppIcon size={16} /> Tagih via WhatsApp
                      </button>
                    </div>
                    <div className="wa-template-preview">
                      {receivableWhatsAppMessage(selected, settings, waTemplate)}
                    </div>
                    {waError && (
                      <div className="alert alert-danger">
                        <Icon name="alert" size={16} /> {waError}
                      </div>
                    )}
                  </div>

                  <div className="receivable-pay">
                    <div className="receivable-pay-head">
                      <strong>Pilih metode pembayaran</strong>
                      <div className="seg">
                        <button
                          type="button"
                          className={method === 'cash' ? 'active' : ''}
                          onClick={() => {
                            setMethod('cash');
                            setError('');
                          }}
                        >
                          Tunai
                        </button>
                        <button
                          type="button"
                          className={method === 'qris' ? 'active' : ''}
                          onClick={() => {
                            setMethod('qris');
                            setError('');
                          }}
                        >
                          QRIS
                        </button>
                      </div>
                    </div>

                    {method === 'cash' ? (
                      <label className="field">
                        <span>Uang diterima</span>
                        <div className="cash-input compact">
                          <span className="cash-prefix">Rp</span>
                          <input
                            inputMode="numeric"
                            value={cash ? plainNumber(cashNum) : ''}
                            onChange={(event) => {
                              setCash(event.target.value.replace(/\D/g, '').slice(0, 9));
                              setError('');
                            }}
                            placeholder="0"
                          />
                        </div>
                        <span className="field-note">
                          {cashNum >= selected.total
                            ? `Kembalian ${rupiah(cashNum - selected.total)}`
                            : `Kurang ${rupiah(selected.total - cashNum)}`}
                        </span>
                      </label>
                    ) : qrisInfo && 'payload' in qrisInfo ? (
                      <div className="receivable-qris">
                        <QrImage value={qrisInfo.payload} size={168} />
                        <div>
                          <strong>QRIS {rupiah(selected.total)}</strong>
                          <span>Pindai QR, lalu tekan tombol di bawah setelah dana masuk.</span>
                        </div>
                      </div>
                    ) : (
                      <div className="alert alert-warn">
                        <Icon name="alert" size={16} />
                        <div>
                          <strong>QRIS belum siap</strong>
                          <p>{qrisInfo && 'error' in qrisInfo ? qrisInfo.error : 'Unggah QRIS di Pengaturan.'}</p>
                        </div>
                      </div>
                    )}

                    {error && (
                      <div className="alert alert-danger">
                        <Icon name="alert" size={16} /> {error}
                      </div>
                    )}

                    <button
                      className="btn btn-primary btn-block"
                      onClick={settle}
                      disabled={method === 'qris' && (!qrisInfo || 'error' in qrisInfo)}
                    >
                      <Icon name="check" size={16} /> Tandai Lunas {rupiah(selected.total)}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div className="card-title">Riwayat Pelunasan</div>
          <div className="page-sub">Piutang yang sudah dibayar</div>
        </div>
        <div className="card-body">
          {history.length === 0 ? (
            <div className="empty small">Belum ada pelunasan piutang.</div>
          ) : (
            <div className="receipt-history">
              {history.map((tx) => (
                <div key={tx.id} className="receipt-history-row">
                  <span className="mono">{tx.orderNo}</span>
                  <span className="badge badge-green">{RECEIVABLE_STATUS_LABEL.paid}</span>
                  <span className="badge badge-blue">{paymentLabel(tx.method)}</span>
                  <span className="muted">
                    {settledReceivableAt(tx)
                      ? formatDateTime(settledReceivableAt(tx) as string)
                      : `${Math.round((now - new Date(tx.createdAt).getTime()) / 60000)} menit lalu`}
                  </span>
                  <strong className="mono">{rupiah(tx.total)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
