import { useEffect, useMemo, useState } from 'react';
import type { Transaction } from '../types';
import { transactionProfit, useStore } from '../state/store';
import { formatDateTime, formatPercent, relativeTime, rupiah, todayKey } from '../lib/format';
import { useNow, usePersisted } from '../lib/storage';
import { resolveExportAppearance } from '../lib/theme';
import { downloadTransactionsXlsx } from '../lib/dashboardExport';
import { Icon } from '../components/Icons';
import { ShareDialog } from '../components/ShareDialog';
import { shortGiveawayUrl } from '../lib/giveaway';
import { paymentBadge, paymentLabel } from '../lib/payment';
import type { FocusRequest } from '../lib/focusTarget';

const HOURS = Array.from({ length: 24 }, (_, index) => index);
const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const padHour = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** Muat bertahap: render 20 baris dulu, lalu tambah 20 setiap klik. */
const PAGE_SIZE = 20;

export function TransactionsPage({ focus }: { focus?: FocusRequest | null }) {
  const { transactions, settings } = useStore();
  const now = useNow(15000);
  const [exportTheme, setExportTheme] = usePersisted<boolean>('kasir.exportTheme.v1', false);
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState<'all' | 'cash' | 'qris' | 'transfer'>('all');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [hourFrom, setHourFrom] = useState('');
  const [hourTo, setHourTo] = useState('');
  const [detail, setDetail] = useState<Transaction | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Dibuka dari notifikasi: langsung tampilkan detail transaksi yang diklik.
  useEffect(() => {
    if (focus?.kind !== 'transaction') return;
    const tx = transactions.find((item) => item.id === focus.id);
    if (!tx) return;
    setShareOpen(false);
    setDetail(tx);
    // Hanya bereaksi saat tautan notifikasi baru masuk, bukan saat data toko berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  const years = useMemo(() => {
    const list = new Set<number>(transactions.map((tx) => new Date(tx.createdAt).getFullYear()));
    list.add(new Date().getFullYear());
    return [...list].sort((a, b) => b - a);
  }, [transactions]);

  const timeActive = Boolean(day || month || year || hourFrom);

  function resetTime() {
    setDay('');
    setMonth('');
    setYear('');
    setHourFrom('');
    setHourTo('');
  }

  function quickToday() {
    resetTime();
    setDay(todayKey());
  }

  function quickMonth() {
    resetTime();
    const current = new Date();
    setMonth(String(current.getMonth() + 1));
    setYear(String(current.getFullYear()));
  }

  function quickYear() {
    resetTime();
    setYear(String(new Date().getFullYear()));
  }

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const from = hourFrom === '' ? null : Number(hourFrom);
    const to = hourFrom === '' ? null : hourTo === '' ? Number(hourFrom) : Number(hourTo);
    return transactions.filter((tx) => {
      const matchTerm =
        !term ||
        tx.orderNo.toLowerCase().includes(term) ||
        tx.customer.toLowerCase().includes(term) ||
        tx.items.some((item) => item.name.toLowerCase().includes(term));
      const matchMethod = method === 'all' || tx.method === method;
      const created = new Date(tx.createdAt);
      const matchDay = !day || todayKey(tx.createdAt) === day;
      const matchMonth = !month || created.getMonth() + 1 === Number(month);
      const matchYear = !year || created.getFullYear() === Number(year);
      let matchHour = true;
      if (from !== null && to !== null) {
        const hour = created.getHours();
        matchHour = from <= to ? hour >= from && hour <= to : hour >= from || hour <= to;
      }
      return matchTerm && matchMethod && matchDay && matchMonth && matchYear && matchHour;
    });
  }, [transactions, query, method, day, month, year, hourFrom, hourTo]);

  // Setiap perubahan pencarian/filter mulai lagi dari 20 baris pertama.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, method, day, month, year, hourFrom, hourTo]);

  const visible = filtered.slice(0, visibleCount);
  const hasMore = visible.length < filtered.length;

  const totalShown = filtered.reduce((sum, tx) => sum + tx.total, 0);
  const profitShown = filtered.reduce((sum, tx) => sum + transactionProfit(tx), 0);

  const periodLabel = (() => {
    if (day) return `Tanggal ${day}`;
    if (month) return `${MONTHS[Number(month) - 1]}${year ? ` ${year}` : ''}`;
    if (year) return `Tahun ${year}`;
    if (hourFrom) {
      const to = hourTo === '' ? Number(hourFrom) : Number(hourTo);
      return `Jam ${padHour(Number(hourFrom))}–${padHour(to)}`;
    }
    return 'Semua transaksi';
  })();

  function exportSpreadsheet() {
    downloadTransactionsXlsx({
      store: {
        name: settings.name,
        tagline: settings.tagline,
        address: settings.address,
        accent: settings.accentColor,
      },
      periodLabel: `${periodLabel} • ${method === 'all' ? 'semua metode' : paymentLabel(method)}`,
      generatedAt: formatDateTime(new Date().toISOString()),
      transactions: filtered,
      // Warna aksen & latar dari Pengaturan → Tampilan & Warna (opsional).
      appearance: resolveExportAppearance(settings, exportTheme),
    });
  }

  return (
    <div className="page-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Riwayat Transaksi</div>
            <div className="page-sub">
              {filtered.length} transaksi • total {rupiah(totalShown)} • laba kotor{' '}
              <span className={profitShown < 0 ? 'text-amber' : 'text-green'}>{rupiah(profitShown)}</span>
            </div>
          </div>
          <div className="head-actions">
            <span className="live-pill">
              <span className="live-dot" /> Realtime
            </span>
            <div className="search compact">
              <Icon name="search" size={15} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari no. pesanan / produk…"
                aria-label="Cari transaksi"
              />
            </div>
            <select value={method} onChange={(event) => setMethod(event.target.value as typeof method)} className="select-sm">
              <option value="all">Semua metode</option>
              <option value="cash">Tunai</option>
              <option value="qris">QRIS</option>
              <option value="transfer">Transfer</option>
            </select>
            <button
              type="button"
              role="switch"
              aria-checked={exportTheme}
              className={`chip ${exportTheme ? 'active' : ''}`}
              onClick={() => setExportTheme(!exportTheme)}
              title="Pakai warna aksen & latar dari Pengaturan → Tampilan & Warna pada spreadsheet"
            >
              Tema Tampilan &amp; Warna
            </button>
            <button className="btn btn-ghost btn-sm motion-action motion-export" onClick={exportSpreadsheet} disabled={!filtered.length}>
              <Icon name="download" size={15} /> Ekspor Spreadsheet
            </button>
          </div>
        </div>

        <div className="filter-bar">
          <span className="filter-title">
            <Icon name="clock" size={14} /> Filter waktu
          </span>
          <div className="chips filter-chips">
            <button type="button" className={`chip ${!timeActive ? 'active' : ''}`} onClick={resetTime}>
              Semua
            </button>
            <button type="button" className="chip" onClick={quickToday}>
              Hari ini
            </button>
            <button type="button" className="chip" onClick={quickMonth}>
              Bulan ini
            </button>
            <button type="button" className="chip" onClick={quickYear}>
              Tahun ini
            </button>
          </div>
          <label className="filter-field">
            <span>Tanggal</span>
            <input type="date" value={day} onChange={(event) => setDay(event.target.value)} aria-label="Filter tanggal" />
          </label>
          <label className="filter-field">
            <span>Jam</span>
            <div className="hour-range">
              <select
                value={hourFrom}
                onChange={(event) => {
                  setHourFrom(event.target.value);
                  if (!event.target.value) setHourTo('');
                }}
                aria-label="Jam mulai"
              >
                <option value="">Semua</option>
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {padHour(hour)}
                  </option>
                ))}
              </select>
              <span>s/d</span>
              <select
                value={hourTo}
                onChange={(event) => setHourTo(event.target.value)}
                disabled={hourFrom === ''}
                aria-label="Jam selesai"
              >
                <option value="">Sama</option>
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {padHour(hour)}
                  </option>
                ))}
              </select>
            </div>
          </label>
          <label className="filter-field">
            <span>Bulan</span>
            <select value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Filter bulan">
              <option value="">Semua</option>
              {MONTHS.map((label, index) => (
                <option key={label} value={index + 1}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>Tahun</span>
            <select value={year} onChange={(event) => setYear(event.target.value)} aria-label="Filter tahun">
              <option value="">Semua</option>
              {years.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          {timeActive && (
            <button type="button" className="btn btn-sm btn-ghost filter-reset" onClick={resetTime}>
              <Icon name="refresh" size={13} /> Reset
            </button>
          )}
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>No. Pesanan</th>
                <th>Waktu</th>
                <th>Pelanggan</th>
                <th>Item</th>
                <th>Metode</th>
                <th className="num">Tip</th>
                <th className="num">Total</th>
                <th className="num">Laba</th>
                <th className="right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((tx) => {
                const profit = transactionProfit(tx);
                return (
                  <tr key={tx.id}>
                    <td className="mono">{tx.orderNo}</td>
                    <td>
                      <div>{formatDateTime(tx.createdAt)}</div>
                      <div className="time-ago">{relativeTime(tx.createdAt, now)}</div>
                    </td>
                    <td>{tx.customer || <span className="muted">Umum</span>}</td>
                    <td className="muted">{tx.items.reduce((sum, item) => sum + item.qty, 0)} item</td>
                    <td>
                      <span className={`badge ${paymentBadge(tx.method)}`}>{paymentLabel(tx.method)}</span>
                    </td>
                    <td className="num mono">{tx.tip ? rupiah(tx.tip) : '-'}</td>
                    <td className="num mono">{rupiah(tx.total)}</td>
                    <td className={`num mono ${profit < 0 ? 'text-amber' : 'text-green'}`}>{rupiah(profit)}</td>
                    <td className="right">
                      <button className="btn btn-sm btn-ghost" onClick={() => setDetail(tx)}>
                        Detail
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9}>
                    <div className="empty">
                      <div className="empty-icon">
                        <Icon name="receipt" size={26} />
                      </div>
                      <strong>Belum ada transaksi</strong>
                      <p>Transaksi yang selesai akan muncul di sini secara langsung.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {hasMore && (
          <div className="load-more-row">
            <button
              type="button"
              className="btn btn-sm btn-soft"
              onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
            >
              Muat lebih banyak
            </button>
            <span className="load-more-note">
              Menampilkan {visible.length} dari {filtered.length} transaksi
            </span>
          </div>
        )}
      </section>

      {detail && (
        <div className="overlay" onClick={() => setDetail(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="modal-title">Detail {detail.orderNo}</div>
                <div className="modal-sub">{formatDateTime(detail.createdAt)}</div>
              </div>
              <button className="icon-btn" onClick={() => setDetail(null)} aria-label="Tutup">
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body">
              <div className="detail-grid">
                <div>
                  <span>Kasir</span>
                  <strong>{detail.cashier || '-'}</strong>
                </div>
                <div>
                  <span>Metode</span>
                  <strong>{paymentLabel(detail.method)}</strong>
                </div>
                <div>
                  <span>Pelanggan</span>
                  <strong>{detail.customer || 'Umum'}</strong>
                </div>
                <div>
                  <span>Jumlah item</span>
                  <strong>{detail.items.reduce((sum, item) => sum + item.qty, 0)} unit</strong>
                </div>
                {detail.note && (
                  <div>
                    <span>Catatan pelanggan</span>
                    <strong>{detail.note}</strong>
                  </div>
                )}
              </div>

              <div className="detail-items">
                {detail.items.map((item) => (
                  <div className="detail-item" key={item.productId}>
                    <span className="cell-emoji">{item.emoji}</span>
                    <div className="detail-item-name">
                      {item.name}
                      <small>
                        {item.qty} x {rupiah(item.price)}
                        {item.cost ? ` • modal ${rupiah(item.cost)}` : ''}
                      </small>
                    </div>
                    <strong>{rupiah(item.price * item.qty)}</strong>
                  </div>
                ))}
              </div>

              <div className="detail-totals">
                <div>
                  <span>Subtotal</span>
                  <strong>{rupiah(detail.subtotal)}</strong>
                </div>
                {detail.discount > 0 && (
                  <div>
                    <span>Diskon</span>
                    <strong className="text-green">-{rupiah(detail.discount)}</strong>
                  </div>
                )}
                {detail.tax > 0 && (
                  <div>
                    <span>Pajak</span>
                    <strong>{rupiah(detail.tax)}</strong>
                  </div>
                )}
                {(detail.tip ?? 0) > 0 && (
                  <div>
                    <span>Tip{detail.tipPercent ? ` (${formatPercent(detail.tipPercent)}%)` : ''}</span>
                    <strong>{rupiah(detail.tip ?? 0)}</strong>
                  </div>
                )}
                <div className="grand">
                  <span>Total</span>
                  <strong>{rupiah(detail.total)}</strong>
                </div>
                {detail.method === 'cash' && (
                  <>
                    <div>
                      <span>Dibayar</span>
                      <strong>{rupiah(detail.paid)}</strong>
                    </div>
                    <div>
                      <span>Kembalian</span>
                      <strong className="text-green">{rupiah(detail.change)}</strong>
                    </div>
                  </>
                )}
                {(detail.platformName || (detail.platformFee ?? 0) > 0) && (
                  <div>
                    <span>Marketplace</span>
                    <strong>{detail.platformName || '-'}</strong>
                  </div>
                )}
                {(detail.platformFee ?? 0) > 0 && (
                  <div>
                    <span>Biaya platform (pengurang laba)</span>
                    <strong className="text-amber">-{rupiah(detail.platformFee ?? 0)}</strong>
                  </div>
                )}
                <div className="profit-row">
                  <span>Laba kotor transaksi</span>
                  <strong className={transactionProfit(detail) < 0 ? 'text-amber' : 'text-green'}>
                    {rupiah(transactionProfit(detail))}
                  </strong>
                </div>
              </div>

              {detail.splitInvoices?.length ? (
                <div className="split-invoices">
                  <div className="split-invoices-head">
                    <div>
                      <strong>Invoice per bagian</strong>
                      <span>
                        {detail.splitInvoices.length} invoice dari tagihan {detail.orderNo}
                      </span>
                    </div>
                  </div>
                  {detail.splitInvoices.map((part) => (
                    <div className="split-invoice" key={part.orderNo}>
                      <div>
                        <strong className="mono">{part.orderNo}</strong>
                        <span>
                          {part.label} • {paymentLabel(part.method)}
                        </span>
                      </div>
                      <span className="mono">{rupiah(part.amount)}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {detail.giveawayUrl && (
                <div className="giveaway-card">
                  <div className="giveaway-card-title">🎊🎁 Giveaway pelanggan setia</div>
                  <p>{detail.giveawayMessage || 'Hadiah diklaim lewat tautan resmi berikut.'}</p>
                  <a
                    className="btn btn-soft btn-block btn-sm"
                    href={detail.giveawayUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Icon name="share" size={15} /> {shortGiveawayUrl(detail.giveawayUrl, 44)}
                  </a>
                </div>
              )}
            </div>
            <div className="modal-foot">
              <button className="btn btn-ghost" onClick={() => setDetail(null)}>
                Tutup
              </button>
              <button
                className="btn btn-primary motion-action motion-share"
                onClick={() => {
                  setShareOpen(true);
                }}
              >
                <Icon name="share" size={16} />{' '}
                {detail?.paymentStatus === 'unpaid' ? 'Bagikan Tagihan' : 'Bagikan Struk'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareDialog
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        tx={detail}
        unpaid={detail?.paymentStatus === 'unpaid'}
      />
    </div>
  );
}
