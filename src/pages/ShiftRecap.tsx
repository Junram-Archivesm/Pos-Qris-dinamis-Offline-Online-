import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useNow } from '../lib/storage';
import { rupiah } from '../lib/format';
import { Icon } from '../components/Icons';
import {
  clockOf,
  dateOf,
  durationOf,
  ensureActiveShift,
  summarizeShift,
  useShiftState,
} from '../lib/shift';

export function ShiftRecapPage({ onCloseShift }: { onCloseShift: () => void }) {
  const { transactions, financeEntries, settings } = useStore();
  const { active, history } = useShiftState();
  const now = useNow(1000);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    document.title = 'Rekap Shift • Kasir Pro Gen Z';
  }, []);

  // Pastikan shift aktif masih segar; bila belum ada atau sudah lewat, buat shift baru.
  // Halaman ini dan modal Tutup Kasir memakai sumber shift yang sama.
  useEffect(() => {
    ensureActiveShift(settings.cashier);
  }, [active, settings.cashier]);

  const summary = useMemo(
    () =>
      active
        ? summarizeShift(transactions, financeEntries, active.startedAt, now)
        : { transactions: 0, revenue: 0, cash: 0, qris: 0, transfer: 0, change: 0, profit: 0, expense: 0 },
    [active, transactions, financeEntries, now],
  );

  const methodTotal = summary.cash + summary.qris + summary.transfer || 1;
  const netProfit = summary.profit - summary.expense;
  const lastShift = history[0];
  const delta = lastShift ? summary.revenue - lastShift.revenue : null;

  async function copyRecap() {
    const lines = [
      `Rekap Shift • ${settings.name}`,
      `Kasir: ${active?.cashier || settings.cashier || 'Kasir'}`,
      active ? `Mulai: ${dateOf(active.startedAt)} ${clockOf(active.startedAt)}` : '',
      `Transaksi: ${summary.transactions}`,
      `Omzet: ${rupiah(summary.revenue)}`,
      `Tunai: ${rupiah(summary.cash)} • QRIS: ${rupiah(summary.qris)} • Transfer: ${rupiah(summary.transfer)}`,
      `Kembalian: ${rupiah(summary.change)}`,
      `Laba kotor: ${rupiah(summary.profit)} • Pengeluaran: ${rupiah(summary.expense)} • Laba bersih: ${rupiah(netProfit)}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied('Rekap disalin ke clipboard.');
    } catch {
      setCopied('Browser menolak akses clipboard. Salin manual dari layar ini.');
    }
    window.setTimeout(() => setCopied(''), 2500);
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Shift Aktif</div>
            <div className="page-sub">
              {active
                ? `Mulai ${dateOf(active.startedAt)} pukul ${clockOf(active.startedAt)} • ${durationOf(active.startedAt, now)} berjalan`
                : 'Belum ada shift aktif'}
            </div>
          </div>
          <div className="head-actions">
            <button className="btn btn-sm btn-ghost" type="button" onClick={() => void copyRecap()}>
              <Icon name="copy" size={15} /> Salin rekap
            </button>
            <button className="btn btn-sm btn-primary" type="button" onClick={onCloseShift}>
              <Icon name="receipt" size={15} /> Tutup Kasir
            </button>
          </div>
        </div>
        <div className="card-body">
          {copied && (
            <div className="alert alert-success">
              <Icon name="check" size={16} /> {copied}
            </div>
          )}
          <div className="shift-grid">
            <div className="shift-card">
              <span>Omzet shift</span>
              <strong>{rupiah(summary.revenue)}</strong>
              <small>{summary.transactions} transaksi</small>
            </div>
            <div className="shift-card">
              <span>Laba kotor shift</span>
              <strong className={summary.profit < 0 ? 'text-amber' : 'text-green'}>{rupiah(summary.profit)}</strong>
              <small>Setelah harga modal</small>
            </div>
            <div className="shift-card">
              <span>Laba bersih shift</span>
              <strong className={netProfit < 0 ? 'text-amber' : 'text-green'}>{rupiah(netProfit)}</strong>
              <small>Pengeluaran {rupiah(summary.expense)}</small>
            </div>
            <div className="shift-card">
              <span>Kasir</span>
              <strong>{active?.cashier || settings.cashier || 'Kasir'}</strong>
              <small>{active ? `Sejak ${clockOf(active.startedAt)} WIB` : 'Shift belum dimulai'}</small>
            </div>
          </div>

          <div className="shift-split">
            <div className="split-bar">
              <div className="split-qris" style={{ width: `${(summary.qris / methodTotal) * 100}%` }} />
              <div className="split-transfer" style={{ width: `${(summary.transfer / methodTotal) * 100}%` }} />
              <div className="split-cash" style={{ width: `${(summary.cash / methodTotal) * 100}%` }} />
            </div>
            <div className="legend">
              <div>
                <span className="dot blue" />
                <span>QRIS</span>
                <strong>{rupiah(summary.qris)}</strong>
              </div>
              <div>
                <span className="dot green" />
                <span>Tunai</span>
                <strong>{rupiah(summary.cash)}</strong>
              </div>
              <div>
                <span className="dot purple" />
                <span>Transfer</span>
                <strong>{rupiah(summary.transfer)}</strong>
              </div>
              <div>
                <span className="dot" />
                <span>Kembalian</span>
                <strong>{rupiah(summary.change)}</strong>
              </div>
            </div>
          </div>

          {delta !== null && (
            <div className="hint-box">
              Omzet shift ini {delta >= 0 ? 'lebih tinggi' : 'lebih rendah'} {rupiah(Math.abs(delta))} dari shift
              sebelumnya ({rupiah(lastShift.revenue)}).
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Riwayat Shift</div>
            <div className="page-sub">Rekap tersimpan setiap kali kasir ditutup</div>
          </div>
          <span className="live-pill">{history.length} shift</span>
        </div>
        <div className="card-body">
          {history.length === 0 ? (
            <div className="empty small">
              <div className="empty-icon">
                <Icon name="calendar" size={22} />
              </div>
              <strong>Belum ada riwayat shift</strong>
              <p>Tekan “Tutup Kasir”, balance uang tunai, lalu rekap shift tersimpan di sini.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Jam</th>
                    <th>Kasir</th>
                    <th>Trx</th>
                    <th>Omzet</th>
                    <th>Tunai</th>
                    <th>QRIS</th>
                    <th>Laba bersih</th>
                    <th>Uang dihitung</th>
                    <th>Selisih</th>
                    <th>Bukti laci</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((shift) => (
                    <tr key={shift.id}>
                      <td>{dateOf(shift.startedAt)}</td>
                      <td className="mono">
                        {clockOf(shift.startedAt)}–{clockOf(shift.endedAt)}
                      </td>
                      <td>{shift.cashier || 'Kasir'}</td>
                      <td className="mono">{shift.transactions}</td>
                      <td className="mono">{rupiah(shift.revenue)}</td>
                      <td className="mono">{rupiah(shift.cash)}</td>
                      <td className="mono">{rupiah(shift.qris)}</td>
                      <td className={`mono ${shift.profit - shift.expense < 0 ? 'text-amber' : 'text-green'}`}>
                        {rupiah(shift.profit - shift.expense)}
                      </td>
                      <td className="mono">{rupiah(shift.countedCash)}</td>
                      <td className={`mono ${shift.difference === 0 ? 'text-green' : 'text-amber'}`}>
                        {shift.difference === 0
                          ? 'Pas'
                          : `${shift.difference > 0 ? '+' : '−'}${rupiah(Math.abs(shift.difference))}`}
                      </td>
                      <td>
                        {shift.drawerPhoto ? (
                          <a href={shift.drawerPhoto} target="_blank" rel="noopener noreferrer" title="Lihat foto uang laci">
                            <img className="shift-proof-thumb" src={shift.drawerPhoto} alt={`Bukti laci ${shift.cashier}`} />
                          </a>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
