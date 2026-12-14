import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { summarizeFinance, transactionProfit } from '../lib/finance';
import { formatClock, isMedalRank, plainNumber, rankLabel, rupiah } from '../lib/format';
import { expiryLabel, expiryShortDate, expiryState, expiringProducts } from '../lib/expiry';
import { useNow } from '../lib/storage';
import { closeActiveShift, readActiveShift } from '../lib/shift';
import { recordActivity } from '../lib/activityLog';
import { speakNotification } from '../lib/voice';
import { Icon } from './Icons';
import { Mascot } from './Mascot';

const APPRECIATION = 'Selamat, kamu berhasil menyelesaikan tugasmu dengan sangat baik. Saya bangga sama kamu 🎊😊';

export function CloseShiftModal({
  open,
  onClose,
  onFinish,
}: {
  open: boolean;
  onClose: () => void;
  onFinish: () => void;
}) {
  const { transactions, products, financeEntries, settings } = useStore();
  const now = useNow(1000);
  const [stage, setStage] = useState<'summary' | 'done'>('summary');
  const [counted, setCounted] = useState('');
  const [dragY, setDragY] = useState(0);
  const dragStart = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setStage('summary');
    setCounted('');
    setDragY(0);
  }, [open]);

  useEffect(() => {
    if (!open || stage !== 'done') return;
    if (!settings.voiceEnabled) return;
    void speakNotification(APPRECIATION, settings.voiceEngine);
  }, [open, stage, settings.voiceEnabled, settings.voiceEngine]);

  // Ringkasan mengikuti shift aktif: transaksi setelah shift dimulai.
  const shiftStart = readActiveShift()?.startedAt ?? 0;
  const todayTx = useMemo(
    () => transactions.filter((tx) => new Date(tx.createdAt).getTime() >= shiftStart),
    [transactions, shiftStart],
  );
  const cashTx = todayTx.filter((tx) => tx.method === 'cash');
  const qrisTx = todayTx.filter((tx) => tx.method === 'qris');
  const transferTx = todayTx.filter((tx) => tx.method === 'transfer');
  const cashExpected = cashTx.reduce((sum, tx) => sum + tx.total, 0);
  const cashReceived = cashTx.reduce((sum, tx) => sum + tx.paid, 0);
  // Total uang kembalian yang sudah diberikan ke pelanggan hari ini.
  const cashChangeTotal = cashTx.reduce((sum, tx) => sum + (tx.change ?? 0), 0);
  const qrisTotal = qrisTx.reduce((sum, tx) => sum + tx.total, 0);
  const transferTotal = transferTx.reduce((sum, tx) => sum + tx.total, 0);
  const revenueToday = todayTx.reduce((sum, tx) => sum + tx.total, 0);
  const grossProfitToday = todayTx.reduce((sum, tx) => sum + transactionProfit(tx), 0);
  const methodTotal = cashExpected + qrisTotal + transferTotal || 1;

  const financeToday = useMemo(
    () => summarizeFinance(transactions, financeEntries, (iso) => new Date(iso).getTime() >= shiftStart),
    [transactions, financeEntries, shiftStart],
  );

  const periods = useMemo(() => {
    const sum = (days: number) => {
      const from = Date.now() - days * 24 * 60 * 60 * 1000;
      const list = transactions.filter((tx) => new Date(tx.createdAt).getTime() >= from);
      return {
        revenue: list.reduce((total, tx) => total + tx.total, 0),
        count: list.length,
        profit: list.reduce((total, tx) => total + transactionProfit(tx), 0),
      };
    };
    return { week: sum(7), month: sum(30) };
  }, [transactions]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>();
    todayTx.forEach((tx) =>
      tx.items.forEach((item) => {
        const current = map.get(item.productId) ?? { name: item.name, qty: 0, revenue: 0 };
        current.qty += item.qty;
        current.revenue += item.qty * item.price;
        map.set(item.productId, current);
      }),
    );
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 3);
  }, [todayTx]);

  const lowStock = useMemo(
    () => [...products].filter((product) => product.stock <= 10).sort((a, b) => a.stock - b.stock).slice(0, 4),
    [products],
  );

  const expiring = useMemo(() => expiringProducts(products), [products]);

  const countedValue = Number(counted || 0);
  const diff = countedValue - cashExpected;
  const balanced = cashExpected === 0 ? true : counted !== '' && diff === 0;

  if (!open) return null;

  function closeSheet() {
    if (dragY > 96) {
      setDragY(0);
      onClose();
      return;
    }
    setDragY(0);
    onClose();
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    dragStart.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (dragStart.current === null) return;
    const delta = event.clientY - dragStart.current;
    setDragY(Math.max(0, delta));
  }

  function handlePointerUp() {
    if (dragStart.current === null) return;
    dragStart.current = null;
    if (dragY > 96) {
      setDragY(0);
      onClose();
      return;
    }
    setDragY(0);
  }

  return (
    <div className="overlay sheet-overlay" onClick={closeSheet}>
      <div
        className="sheet"
        onClick={(event) => event.stopPropagation()}
        style={{ transform: dragY ? `translateY(${dragY}px)` : undefined }}
      >
        <div
          className="sheet-handle"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="button"
          tabIndex={-1}
          aria-label="Tarik ke bawah untuk menutup"
        >
          <span />
        </div>

        <div className="sheet-head">
          <div>
            <div className="modal-title">Tutup Kasir</div>
            <div className="modal-sub">
              Ringkasan shift • {settings.cashier || 'Kasir'} • {formatClock(new Date(now))} WIB
            </div>
          </div>
          <button className="icon-btn" onClick={closeSheet} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>

        <div className="sheet-body">
          {stage === 'summary' ? (
            <>
              <div className="shift-grid">
                <div className="shift-card">
                  <span>Omzet shift ini</span>
                  <strong>{rupiah(revenueToday)}</strong>
                  <small>{todayTx.length} transaksi</small>
                </div>
                <div className="shift-card">
                  <span>Laba kotor shift</span>
                  <strong className={grossProfitToday < 0 ? 'text-amber' : 'text-green'}>
                    {rupiah(grossProfitToday)}
                  </strong>
                  <small>Setelah harga modal</small>
                </div>
                <div className="shift-card">
                  <span>Laba bersih shift</span>
                  <strong className={financeToday.netProfit < 0 ? 'text-amber' : 'text-green'}>
                    {rupiah(financeToday.netProfit)}
                  </strong>
                  <small>Pengeluaran {rupiah(financeToday.expense)}</small>
                </div>
                <div className="shift-card">
                  <span>Total tunai tercatat</span>
                  <strong>{rupiah(cashExpected)}</strong>
                  <small>{cashTx.length} transaksi tunai</small>
                </div>
                <div className="shift-card span-2">
                  <span>Kembalian diberikan</span>
                  <strong className={cashChangeTotal > 0 ? 'text-amber' : undefined}>
                    {rupiah(cashChangeTotal)}
                  </strong>
                  <small>Uang kembali ke pelanggan sejak shift dimulai</small>
                </div>
              </div>

              <div className="shift-split">
                <div className="split-bar">
                  <div className="split-qris" style={{ width: `${(qrisTotal / methodTotal) * 100}%` }} />
                  <div className="split-transfer" style={{ width: `${(transferTotal / methodTotal) * 100}%` }} />
                  <div className="split-cash" style={{ width: `${(cashExpected / methodTotal) * 100}%` }} />
                </div>
                <div className="legend">
                  <div>
                    <span className="dot blue" />
                    <span>QRIS</span>
                    <strong>{rupiah(qrisTotal)}</strong>
                    <small>{qrisTx.length} trx</small>
                  </div>
                  <div>
                    <span className="dot green" />
                    <span>Tunai</span>
                    <strong>{rupiah(cashExpected)}</strong>
                    <small>{cashTx.length} trx</small>
                  </div>
                  {transferTx.length > 0 && (
                    <div>
                      <span className="dot purple" />
                      <span>Transfer</span>
                      <strong>{rupiah(transferTotal)}</strong>
                      <small>{transferTx.length} trx</small>
                    </div>
                  )}
                </div>
              </div>

              <div className="shift-cols">
                <div className="shift-block">
                  <div className="shift-block-title">Produk terlaris shift ini</div>
                  {topProducts.length === 0 ? (
                    <div className="empty small">Belum ada penjualan di shift ini.</div>
                  ) : (
                    topProducts.map((product, index) => (
                      <div className="shift-row" key={product.name}>
                        <span className={`rank-no${isMedalRank(index + 1) ? ' medal' : ''}`}>
                          {rankLabel(index + 1)}
                        </span>
                        <span className="shift-row-name">{product.name}</span>
                        <span className="muted">{product.qty} terjual</span>
                        <strong className="mono">{rupiah(product.revenue)}</strong>
                      </div>
                    ))
                  )}
                </div>

                <div className="shift-block">
                  <div className="shift-block-title">Produk mendekati kadaluarsa</div>
                  {expiring.length === 0 ? (
                    <div className="empty small">Tidak ada produk yang mendekati kadaluarsa.</div>
                  ) : (
                    expiring.slice(0, 4).map((product) => (
                      <div className="shift-row" key={product.id}>
                        <span className="cell-emoji">{product.emoji}</span>
                        <span className="shift-row-name">
                          {product.name}
                          <small className="shift-row-sub">{expiryShortDate(product.expiryDate ?? '')}</small>
                        </span>
                        <span
                          className={`badge ${
                            expiryState(product) === 'expired' ? 'badge-red' : 'badge-amber'
                          }`}
                        >
                          {expiryLabel(product)}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="shift-block">
                  <div className="shift-block-title">Stok hampir habis</div>
                  {lowStock.length === 0 ? (
                    <div className="empty small">Semua stok aman.</div>
                  ) : (
                    lowStock.map((product) => (
                      <div className="shift-row" key={product.id}>
                        <span className="cell-emoji">{product.emoji}</span>
                        <span className="shift-row-name">{product.name}</span>
                        <span className={`badge ${product.stock === 0 ? 'badge-red' : 'badge-amber'}`}>
                          {product.stock} unit
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="shift-block">
                <div className="shift-block-title">Perbandingan kinerja</div>
                <div className="shift-row">
                  <span className="shift-row-name">7 hari terakhir</span>
                  <span className="muted">{periods.week.count} trx</span>
                  <strong className="mono">{rupiah(periods.week.revenue)}</strong>
                </div>
                <div className="shift-row">
                  <span className="shift-row-name">30 hari terakhir</span>
                  <span className="muted">{periods.month.count} trx</span>
                  <strong className="mono">{rupiah(periods.month.revenue)}</strong>
                </div>
                <div className="shift-row">
                  <span className="shift-row-name">Pengeluaran shift ini</span>
                  <span className="muted">{financeToday.entryCount} catatan</span>
                  <strong className="mono text-amber">{rupiah(financeToday.expense)}</strong>
                </div>
              </div>

              <div className="cash-count">
                <div className="cash-count-head">
                  <div>
                    <strong>Hitung ulang uang tunai</strong>
                    <span>Masukkan jumlah uang tunai yang ada di laci kasir.</span>
                  </div>
                  <span className={`badge ${balanced ? 'badge-green' : 'badge-amber'}`}>
                    {cashExpected === 0 ? 'Tanpa transaksi tunai' : balanced ? 'Sesuai' : 'Belum sesuai'}
                  </span>
                </div>
                <div className="cash-count-row">
                  <label className="cash-input compact">
                    <span className="cash-prefix">Rp</span>
                    <input
                      inputMode="numeric"
                      value={counted ? plainNumber(countedValue) : ''}
                      onChange={(event) => setCounted(event.target.value.replace(/\D/g, '').slice(0, 12))}
                      placeholder="0"
                      aria-label="Uang tunai dihitung"
                    />
                  </label>
                  <div className={`change-box ${diff === 0 ? 'ok' : 'warn'}`}>
                    <div>
                      <span>{diff === 0 ? 'Selisih' : diff > 0 ? 'Uang lebih' : 'Uang kurang'}</span>
                      <strong>{rupiah(Math.abs(diff))}</strong>
                    </div>
                    <span className="change-note">
                      Tercatat {rupiah(cashExpected)} • diterima {rupiah(cashReceived)} • kembalian{' '}
                      {rupiah(cashChangeTotal)}
                    </span>
                  </div>
                </div>
                <button
                  className="btn btn-primary btn-block btn-lg"
                  disabled={!balanced}
                  onClick={() => {
                    // Simpan rekap shift ke riwayat, lalu mulai shift baru.
                    closeActiveShift({
                      transactions,
                      financeEntries,
                      countedCash: countedValue,
                      cashier: settings.cashier,
                    });
                    recordActivity({
                      action: 'Tutup shift',
                      detail: `Tunai tercatat ${rupiah(cashExpected)} • dihitung ${rupiah(countedValue)}`,
                      tone: 'success',
                      actor: settings.cashier,
                    });
                    setStage('done');
                  }}
                >
                  <Icon name="check" size={18} /> Balance Tunai
                </button>
              </div>
            </>
          ) : (
            <div className="shift-done">
              <Mascot mood="happy" size={200} animated={settings.animationsEnabled} />
              <h3>Shift selesai dengan rapi!</h3>
              <p>{APPRECIATION}</p>
              <div className="shift-done-stats">
                <div>
                  <span>Tunai dihitung</span>
                  <strong>{rupiah(countedValue)}</strong>
                </div>
                <div>
                  <span>Tercatat</span>
                  <strong>{rupiah(cashExpected)}</strong>
                </div>
                <div>
                  <span>Kembalian</span>
                  <strong>{rupiah(cashChangeTotal)}</strong>
                </div>
                <div>
                  <span>Selisih</span>
                  <strong className="text-green">{rupiah(0)}</strong>
                </div>
              </div>
              <div className="shift-done-actions">
                <button className="btn btn-ghost btn-block" onClick={() => setStage('summary')}>
                  Lihat ringkasan
                </button>
                <button className="btn btn-primary btn-block" onClick={onFinish}>
                  Selesai &amp; Keluar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
