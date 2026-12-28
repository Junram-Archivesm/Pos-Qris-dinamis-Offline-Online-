import { useMemo, useState, type FormEvent } from 'react';
import { useStore } from '../state/store';
import type { PaymentMethod, Rental, RentalPaymentRule, RentalUnit, Transaction } from '../types';
import {
  RENTAL_CATEGORIES,
  RENTAL_KIND_LABEL,
  RENTAL_PAYMENT_LABEL,
  elapsedLabel,
  rentalBill,
  rentalCategory,
  rentalEstimate,
  rentalKindForCategory,
  rentalKindLabel,
  rentalReservedQty,
  rentalUnitLabel,
} from '../lib/rental';
import { formatDateTime, parseNumber, rupiah, todayKey, uid } from '../lib/format';
import { productPrice } from '../lib/productPricing';
import { availableStock } from '../lib/catalog';
import { useNow } from '../lib/storage';
import { notifyEvent } from '../lib/notify';
import { printThermal } from '../lib/thermal';
import { printerConnectionLabel } from '../lib/printer';
import { Icon } from '../components/Icons';

const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Tunai' },
  { id: 'qris', label: 'QRIS' },
  { id: 'transfer', label: 'Transfer' },
];

const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
};

export function RentalPage({ focusFnb = false }: { focusFnb?: boolean } = {}) {
  const {
    settings,
    products,
    rentalUnits,
    rentals,
    transactions,
    saveRentalUnit,
    deleteRentalUnit,
    startRental,
    addRentalItem,
    setRentalItemQty,
    finishRental,
  } = useStore();
  const now = useNow(1000);

  // Form unit & tarif.
  const [editingId, setEditingId] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitCategory, setUnitCategory] = useState(RENTAL_CATEGORIES[0].id);
  const [unitRate, setUnitRate] = useState('');
  const [unitDuration, setUnitDuration] = useState('1');
  const [unitRule, setUnitRule] = useState<RentalPaymentRule>('postpay');
  const [unitError, setUnitError] = useState('');
  const [notice, setNotice] = useState('');

  // Modal mulai sesi/check-in.
  const [startUnitId, setStartUnitId] = useState('');
  const [startCustomer, setStartCustomer] = useState('');
  const [startPhone, setStartPhone] = useState('');
  const [startDuration, setStartDuration] = useState('1');
  const [startMethod, setStartMethod] = useState<PaymentMethod>('cash');
  const [startError, setStartError] = useState('');

  // Modal F&B.
  const [fnbRentalId, setFnbRentalId] = useState('');
  const [fnbQuery, setFnbQuery] = useState('');
  const [fnbError, setFnbError] = useState('');

  // Modal selesai & bayar.
  const [finishRentalId, setFinishRentalId] = useState('');
  const [finishMethod, setFinishMethod] = useState<PaymentMethod>('cash');
  const [finishError, setFinishError] = useState('');
  const [lastReceiptId, setLastReceiptId] = useState('');
  const [printingReceipt, setPrintingReceipt] = useState(false);

  const activeRentals = useMemo(() => rentals.filter((item) => item.status === 'active'), [rentals]);
  const activeByUnit = useMemo(() => {
    const map = new Map<string, Rental>();
    activeRentals.forEach((rental) => map.set(rental.unitId, rental));
    return map;
  }, [activeRentals]);
  const history = useMemo(
    () =>
      rentals
        .filter((item) => item.status === 'done')
        .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
        .slice(0, 12),
    [rentals],
  );
  const todayKeyStr = todayKey();
  const todayRevenue = rentals
    .filter((item) => item.status === 'done' && todayKey(item.finishedAt ?? item.updatedAt) === todayKeyStr)
    .reduce((sum, item) => sum + (item.total ?? 0), 0);

  const startUnit = rentalUnits.find((unit) => unit.id === startUnitId) ?? null;
  const fnbRental = activeRentals.find((rental) => rental.id === fnbRentalId) ?? null;
  const finishTarget = activeRentals.find((rental) => rental.id === finishRentalId) ?? null;
  const finishBill = finishTarget ? rentalBill(finishTarget, now) : null;

  const filteredProducts = useMemo(() => {
    const term = fnbQuery.trim().toLowerCase();
    return products.filter(
      (product) =>
        product.active &&
        (!term ||
          product.name.toLowerCase().includes(term) ||
          product.sku.toLowerCase().includes(term)),
    );
  }, [products, fnbQuery]);

  /** Sisa stok untuk satu sesi/kamar: stok dikurangi pesanan aktif lain dan isi sesi ini. */
  function remainingStockFor(productId: string, rental: Rental): number {
    const product = products.find((row) => row.id === productId);
    if (!product) return 0;
    const stock = availableStock(product, products);
    if (!Number.isFinite(stock)) return stock;
    const reservedElsewhere = rentalReservedQty(rentals, productId, rental.id);
    const inRental = rental.fnbItems.find((row) => row.productId === productId)?.qty ?? 0;
    return Math.max(0, stock - reservedElsewhere - inRental);
  }

  function resetUnitForm() {
    setEditingId('');
    setUnitName('');
    setUnitCategory(RENTAL_CATEGORIES[0].id);
    setUnitRate('');
    setUnitDuration('1');
    setUnitRule('postpay');
    setUnitError('');
  }

  function editUnit(unit: RentalUnit) {
    setEditingId(unit.id);
    setUnitName(unit.name);
    setUnitCategory(unit.category);
    setUnitRate(String(unit.rate));
    setUnitDuration(String(unit.defaultDuration));
    setUnitRule(unit.paymentRule);
    setUnitError('');
    setNotice('');
  }

  function submitUnit(event: FormEvent) {
    event.preventDefault();
    setUnitError('');
    setNotice('');
    const name = unitName.trim();
    if (!name) {
      setUnitError('Nama unit wajib diisi. Contoh: PS 1 atau Kamar 101.');
      return;
    }
    const rate = parseNumber(unitRate);
    if (rate <= 0) {
      setUnitError('Tarif harus lebih besar dari 0.');
      return;
    }
    const duration = Math.max(1, parseNumber(unitDuration) || 1);
    const existing = rentalUnits.find((unit) => unit.id === editingId);
    const nowIso = new Date().toISOString();
    const category = rentalCategory(unitCategory);
    saveRentalUnit({
      id: existing?.id ?? uid('unit'),
      name,
      category: category.id,
      kind: rentalKindForCategory(category.id),
      rate,
      defaultDuration: duration,
      paymentRule: unitRule,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    });
    setNotice(
      existing
        ? `Unit "${name}" diperbarui.`
        : `Unit "${name}" ditambahkan (${category.label}, ${rupiah(rate)} / ${rentalUnitLabel(rentalKindForCategory(category.id))}).`,
    );
    resetUnitForm();
  }

  function removeUnit(unit: RentalUnit) {
    if (activeByUnit.has(unit.id)) {
      setNotice(`Unit "${unit.name}" masih dipakai sesi aktif. Selesaikan dulu sebelum menghapus.`);
      return;
    }
    if (!window.confirm(`Hapus unit rental "${unit.name}"?`)) return;
    deleteRentalUnit(unit.id);
    if (editingId === unit.id) resetUnitForm();
    setNotice(`Unit "${unit.name}" dihapus.`);
  }

  function openStart(unit: RentalUnit) {
    setStartUnitId(unit.id);
    setStartCustomer('');
    setStartPhone('');
    setStartDuration(String(unit.defaultDuration || 1));
    setStartMethod('cash');
    setStartError('');
  }

  function submitStart(event: FormEvent) {
    event.preventDefault();
    if (!startUnit) return;
    setStartError('');
    try {
      const duration = Math.max(1, parseNumber(startDuration) || 1);
      const rental = startRental({
        unitId: startUnit.id,
        customer: startCustomer,
        phone: startPhone,
        duration,
        method: startUnit.paymentRule === 'prepay' ? startMethod : undefined,
      });
      const label = startUnit.kind === 'lodging' ? 'Check-in' : 'Sesi';
      setNotice(
        startUnit.paymentRule === 'prepay'
          ? `${label} ${startUnit.name} dimulai. Dibayar di muka ${rupiah(rental.paidAmount ?? 0)} (${METHOD_LABEL[startMethod]}), sudah masuk kas shift.`
          : `${label} ${startUnit.name} dimulai. Pembayaran dilakukan di akhir.`,
      );
      setStartUnitId('');
      announceStart(startUnit, rental);
    } catch (err) {
      setStartError((err as Error).message);
    }
  }

  function announceStart(unit: RentalUnit, rental: Rental) {
    notifyEvent({
      title: unit.kind === 'lodging' ? 'Check-in berhasil' : 'Sesi dimulai',
      message: `${unit.name} • ${rental.customer || 'Pelanggan umum'} • ${rental.plannedUnits} ${rentalUnitLabel(unit.kind)}`,
      tone: 'success',
      motion: 'happy',
    });
  }

  function openFinish(rental: Rental) {
    setFinishRentalId(rental.id);
    setFinishMethod('cash');
    setFinishError('');
  }

  async function handlePrintRental(tx: Transaction) {
    if (printingReceipt) return;
    setPrintingReceipt(true);
    try {
      await printThermal(settings, tx, 58);
      notifyEvent({
        title: 'Struk rental siap dicetak',
        message: `${tx.orderNo} • struk check-out 58 mm via ${printerConnectionLabel(settings.printerConnection)}.`,
        tone: 'success',
        motion: 'happy',
        tag: 'rental-print',
      });
    } catch (err) {
      notifyEvent({
        title: 'Cetak struk rental gagal',
        message: (err as Error).message || 'Dialog cetak tidak tersedia.',
        tone: 'warning',
        motion: 'alert',
        tag: 'rental-print',
        voice: false,
      });
    } finally {
      setPrintingReceipt(false);
    }
  }

  function printHistoryRental(rental: Rental) {
    const tx = rental.orderNo ? transactions.find((item) => item.orderNo === rental.orderNo) : undefined;
    if (!tx) {
      notifyEvent({
        title: 'Struk tidak ditemukan',
        message: `Transaksi untuk invoice ${rental.orderNo ?? '-'} tidak ada di riwayat transaksi.`,
        tone: 'warning',
        motion: 'alert',
        voice: false,
      });
      return;
    }
    void handlePrintRental(tx);
  }

  function submitFinish() {
    if (!finishTarget) return;
    const tx = finishRental(finishTarget.id, finishMethod);
    if (!tx) {
      setFinishError('Sesi tidak ditemukan atau sudah selesai.');
      return;
    }
    setLastReceiptId(tx.id);
    setNotice(
      `${finishTarget.unitName} selesai • ${tx.orderNo} • ${rupiah(tx.total)} (${METHOD_LABEL[finishMethod]}).`,
    );
    notifyEvent({
      title: 'Tagihan rental lunas',
      message: `${finishTarget.unitName} • ${tx.orderNo} • ${rupiah(tx.total)}`,
      tone: 'success',
      motion: 'happy',
    });
    if (settings.autoPrintReceipt) void handlePrintRental(tx);
    setFinishRentalId('');
  }

  return (
    <div className="page-stack">
      {focusFnb && (
        <div className="alert alert-info">
          <Icon name="info" size={16} />
          <span>
            <strong>F&amp;B ke tagihan sesi/kamar aktif.</strong> Pilih sesi atau kamar yang sedang berjalan di papan
            Rental &amp; Penginapan di bawah, lalu tekan <strong>Tambah F&amp;B</strong>. Pesanan dari kasir juga
            bisa ditagihkan ke sesi/kamar lewat keranjang.
          </span>
        </div>
      )}
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Unit rental</div>
            <div className="stat-value">{rentalUnits.length}</div>
            <div className="stat-foot">PS, billiard, hotel & homestay</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Sedang dipakai</div>
            <div className="stat-value">{activeRentals.length}</div>
            <div className="stat-foot">{Math.max(0, rentalUnits.length - activeRentals.length)} unit tersedia</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Sesi / kamar aktif</div>
            <div className="stat-value">
              {activeRentals.filter((rental) => rental.kind === 'session').length} /{' '}
              {activeRentals.filter((rental) => rental.kind === 'lodging').length}
            </div>
            <div className="stat-foot">Sesi berdurasi / penginapan</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Omzet rental hari ini</div>
            <div className="stat-value">{rupiah(todayRevenue)}</div>
            <div className="stat-foot">{rentals.filter((item) => item.status === 'done').length} transaksi selesai</div>
          </div>
        </div>
      </div>

      {notice && (
        <div className="alert alert-info" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <span>
            <Icon name="info" size={16} /> {notice}
          </span>
          {lastReceiptId && transactions.some((item) => item.id === lastReceiptId) && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={printingReceipt}
              aria-label="Cetak struk rental"
              onClick={() => {
                const tx = transactions.find((item) => item.id === lastReceiptId);
                if (tx) void handlePrintRental(tx);
              }}
            >
              <Icon name="receipt" size={13} /> {printingReceipt ? 'Menyiapkan…' : 'Cetak Struk'}
            </button>
          )}
        </div>
      )}

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Papan Rental &amp; Penginapan</div>
            <div className="page-sub">
              Aktifkan mode rental untuk sesi berdurasi (PS, billiard) atau penginapan per malam (hotel,
              homestay). {settings.rentalFnBEnabled
                ? 'F&B bisa ditambahkan ke tagihan sesi atau kamar.'
                : 'Nyalakan switch “F&B ke tagihan sesi/kamar” di Pengaturan → Fitur Tambahan → Mode Usaha.'}
            </div>
          </div>
          <span className="badge badge-blue">{activeRentals.length} aktif</span>
        </div>
        <div className="card-body">
          {rentalUnits.length === 0 ? (
            <div className="empty">
              <div className="empty-icon">
                <Icon name="rental" size={26} />
              </div>
              <strong>Belum ada unit rental</strong>
              <p>Atur unit, tarif, waktu, dan aturan pembayaran di bagian bawah halaman ini.</p>
            </div>
          ) : (
            <div className="rental-board">
              {rentalUnits.map((unit) => {
                const rental = activeByUnit.get(unit.id);
                const info = rentalCategory(unit.category);
                const unitLabel = rentalUnitLabel(unit.kind);
                if (!rental) {
                  return (
                    <article className="order-card rental-card" key={unit.id}>
                      <header className="order-card-head">
                        <div>
                          <div className="order-no">
                            {info.emoji} {unit.name}
                          </div>
                          <div className="order-time">
                            {info.label} • {rentalKindLabel(unit.kind)}
                          </div>
                        </div>
                        <span className="badge badge-green">Tersedia</span>
                      </header>
                      <div className="rental-meta">
                        <div>
                          <span>Tarif</span>
                          <strong className="mono">
                            {rupiah(unit.rate)} / {unitLabel}
                          </strong>
                        </div>
                        <div>
                          <span>Durasi default</span>
                          <strong className="mono">
                            {unit.defaultDuration} {unitLabel}
                          </strong>
                        </div>
                        <div>
                          <span>Pembayaran</span>
                          <strong>{RENTAL_PAYMENT_LABEL[unit.paymentRule]}</strong>
                        </div>
                      </div>
                      <footer className="order-card-foot">
                        <span className="order-total mono">
                          {unit.paymentRule === 'prepay'
                            ? `Estimasi ${rupiah(rentalEstimate(unit))}`
                            : 'Bayar di akhir'}
                        </span>
                        <div className="order-actions">
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={() => openStart(unit)}
                            aria-label={`Mulai ${unit.name}`}
                          >
                            <Icon name="plus" size={13} />{' '}
                            {unit.kind === 'lodging' ? 'Check-in' : 'Mulai Sesi'}
                          </button>
                        </div>
                      </footer>
                    </article>
                  );
                }
                const bill = rentalBill(rental, now);
                const overtime = bill.overtimeMs > 0;
                return (
                  <article className="order-card rental-card rental-card-active" key={unit.id}>
                    <header className="order-card-head">
                      <div>
                        <div className="order-no">
                          {info.emoji} {unit.name}
                        </div>
                        <div className="order-time">
                          {info.label} • {rentalKindLabel(unit.kind)} • mulai {formatDateTime(rental.startedAt)}
                        </div>
                      </div>
                      <span className={`badge ${overtime ? 'badge-amber' : 'badge-blue'}`}>
                        {overtime ? 'Lewat waktu' : 'Aktif'}
                      </span>
                    </header>

                    <div className="order-tags">
                      <span className="badge badge-gray">{rental.customer || 'Tanpa nama'}</span>
                      {rental.phone && <span className="badge badge-gray mono">{rental.phone}</span>}
                      <span className="badge badge-gray">
                        {RENTAL_PAYMENT_LABEL[rental.paymentRule]}
                      </span>
                    </div>

                    <div className="rental-meta">
                      <div>
                        <span>Berjalan</span>
                        <strong className="mono">{elapsedLabel(bill.elapsedMs)}</strong>
                      </div>
                      <div>
                        <span>Rencana</span>
                        <strong className="mono">
                          {rental.plannedUnits} {unitLabel}
                        </strong>
                      </div>
                      <div>
                        <span>Tagihan sewa</span>
                        <strong className="mono">
                          {bill.billedUnits} {unitLabel} × {rupiah(rental.rate)}
                        </strong>
                      </div>
                    </div>

                    {(settings.rentalFnBEnabled || rental.fnbItems.length > 0) && (
                      <div className="rental-fnb">
                        <div className="rental-fnb-head">
                          <span>
                            <Icon name="receipt" size={13} /> F&amp;B ({rupiah(bill.fnbTotal)})
                          </span>
                          {settings.rentalFnBEnabled && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setFnbRentalId(rental.id);
                                setFnbQuery('');
                                setFnbError('');
                              }}
                            >
                              <Icon name="plus" size={13} /> Tambah F&amp;B
                            </button>
                          )}
                        </div>
                        {rental.fnbItems.length === 0 ? (
                          <div className="muted rental-fnb-empty">Belum ada pesanan F&amp;B.</div>
                        ) : (
                          <ul className="order-items">
                            {rental.fnbItems.map((item) => (
                              <li key={item.productId}>
                                <span className="order-qty mono">{item.qty}×</span>
                                <span className="order-item-name">
                                  {item.emoji} {item.name}
                                </span>
                                <span className="order-item-price mono">
                                  {rupiah(item.price * item.qty)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <div className="rental-bill">
                      <div>
                        <span>Sewa {rentalUnitLabel(rental.kind)}</span>
                        <strong className="mono">{rupiah(bill.rentCost)}</strong>
                      </div>
                      {bill.fnbTotal > 0 && (
                        <div>
                          <span>F&amp;B</span>
                          <strong className="mono">{rupiah(bill.fnbTotal)}</strong>
                        </div>
                      )}
                      <div className="rental-bill-total">
                        <span>Total sementara</span>
                        <strong className="mono">{rupiah(bill.total)}</strong>
                      </div>
                      {bill.paid > 0 && (
                        <div>
                          <span>Dibayar di muka</span>
                          <strong className="mono text-green">{rupiah(bill.paid)}</strong>
                        </div>
                      )}
                      {bill.due > 0 && bill.paid > 0 && (
                        <div>
                          <span>Sisa bayar</span>
                          <strong className="mono">{rupiah(bill.due)}</strong>
                        </div>
                      )}
                    </div>

                    <footer className="order-card-foot">
                      <strong className="order-total mono">{rupiah(bill.total)}</strong>
                      <div className="order-actions">
                        <button
                          className="btn btn-sm btn-primary"
                          onClick={() => openFinish(rental)}
                          aria-label={`Selesai ${unit.name}`}
                        >
                          <Icon name="check" size={13} />{' '}
                          {rental.kind === 'lodging' ? 'Check-out & Bayar' : 'Selesai & Bayar'}
                        </button>
                      </div>
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Atur Unit, Tarif, Waktu &amp; Pembayaran</div>
            <div className="page-sub">
              Bagian ini muncul saat Mode Rental &amp; Penginapan aktif. PS/Billiard dihitung per jam, Hotel/Homestay
              dihitung per malam.
            </div>
          </div>
          <span className="badge badge-gray">{rentalUnits.length} unit</span>
        </div>
        <div className="card-body">
          <form onSubmit={submitUnit}>
            <div className="form-grid rental-unit-form">
              <label className="field">
                <span>Nama unit</span>
                <input
                  value={unitName}
                  onChange={(event) => setUnitName(event.target.value)}
                  placeholder="Contoh: PS 1, Meja Billiard A, Kamar 101"
                  maxLength={60}
                />
              </label>
              <label className="field">
                <span>Jenis</span>
                <select value={unitCategory} onChange={(event) => setUnitCategory(event.target.value)}>
                  {RENTAL_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.emoji} {cat.label} — {RENTAL_KIND_LABEL[cat.kind]}
                    </option>
                  ))}
                </select>
                <span className="field-note">
                  {rentalKindForCategory(unitCategory) === 'lodging'
                    ? 'Penginapan: tarif & waktu dihitung per malam.'
                    : 'Sesi berdurasi: tarif & waktu dihitung per jam.'}
                </span>
              </label>
              <label className="field">
                <span>Tarif per {rentalUnitLabel(rentalKindForCategory(unitCategory))}</span>
                <input
                  inputMode="numeric"
                  value={unitRate}
                  onChange={(event) => setUnitRate(event.target.value.replace(/\D/g, '').slice(0, 9))}
                  placeholder={rentalKindForCategory(unitCategory) === 'lodging' ? '250000' : '15000'}
                />
              </label>
              <label className="field">
                <span>
                  Waktu default ({rentalUnitLabel(rentalKindForCategory(unitCategory))})
                </span>
                <input
                  inputMode="numeric"
                  value={unitDuration}
                  onChange={(event) => setUnitDuration(event.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="1"
                />
              </label>
              <label className="field">
                <span>Aturan pembayaran</span>
                <select
                  value={unitRule}
                  onChange={(event) => setUnitRule(event.target.value as RentalPaymentRule)}
                >
                  <option value="postpay">Bayar di akhir</option>
                  <option value="prepay">Bayar di muka</option>
                </select>
                <span className="field-note">
                  {unitRule === 'prepay'
                    ? 'Pelanggan membayar tarif × waktu default saat mulai; kekurangan (lewat waktu/F&B) dibayar saat selesai.'
                    : 'Seluruh tagihan (sewa + F&B) dibayar saat sesi/kamar selesai.'}
                </span>
              </label>
            </div>
            {unitError && (
              <div className="alert alert-danger" style={{ marginTop: 12 }}>
                <Icon name="alert" size={16} /> {unitError}
              </div>
            )}
            <div className="form-actions" style={{ marginTop: 12 }}>
              <button type="submit" className="btn btn-primary btn-sm">
                <Icon name="check" size={15} /> {editingId ? 'Simpan Perubahan' : 'Tambah Unit'}
              </button>
              {editingId && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetUnitForm}>
                  Batal
                </button>
              )}
            </div>
          </form>

          {rentalUnits.length > 0 && (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Unit</th>
                    <th>Jenis</th>
                    <th className="num">Tarif</th>
                    <th className="num">Waktu default</th>
                    <th>Pembayaran</th>
                    <th className="right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {rentalUnits.map((unit) => {
                    const info = rentalCategory(unit.category);
                    return (
                      <tr key={unit.id}>
                        <td>
                          <strong>
                            {info.emoji} {unit.name}
                          </strong>
                          {activeByUnit.has(unit.id) && (
                            <span className="badge badge-blue product-tag">Dipakai</span>
                          )}
                        </td>
                        <td>
                          <span className="badge badge-gray">{info.label}</span>
                        </td>
                        <td className="num mono">
                          {rupiah(unit.rate)} / {rentalUnitLabel(unit.kind)}
                        </td>
                        <td className="num mono">
                          {unit.defaultDuration} {rentalUnitLabel(unit.kind)}
                        </td>
                        <td>{RENTAL_PAYMENT_LABEL[unit.paymentRule]}</td>
                        <td className="right">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-btn sm"
                              onClick={() => editUnit(unit)}
                              title={`Ubah unit ${unit.name}`}
                              aria-label={`Ubah unit ${unit.name}`}
                            >
                              <Icon name="edit" size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn sm danger"
                              onClick={() => removeUnit(unit)}
                              title={`Hapus unit ${unit.name}`}
                              aria-label={`Hapus unit ${unit.name}`}
                            >
                              <Icon name="trash" size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Riwayat Rental Selesai</div>
            <div className="page-sub">Sesi dan kamar yang sudah check-out beserta tagihannya.</div>
          </div>
          <span className="badge badge-gray">{history.length} terbaru</span>
        </div>
        {history.length === 0 ? (
          <div className="order-empty">Belum ada sesi/kamar yang selesai</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Selesai</th>
                  <th>Unit</th>
                  <th>Pelanggan</th>
                  <th>F&amp;B</th>
                  <th className="num">Total</th>
                  <th>Metode</th>
                  <th>Invoice</th>
                  <th className="right">Struk</th>
                </tr>
              </thead>
              <tbody>
                {history.map((rental) => {
                  const hasTx = Boolean(rental.orderNo && transactions.some((item) => item.orderNo === rental.orderNo));
                  return (
                    <tr key={rental.id}>
                      <td className="muted">{formatDateTime(rental.finishedAt ?? rental.updatedAt)}</td>
                      <td>
                        {rentalCategory(rental.category).emoji} {rental.unitName}
                      </td>
                      <td>{rental.customer || 'Tanpa nama'}</td>
                      <td className="mono">{rental.fnbItems.reduce((sum, item) => sum + item.qty, 0)} item</td>
                      <td className="num mono">{rupiah(rental.total ?? 0)}</td>
                      <td>{rental.method ? METHOD_LABEL[rental.method] : '-'}</td>
                      <td className="mono muted">{rental.orderNo ?? '-'}</td>
                      <td className="right">
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={printingReceipt || !hasTx}
                          onClick={() => printHistoryRental(rental)}
                          aria-label={`Cetak struk ${rental.orderNo ?? rental.unitName}`}
                          title={hasTx ? 'Cetak struk check-out thermal' : 'Transaksi tidak ditemukan'}
                        >
                          <Icon name="receipt" size={13} /> Struk
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {startUnit && (
        <div className="overlay" onClick={() => setStartUnitId('')}>
          <form className="modal" onClick={(event) => event.stopPropagation()} onSubmit={submitStart}>
            <div className="modal-head">
              <div>
                <div className="modal-title">
                  {startUnit.kind === 'lodging' ? 'Check-in' : 'Mulai Sesi'} {startUnit.name}
                </div>
                <div className="modal-sub">
                  {rentalCategory(startUnit.category).label} • {rupiah(startUnit.rate)} /{' '}
                  {rentalUnitLabel(startUnit.kind)} • {RENTAL_PAYMENT_LABEL[startUnit.paymentRule]}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setStartUnitId('')}
                aria-label="Tutup"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <label className="field">
                  <span>Nama pelanggan (opsional)</span>
                  <input
                    value={startCustomer}
                    onChange={(event) => setStartCustomer(event.target.value)}
                    placeholder="Contoh: Budi"
                    maxLength={60}
                  />
                </label>
                <label className="field">
                  <span>Nomor WhatsApp (opsional)</span>
                  <input
                    value={startPhone}
                    onChange={(event) => setStartPhone(event.target.value)}
                    placeholder="0812-3456-7890"
                    inputMode="tel"
                    maxLength={30}
                  />
                </label>
                <label className="field span-2">
                  <span>
                    {startUnit.kind === 'lodging' ? 'Jumlah malam' : 'Durasi (jam)'}
                  </span>
                  <input
                    inputMode="numeric"
                    value={startDuration}
                    onChange={(event) =>
                      setStartDuration(event.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="1"
                  />
                  <span className="field-note">
                    {startUnit.kind === 'lodging'
                      ? 'Check-out dihitung dari waktu berjalan (minimal 1 malam).'
                      : 'Tagihan dihitung dari waktu berjalan (minimal 1 jam, dibulatkan ke atas).'}
                  </span>
                </label>
              </div>
              {startUnit.paymentRule === 'prepay' && (
                <div className="field" style={{ marginTop: 12 }}>
                  <span>Metode bayar uang muka</span>
                  <div className="top-toolbar">
                    {PAYMENT_METHODS.map((method) => (
                      <button
                        key={method.id}
                        type="button"
                        className={`chip ${startMethod === method.id ? 'active' : ''}`}
                        onClick={() => setStartMethod(method.id)}
                      >
                        {method.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="hint-box" style={{ marginTop: 12 }}>
                Estimasi {startUnit.paymentRule === 'prepay' ? 'bayar di muka' : 'tagihan'}:{' '}
                <strong>
                  {rupiah(
                    startUnit.rate *
                      Math.max(1, parseNumber(startDuration) || startUnit.defaultDuration || 1),
                  )}
                </strong>
                {startUnit.paymentRule === 'prepay'
                  ? ' — dibayar sekarang, kekurangan dibayar saat selesai.'
                  : ' — dibayar saat selesai.'}
              </div>
              {startError && (
                <div className="alert alert-danger" style={{ marginTop: 12 }}>
                  <Icon name="alert" size={16} /> {startError}
                </div>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setStartUnitId('')}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary">
                <Icon name="check" size={16} />{' '}
                {startUnit.kind === 'lodging'
                  ? startUnit.paymentRule === 'prepay'
                    ? 'Check-in & Bayar di Muka'
                    : 'Check-in'
                  : startUnit.paymentRule === 'prepay'
                    ? 'Mulai & Bayar di Muka'
                    : 'Mulai Sesi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {finishTarget && finishBill && (
        <div className="overlay" onClick={() => setFinishRentalId('')}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="modal-title">
                  {finishTarget.kind === 'lodging' ? 'Check-out' : 'Selesai'} {finishTarget.unitName}
                </div>
                <div className="modal-sub">
                  {finishTarget.customer || 'Tanpa nama'} • berjalan{' '}
                  {elapsedLabel(finishBill.elapsedMs)}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setFinishRentalId('')}
                aria-label="Tutup"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body">
              <div className="rental-bill">
                <div>
                  <span>
                    Sewa {finishBill.billedUnits} {rentalUnitLabel(finishTarget.kind)} ×{' '}
                    {rupiah(finishTarget.rate)}
                  </span>
                  <strong className="mono">{rupiah(finishBill.rentCost)}</strong>
                </div>
                {finishBill.fnbTotal > 0 && (
                  <div>
                    <span>F&amp;B</span>
                    <strong className="mono">{rupiah(finishBill.fnbTotal)}</strong>
                  </div>
                )}
                <div className="rental-bill-total">
                  <span>Total tagihan</span>
                  <strong className="mono">{rupiah(finishBill.total)}</strong>
                </div>
                {finishBill.paid > 0 && (
                  <div>
                    <span>Sudah dibayar di muka</span>
                    <strong className="mono text-green">-{rupiah(finishBill.paid)}</strong>
                  </div>
                )}
                <div className="rental-bill-total">
                  <span>Sisa yang dibayar</span>
                  <strong className="mono">{rupiah(finishBill.due)}</strong>
                </div>
              </div>
              <div className="field" style={{ marginTop: 12 }}>
                <span>Metode pembayaran</span>
                <div className="top-toolbar">
                  {PAYMENT_METHODS.map((method) => (
                    <button
                      key={method.id}
                      type="button"
                      className={`chip ${finishMethod === method.id ? 'active' : ''}`}
                      onClick={() => setFinishMethod(method.id)}
                    >
                      {method.label}
                    </button>
                  ))}
                </div>
              </div>
              {finishError && (
                <div className="alert alert-danger" style={{ marginTop: 12 }}>
                  <Icon name="alert" size={16} /> {finishError}
                </div>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setFinishRentalId('')}>
                Batal
              </button>
              <button type="button" className="btn btn-primary" onClick={submitFinish}>
                <Icon name="check" size={16} /> Bayar {rupiah(finishBill.due)} &amp; Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {fnbRental && (
        <div className="overlay" onClick={() => setFnbRentalId('')}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="modal-title">Tambah F&amp;B — {fnbRental.unitName}</div>
                <div className="modal-sub">
                  Item yang ditambahkan langsung masuk tagihan sesi/kamar.
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setFnbRentalId('')}
                aria-label="Tutup"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body">
              {fnbRental.fnbItems.length > 0 && (
                <div className="rental-fnb">
                  <div className="rental-fnb-head">
                    <span>Tagihan F&amp;B saat ini</span>
                  </div>
                  <ul className="order-items">
                    {fnbRental.fnbItems.map((item) => (
                      <li key={item.productId}>
                        <span className="order-qty mono">{item.qty}×</span>
                        <span className="order-item-name">
                          {item.emoji} {item.name}
                        </span>
                        <span className="order-item-price mono">
                          {rupiah(item.price * item.qty)}
                        </span>
                        <div className="stepper stepper-sm">
                          <button
                            type="button"
                            onClick={() => setRentalItemQty(fnbRental.id, item.productId, item.qty - 1)}
                            aria-label={`Kurangi ${item.name}`}
                          >
                            <Icon name="minus" size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={remainingStockFor(item.productId, fnbRental) <= 0}
                            onClick={() => setRentalItemQty(fnbRental.id, item.productId, item.qty + 1)}
                            aria-label={`Tambah ${item.name}`}
                          >
                            <Icon name="plus" size={12} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="search compact" style={{ marginTop: 12 }}>
                <Icon name="search" size={15} />
                <input
                  value={fnbQuery}
                  onChange={(event) => setFnbQuery(event.target.value)}
                  placeholder="Cari produk F&B…"
                  aria-label="Cari produk F&B"
                />
              </div>
              {fnbError && (
                <div className="alert alert-danger" style={{ marginTop: 12 }}>
                  <Icon name="alert" size={16} /> {fnbError}
                </div>
              )}
              <div className="rental-fnb-picker">
                {filteredProducts.map((product) => {
                  const remaining = remainingStockFor(product.id, fnbRental);
                  const soldOut = Number.isFinite(remaining) && remaining <= 0;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      className="rental-fnb-item"
                      disabled={soldOut}
                      onClick={() => {
                        const ok = addRentalItem(fnbRental.id, {
                          productId: product.id,
                          name: product.name,
                          price: productPrice(product),
                          qty: 1,
                          emoji: product.emoji,
                        });
                        setFnbError(
                          ok
                            ? ''
                            : `Stok ${product.name} habis atau tidak cukup untuk ditambahkan ke tagihan.`,
                        );
                      }}
                    >
                      <span className="rental-fnb-emoji">{product.emoji}</span>
                      <span className="rental-fnb-name">{product.name}</span>
                      <span className="mono muted">
                        {soldOut ? 'Stok habis' : `${rupiah(productPrice(product))} • sisa ${remaining}`}
                      </span>
                      <Icon name="plus" size={14} />
                    </button>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <div className="empty small">Produk tidak ditemukan.</div>
                )}
              </div>
            </div>
            <div className="modal-foot">
              <span className="muted" style={{ marginRight: 'auto' }}>
                Total F&amp;B: <strong>{rupiah(rentalBill(fnbRental, now).fnbTotal)}</strong>
              </span>
              <button type="button" className="btn btn-primary" onClick={() => setFnbRentalId('')}>
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
