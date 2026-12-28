import { useEffect, useMemo, useRef, useState } from 'react';
import type { Transaction } from '../types';
import { useStore } from '../state/store';
import { transactionProfit } from '../lib/finance';
import { formatClock, isMedalRank, plainNumber, rankLabel, rupiah, todayKey } from '../lib/format';
import { expiryLabel, expiryShortDate, expiryState, expiringProducts } from '../lib/expiry';
import { availableStock, isUnlimitedStock } from '../lib/catalog';
import { useNow } from '../lib/storage';
import { closeActiveShift, summarizeShift, useShiftState, type ShiftRecord } from '../lib/shift';
import { recordActivity } from '../lib/activityLog';
import { speakNotification } from '../lib/voice';
import { Icon } from './Icons';
import { Mascot } from './Mascot';
import { BarChart } from './AnalyticsCharts';
import { fileToDrawerPhoto } from '../lib/productImage';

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
  const [closed, setClosed] = useState<ShiftRecord | null>(null);
  const [dragY, setDragY] = useState(0);
  const [drawerPhoto, setDrawerPhoto] = useState('');
  const [photoError, setPhotoError] = useState('');
  const dragStart = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setStage('summary');
    setCounted('');
    setClosed(null);
    setDragY(0);
    setDrawerPhoto('');
    setPhotoError('');
  }, [open]);

  async function onDrawerPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoError('');
    try {
      setDrawerPhoto(await fileToDrawerPhoto(file));
    } catch (error) {
      setPhotoError((error as Error).message);
    }
  }

  useEffect(() => {
    if (!open || stage !== 'done') return;
    if (!settings.voiceEnabled) return;
    void speakNotification(APPRECIATION, settings.voiceEngine);
  }, [open, stage, settings.voiceEnabled, settings.voiceEngine]);

  // Rentang shift sama dengan halaman Rekap Shift: [mulai shift aktif, sekarang].
  const { active } = useShiftState();
  const shiftStart = active?.startedAt ?? closed?.startedAt ?? now;

  const summary = useMemo(
    () => summarizeShift(transactions, financeEntries, shiftStart, now),
    [transactions, financeEntries, shiftStart, now],
  );
  // Transaksi lunas dalam shift, dihitung dari waktu pembayaran (paidAt) agar
  // grafik & produk terlaris sama dengan omzet/laba pada rekap shift.
  const shiftTx = useMemo(
    () =>
      transactions.filter((tx) => {
        if (tx.paymentStatus === 'unpaid') return false;
        const at = new Date(tx.paidAt || tx.createdAt).getTime();
        return at >= shiftStart && at <= now;
      }),
    [transactions, shiftStart, now],
  );
  // Grafik omzet shift: per jam bila shift ≤ 24 jam, per hari bila lebih lama.
  const shiftChart = useMemo(() => {
    const hourMs = 3_600_000;
    const start = new Date(shiftStart);
    const end = new Date(now);
    const startHour = new Date(start.getFullYear(), start.getMonth(), start.getDate(), start.getHours());
    const endHour = new Date(end.getFullYear(), end.getMonth(), end.getDate(), end.getHours());
    const hours = Math.round((endHour.getTime() - startHour.getTime()) / hourMs) + 1;
    const totalBetween = (from: number, to: number) =>
      shiftTx
        .filter((tx) => {
          const at = new Date(tx.paidAt || tx.createdAt).getTime();
          return at >= from && at < to;
        })
        .reduce((sum, tx) => sum + tx.total, 0);
    if (hours <= 24) {
      const buckets: { label: string; value: number }[] = [];
      for (let index = 0; index < hours; index += 1) {
        const from = startHour.getTime() + index * hourMs;
        buckets.push({ label: String(new Date(from).getHours()).padStart(2, '0'), value: totalBetween(from, from + hourMs) });
      }
      return { unit: 'jam' as const, buckets };
    }
    const buckets: { label: string; value: number }[] = [];
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    while (day <= lastDay) {
      const from = day.getTime();
      buckets.push({
        label: day.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
        value: totalBetween(from, from + 86_400_000),
      });
      day.setDate(day.getDate() + 1);
    }
    return { unit: 'hari' as const, buckets };
  }, [shiftTx, shiftStart, now]);
  const shiftChartTotal = shiftChart.buckets.reduce((sum, item) => sum + item.value, 0);
  // Hitungan metode memakai transaksi lunas yang sama dengan shiftTx.
  const paidTx = shiftTx;
  const usesMethod = (tx: Transaction, method?: string) =>
    tx.payments?.length
      ? tx.payments.some((part) => part.method === method && part.amount > 0)
      : tx.method === method;
  const cashTx = paidTx.filter((tx) => usesMethod(tx, 'cash'));
  const qrisTx = paidTx.filter((tx) => usesMethod(tx, 'qris'));
  const transferTx = paidTx.filter((tx) => usesMethod(tx, 'transfer'));
  // Modal kembalian dari Buka Kasir menjadi acuan rekonsiliasi laci.
  const openingCash = active?.openingCash ?? closed?.openingCash ?? 0;
  const cashSales = summary.cash;
  const cashExpected = openingCash + cashSales;
  const cashReceived = cashTx.reduce((sum, tx) => {
    if (tx.payments?.length) {
      const cashPart = tx.payments
        .filter((part) => part.method === 'cash')
        .reduce((partSum, part) => partSum + part.amount, 0);
      return sum + cashPart + (tx.change ?? 0);
    }
    return sum + tx.paid;
  }, 0);
  // Total uang kembalian yang sudah diberikan ke pelanggan sejak shift dimulai.
  const cashChangeTotal = summary.change;
  const qrisTotal = summary.qris;
  const transferTotal = summary.transfer;
  const revenueToday = summary.revenue;
  const grossProfitToday = summary.profit;
  const netProfitToday = summary.profit - summary.expense;
  const methodTotal = cashExpected + qrisTotal + transferTotal || 1;

  // Pengeluaran manual masuk ke shift sesuai waktu catatannya (createdAt), sama
  // seperti summarizeShift; tanggal catatannya hanya dipakai bila createdAt kosong.
  const financeToday = useMemo(() => {
    const fromDay = todayKey(new Date(shiftStart).toISOString());
    const toDay = todayKey(new Date(now).toISOString());
    const entries = financeEntries.filter((entry) => {
      if (entry.createdAt) {
        const at = new Date(entry.createdAt).getTime();
        return at >= shiftStart && at <= now;
      }
      const day = todayKey(entry.date);
      return day >= fromDay && day <= toDay;
    });
    return {
      entryCount: entries.length,
      expense: entries
        .filter((entry) => entry.type === 'expense')
        .reduce((sum, entry) => sum + entry.amount, 0),
    };
  }, [financeEntries, shiftStart, now]);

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
    shiftTx.forEach((tx) =>
      tx.items.forEach((item) => {
        const current = map.get(item.productId) ?? { name: item.name, qty: 0, revenue: 0 };
        current.qty += item.qty;
        current.revenue += item.qty * item.price;
        map.set(item.productId, current);
      }),
    );
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 3);
  }, [shiftTx]);

  // Produk digital tidak punya batas stok fisik, jadi tidak ikut "Stok hampir habis".
  const lowStock = useMemo(
    () =>
      [...products]
        .filter((product) => !isUnlimitedStock(product) && availableStock(product, products) <= 10)
        .sort((a, b) => availableStock(a, products) - availableStock(b, products))
        .slice(0, 4),
    [products],
  );

  const expiring = useMemo(() => expiringProducts(products), [products]);

  const countedValue = Number(counted || 0);
  const diff = countedValue - cashExpected;
  const balanced = cashExpected === 0 ? true : counted !== '' && diff === 0;

  if (!open) return null;

  function closeSheet() {
    // Setelah shift ditutup, menutup lembar berarti selesai & keluar ke layar PIN.
    if (stage === 'done') {
      onFinish();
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
      if (stage === 'done') onFinish();
      else onClose();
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
                  <small>{summary.transactions} transaksi</small>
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
                  <strong className={netProfitToday < 0 ? 'text-amber' : 'text-green'}>
                    {rupiah(netProfitToday)}
                  </strong>
                  <small>Pengeluaran {rupiah(summary.expense)}</small>
                </div>
                <div className="shift-card">
                  <span>Modal awal laci</span>
                  <strong>{rupiah(openingCash)}</strong>
                  <small>Modal kembalian saat Buka Kasir</small>
                </div>
                <div className="shift-card">
                  <span>Tunai tercatat (acuan laci)</span>
                  <strong>{rupiah(cashExpected)}</strong>
                  <small>
                    Modal {rupiah(openingCash)} + tunai {rupiah(cashSales)} • {cashTx.length} transaksi
                  </small>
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
                  <div>
                    <span className="dot purple" />
                    <span>Transfer</span>
                    <strong>{rupiah(transferTotal)}</strong>
                    <small>{transferTx.length} trx</small>
                  </div>
                </div>
              </div>

              <div className="shift-block shift-chart-block">
                <div className="shift-block-title">
                  Omzet per {shiftChart.unit} — shift ini
                </div>
                {shiftChartTotal === 0 ? (
                  <div className="empty small">Belum ada transaksi di shift ini.</div>
                ) : (
                  <BarChart
                    data={shiftChart.buckets.map((item) => ({
                      ...item,
                      value: Math.round(item.value),
                      muted: item.value === 0,
                    }))}
                    format={rupiah}
                    height={150}
                    animate={settings.animationsEnabled}
                    ariaLabel={`Grafik omzet shift ini per ${shiftChart.unit}`}
                  />
                )}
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
                      Acuan laci {rupiah(cashExpected)} (modal {rupiah(openingCash)} + tunai{' '}
                      {rupiah(cashSales)}) • diterima {rupiah(cashReceived)} • kembalian{' '}
                      {rupiah(cashChangeTotal)}
                    </span>
                  </div>
                </div>
                <div className="drawer-photo">
                  <div className="drawer-photo-head">
                    <div>
                      <strong>Foto uang laci (opsional)</strong>
                      <span>Bukti foto uang sebelum dihitung. Tersimpan bersama rekap shift.</span>
                    </div>
                    <label className="btn btn-sm btn-soft">
                      <Icon name="camera" size={15} /> {drawerPhoto ? 'Ganti Foto' : 'Ambil Foto Laci'}
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        hidden
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          void onDrawerPhoto(file);
                          event.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  {photoError && <div className="alert alert-danger">{photoError}</div>}
                  {drawerPhoto && (
                    <div className="drawer-photo-preview">
                      <img src={drawerPhoto} alt="Bukti uang di laci" />
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDrawerPhoto('')}>
                        <Icon name="trash" size={14} /> Hapus foto
                      </button>
                    </div>
                  )}
                </div>
                <button
                  className="btn btn-primary btn-block btn-lg"
                  disabled={!balanced}
                  onClick={() => {
                    // Simpan rekap shift ke riwayat; shift ditutup sampai Buka Kasir berikutnya.
                    const record = closeActiveShift({
                      transactions,
                      financeEntries,
                      countedCash: countedValue,
                      drawerPhoto,
                      cashier: settings.cashier,
                      at: now,
                    });
                    setClosed(record);
                    recordActivity({
                      action: 'Tutup shift',
                      detail: `Modal ${rupiah(openingCash)} + tunai ${rupiah(cashSales)} = ${rupiah(cashExpected)} • dihitung ${rupiah(countedValue)} • selisih ${rupiah(record?.difference ?? countedValue - cashExpected)}`,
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
                  <span>Modal awal</span>
                  <strong>{rupiah(closed?.openingCash ?? openingCash)}</strong>
                </div>
                <div>
                  <span>Tunai dihitung</span>
                  <strong>{rupiah(closed?.countedCash ?? countedValue)}</strong>
                </div>
                <div>
                  <span>Acuan laci</span>
                  <strong>
                    {rupiah(
                      closed?.expectedCash ?? (closed?.openingCash ?? openingCash) + (closed?.cash ?? cashSales),
                    )}
                  </strong>
                </div>
                <div>
                  <span>Kembalian</span>
                  <strong>{rupiah(closed?.change ?? cashChangeTotal)}</strong>
                </div>
                <div>
                  <span>Selisih</span>
                  <strong className={(closed?.difference ?? 0) === 0 ? 'text-green' : 'text-amber'}>
                    {(closed?.difference ?? 0) === 0
                      ? rupiah(0)
                      : `${(closed?.difference ?? 0) > 0 ? '+' : '−'}${rupiah(
                          Math.abs(closed?.difference ?? 0),
                        )}`}
                  </strong>
                </div>
              </div>
              <div className="shift-done-actions">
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
