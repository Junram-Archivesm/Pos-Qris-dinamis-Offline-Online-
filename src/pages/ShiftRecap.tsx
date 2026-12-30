import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useNow } from '../lib/storage';
import { rupiah } from '../lib/format';
import { Icon } from '../components/Icons';
import { notifyEvent } from '../lib/notify';
import { clockOf, dateOf, durationOf, summarizeShift, useShiftState, type ShiftRecord } from '../lib/shift';
import { downloadShiftRecapPdf, type ShiftRecapPdfData } from '../lib/shiftPdf';

export function ShiftRecapPage({ onCloseShift }: { onCloseShift: () => void }) {
  const { transactions, financeEntries, settings } = useStore();
  const { active, history } = useShiftState();
  const now = useNow(1000);
  const [copied, setCopied] = useState('');
  const [pdfBusy, setPdfBusy] = useState('');
  const [pdfNote, setPdfNote] = useState('');

  useEffect(() => {
    document.title = 'Rekap Shift • Kasir Pro Gen Z';
  }, []);

  const openingCash = active?.openingCash ?? 0;
  const expectedCash = openingCash + (active ? summarizeShift(transactions, financeEntries, active.startedAt, now).cash : 0);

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

  async function saveShiftPdf(key: string, data: ShiftRecapPdfData, successTitle: string) {
    if (pdfBusy) return;
    setPdfBusy(key);
    setPdfNote('');
    try {
      const file = await downloadShiftRecapPdf(settings, data);
      setPdfNote(`PDF ${file} diunduh — siap dicetak dan diarsipkan.`);
      notifyEvent({
        title: successTitle,
        message: `${file} • modal awal ${rupiah(data.openingCash)} • selisih ${
          data.status === 'closed' ? (data.difference === 0 ? 'Pas' : rupiah(data.difference ?? 0)) : 'belum dihitung'
        }.`,
        tone: 'success',
        motion: 'happy',
        tag: 'kasir-shift-pdf',
      });
    } catch (error) {
      setPdfNote((error as Error).message || 'PDF rekap shift gagal dibuat.');
    } finally {
      setPdfBusy('');
    }
  }

  function downloadActivePdf() {
    if (!active) return;
    void saveShiftPdf(
      'active',
      {
        status: 'active',
        cashier: active.cashier || settings.cashier || 'Kasir',
        startedAt: active.startedAt,
        generatedAt: new Date().toISOString(),
        transactions: summary.transactions,
        revenue: summary.revenue,
        cash: summary.cash,
        qris: summary.qris,
        transfer: summary.transfer,
        change: summary.change,
        profit: summary.profit,
        expense: summary.expense,
        openingCash,
        expectedCash,
      },
      'PDF rekap shift siap',
    );
  }

  function downloadHistoryPdf(shift: ShiftRecord) {
    const opening = shift.openingCash ?? 0;
    void saveShiftPdf(
      shift.id,
      {
        status: 'closed',
        cashier: shift.cashier || settings.cashier || 'Kasir',
        startedAt: shift.startedAt,
        endedAt: shift.endedAt,
        generatedAt: new Date().toISOString(),
        transactions: shift.transactions,
        revenue: shift.revenue,
        cash: shift.cash,
        qris: shift.qris,
        transfer: shift.transfer,
        change: shift.change,
        profit: shift.profit,
        expense: shift.expense,
        openingCash: opening,
        expectedCash: shift.expectedCash ?? opening + shift.cash,
        countedCash: shift.countedCash,
        difference: shift.difference,
      },
      'PDF rekap shift diarsipkan',
    );
  }

  async function copyRecap() {
    const lines = [
      `Rekap Shift • ${settings.name}`,
      `Kasir: ${active?.cashier || settings.cashier || 'Kasir'}`,
      active ? `Mulai: ${dateOf(active.startedAt)} ${clockOf(active.startedAt)}` : '',
      `Transaksi: ${summary.transactions}`,
      `Modal awal laci: ${rupiah(openingCash)}`,
      `Omzet: ${rupiah(summary.revenue)}`,
      `Tunai: ${rupiah(summary.cash)} • QRIS: ${rupiah(summary.qris)} • Transfer: ${rupiah(summary.transfer)}`,
      `Acuan tunai laci: ${rupiah(expectedCash)}`,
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
            <button
              className="btn btn-sm btn-ghost motion-action motion-download"
              type="button"
              onClick={downloadActivePdf}
              disabled={!active || pdfBusy === 'active'}
              title={active ? 'Unduh PDF rekap shift aktif' : 'Belum ada shift aktif'}
            >
              <Icon name="download" size={15} /> {pdfBusy === 'active' ? 'Menyiapkan…' : 'Unduh PDF'}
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
          {pdfNote && (
            <div className={`alert ${pdfNote.includes('diunduh') ? 'alert-success' : 'alert-danger'}`}>
              <Icon name={pdfNote.includes('diunduh') ? 'check' : 'alert'} size={16} /> {pdfNote}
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
            <div className="shift-card span-2">
              <span>Modal kembalian di laci (Buka Kasir)</span>
              <strong>{rupiah(openingCash)}</strong>
              <small>
                Acuan tunai laci saat tutup: modal {rupiah(openingCash)} + tunai {rupiah(summary.cash)} ={' '}
                {rupiah(expectedCash)}
              </small>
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
                    <th>Modal</th>
                    <th>Trx</th>
                    <th>Omzet</th>
                    <th>Tunai</th>
                    <th>QRIS</th>
                    <th>Laba bersih</th>
                    <th>Uang dihitung</th>
                    <th>Selisih</th>
                    <th>Bukti laci</th>
                    <th>PDF</th>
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
                      <td className="mono">{rupiah(shift.openingCash ?? 0)}</td>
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
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost motion-action motion-download"
                          disabled={pdfBusy === shift.id}
                          onClick={() => downloadHistoryPdf(shift)}
                          aria-label={`Unduh PDF rekap shift ${dateOf(shift.startedAt)} ${clockOf(shift.startedAt)}`}
                          title="Unduh PDF rekap shift untuk dicetak atau diarsipkan"
                        >
                          <Icon name="download" size={13} /> {pdfBusy === shift.id ? '…' : 'PDF'}
                        </button>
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
