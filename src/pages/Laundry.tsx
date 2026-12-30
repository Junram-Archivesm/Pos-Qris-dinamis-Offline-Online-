import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import type { LaundryStatus, Transaction } from '../types';
import {
  LAUNDRY_STATUS_HINT,
  LAUNDRY_STATUS_LABEL,
  LAUNDRY_STATUS_ORDER,
  isLaundryOrder,
  laundryStatusOf,
  laundryWhatsAppMessage,
  nextLaundryStatus,
  prevLaundryStatus,
} from '../lib/laundry';
import { formatTime, relativeTime, rupiah, todayKey } from '../lib/format';
import { useNow } from '../lib/storage';
import { announce } from '../lib/voice';
import { notifyEvent } from '../lib/notify';
import { copyText } from '../lib/download';
import { isValidPhone, normalizePhone, waLink } from '../lib/whatsapp';
import { Icon } from '../components/Icons';

const TONE: Record<LaundryStatus, string> = {
  received: 'queued',
  washing: 'working',
  drying: 'working',
  ironing: 'working',
  ready: 'ready',
  done: 'done',
};

export function LaundryPage() {
  const { transactions, settings, setLaundryStatus, setReceivablePhone } = useStore();
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [copiedId, setCopiedId] = useState('');
  const [phoneDraft, setPhoneDraft] = useState<Record<string, string>>({});
  const [waHint, setWaHint] = useState<{ id: string; text: string; error?: boolean } | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const now = useNow(5000);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const orders = useMemo(() => {
    const key = todayKey();
    const list = transactions.filter(isLaundryOrder);
    const scoped = scope === 'today' ? list.filter((tx) => todayKey(tx.createdAt) === key) : list;
    return [...scoped].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [transactions, scope]);

  const grouped = useMemo(() => {
    const map: Record<LaundryStatus, Transaction[]> = {
      received: [],
      washing: [],
      drying: [],
      ironing: [],
      ready: [],
      done: [],
    };
    orders.forEach((tx) => {
      const status = laundryStatusOf(tx);
      if (status) map[status].push(tx);
    });
    return map;
  }, [orders]);

  function move(tx: Transaction, status: LaundryStatus) {
    setLaundryStatus(tx.id, status);
    const label = tx.queueNo || tx.orderNo;
    announce(`Cucian ${label}: ${LAUNDRY_STATUS_LABEL[status]}.`, { force: true });
    if (status === 'ready') {
      notifyEvent({
        title: 'Cucian siap diambil',
        message: `${tx.customer || 'Pelanggan'} • ${label} — template pesan WhatsApp siap dikirim.`,
        tone: 'success',
        motion: 'happy',
        push: true,
        tag: `laundry-ready-${tx.id}`,
      });
    }
  }

  async function copyMessage(tx: Transaction) {
    const ok = await copyText(laundryWhatsAppMessage(tx, settings));
    setCopiedId(ok ? tx.id : '');
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedId(''), 2500);
    setWaHint(
      ok
        ? { id: tx.id, text: 'Template pesan disalin. Tempel di chat WhatsApp pelanggan.' }
        : { id: tx.id, text: 'Gagal menyalin pesan. Salin manual dari kotak pesan.', error: true },
    );
  }

  function sendWhatsApp(tx: Transaction) {
    const raw = (phoneDraft[tx.id] ?? tx.customerPhone ?? '').trim();
    const valid = isValidPhone(raw);
    const phone = valid ? normalizePhone(raw) : '';
    if (valid && phone !== (tx.customerPhone ?? '')) setReceivablePhone(tx.id, phone);
    const message = laundryWhatsAppMessage(tx, settings);
    // Nomor kosong/tidak valid tetap membuka wa.me tanpa nomor supaya
    // pelanggan bisa dipilih di WhatsApp dengan template yang sudah terisi.
    const tab = window.open(waLink(phone, message), '_blank');
    if (tab) {
      try {
        tab.opener = null;
      } catch {
        /* abaikan bila peramban tidak mengizinkan */
      }
    }
    if (!tab) {
      setWaHint({
        id: tx.id,
        text: 'Tab WhatsApp diblokir browser. Izinkan pop-up untuk situs ini, lalu coba lagi.',
        error: true,
      });
      return;
    }
    setWaHint({
      id: tx.id,
      text: valid
        ? 'Chat WhatsApp dibuka dengan template pesan siap diambil.'
        : raw
          ? 'Nomor pelanggan tidak valid, jadi chat WhatsApp dibuka tanpa nomor. Pilih kontak pelanggan; template pesan sudah terisi.'
          : 'Nomor pelanggan kosong, jadi chat WhatsApp dibuka tanpa nomor. Pilih kontak pelanggan; template pesan sudah terisi.',
    });
  }

  function savePhone(tx: Transaction) {
    const raw = phoneDraft[tx.id] ?? tx.customerPhone ?? '';
    if (!isValidPhone(raw)) {
      setWaHint({
        id: tx.id,
        text: 'Nomor WhatsApp belum valid. Contoh: 0812-3456-7890.',
        error: true,
      });
      return;
    }
    const phone = normalizePhone(raw);
    setReceivablePhone(tx.id, phone);
    setPhoneDraft((prev) => ({ ...prev, [tx.id]: phone }));
    setWaHint({ id: tx.id, text: 'Nomor WhatsApp pelanggan tersimpan.' });
  }

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Cucian {scope === 'today' ? 'hari ini' : 'semua'}</div>
            <div className="stat-value">{orders.length}</div>
            <div className="stat-foot">
              {orders.reduce((sum, tx) => sum + tx.total, 0) === 0
                ? 'Belum ada omzet'
                : rupiah(orders.reduce((sum, tx) => sum + tx.total, 0))}
            </div>
          </div>
        </div>
        {(['received', 'washing', 'drying', 'ironing'] as LaundryStatus[]).map((status) => (
          <div className="stat-card" key={status}>
            <div>
              <div className="stat-label">{LAUNDRY_STATUS_LABEL[status]}</div>
              <div className="stat-value">{grouped[status].length}</div>
              <div className="stat-foot">{LAUNDRY_STATUS_HINT[status]}</div>
            </div>
          </div>
        ))}
        <div className="stat-card">
          <div>
            <div className="stat-label">Siap diambil</div>
            <div className="stat-value">{grouped.ready.length}</div>
            <div className="stat-foot">Kirim template WhatsApp ke pelanggan</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Sudah diambil</div>
            <div className="stat-value">{grouped.done.length}</div>
            <div className="stat-foot">Cucian selesai</div>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Alur Cucian Laundry</div>
            <div className="page-sub">
              Diterima → Dicuci → Dikeringkan → Disetrika → Siap diambil → Sudah diambil. Alur ini berjalan
              terpisah dari antrean penyiapan biasa; pesanan baru saat Mode Laundry aktif masuk ke sini.
            </div>
          </div>
          <div className="head-actions">
            <span className="badge badge-blue">{grouped.ready.length} siap diambil</span>
            <div className="seg">
              <button className={scope === 'today' ? 'active' : ''} onClick={() => setScope('today')}>
                Hari ini
              </button>
              <button className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}>
                Semua
              </button>
            </div>
          </div>
        </div>

        <div className="order-board order-board-laundry">
          {LAUNDRY_STATUS_ORDER.map((status) => (
            <div className={`order-column order-column-${TONE[status]}`} key={status}>
              <div className="order-column-head">
                <span>{LAUNDRY_STATUS_LABEL[status]}</span>
                <strong>{grouped[status].length}</strong>
              </div>

              {grouped[status].length === 0 ? (
                <div className="order-empty">Belum ada cucian</div>
              ) : (
                grouped[status].map((tx) => {
                  const prev = prevLaundryStatus(status);
                  const next = nextLaundryStatus(status);
                  const label = tx.queueNo || tx.orderNo;
                  const message = laundryWhatsAppMessage(tx, settings);
                  return (
                    <article className="order-card" key={`${tx.id}-${status}`}>
                      <header className="order-card-head">
                        <div>
                          <div className="order-no mono">{label}</div>
                          <div className="order-time">
                            {formatTime(tx.createdAt)} • {relativeTime(tx.createdAt, now)}
                          </div>
                        </div>
                        <span className={`badge order-badge-${TONE[status]}`}>
                          {LAUNDRY_STATUS_LABEL[status]}
                        </span>
                      </header>

                      <div className="order-tags">
                        {tx.customer && <span className="badge badge-gray">{tx.customer}</span>}
                        {tx.customerPhone && (
                          <span className="badge badge-gray mono">{tx.customerPhone}</span>
                        )}
                        {tx.paymentStatus === 'unpaid' && (
                          <span className="badge badge-amber">Belum dibayar</span>
                        )}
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
                            <span className="order-qty mono">
                              {item.qty}
                              {item.unit ? ` ${item.unit}` : '×'}
                            </span>
                            <span className="order-item-name">{item.name}</span>
                            <span className="order-item-price mono">
                              {rupiah(item.price * item.qty)}
                            </span>
                          </li>
                        ))}
                      </ul>

                      <footer className="order-card-foot">
                        <strong className="order-total mono">{rupiah(tx.total)}</strong>
                        <div className="order-actions">
                          {prev && status !== 'done' && (
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => move(tx, prev)}
                              title={`Kembalikan ke ${LAUNDRY_STATUS_LABEL[prev]}`}
                            >
                              <Icon name="refresh" size={13} /> {LAUNDRY_STATUS_LABEL[prev]}
                            </button>
                          )}
                          {next && (
                            <button
                              className="btn btn-sm btn-primary"
                              onClick={() => move(tx, next)}
                              title={`Pindah ke ${LAUNDRY_STATUS_LABEL[next]}`}
                            >
                              <Icon name="arrowRight" size={13} />
                              {next === 'done'
                                ? 'Sudah diambil'
                                : `Lanjut: ${LAUNDRY_STATUS_LABEL[next]}`}
                            </button>
                          )}
                          {status === 'done' && (
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => move(tx, 'ready')}
                            >
                              <Icon name="refresh" size={13} /> Kembalikan
                            </button>
                          )}
                        </div>
                      </footer>

                      {status === 'ready' && (
                        <div className="laundry-wa">
                          <div className="laundry-wa-head">
                            <span>
                              <Icon name="megaphone" size={13} /> Template pesan WhatsApp
                            </span>
                            <span className="badge badge-green">Siap diambil</span>
                          </div>
                          <pre className="laundry-wa-text">{message}</pre>
                          <label className="laundry-wa-phone">
                            <span>Nomor WhatsApp pelanggan</span>
                            <div className="laundry-wa-phone-row">
                              <input
                                value={phoneDraft[tx.id] ?? tx.customerPhone ?? ''}
                                onChange={(event) =>
                                  setPhoneDraft((prev) => ({ ...prev, [tx.id]: event.target.value }))
                                }
                                placeholder="0812-3456-7890"
                                inputMode="tel"
                                aria-label={`Nomor WhatsApp ${label}`}
                              />
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                onClick={() => savePhone(tx)}
                              >
                                Simpan
                              </button>
                            </div>
                          </label>
                          <div className="laundry-wa-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-soft"
                              onClick={() => void copyMessage(tx)}
                            >
                              <Icon name={copiedId === tx.id ? 'check' : 'copy'} size={13} />
                              {copiedId === tx.id ? 'Tersalin' : 'Salin pesan'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary motion-action motion-share"
                              onClick={() => sendWhatsApp(tx)}
                            >
                              <Icon name="share" size={13} /> Kirim via WhatsApp
                            </button>
                          </div>
                          {waHint?.id === tx.id && (
                            <div className={`laundry-wa-hint ${waHint.error ? 'error' : ''}`}>
                              {waHint.text}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
