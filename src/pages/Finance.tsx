import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { FinanceType, PayrollPeriod } from '../types';
import { useStore } from '../state/store';
import { summarizeFinance } from '../lib/finance';
import { dateKeyToLabel, parseNumber, rupiah, todayKey } from '../lib/format';
import { notifyEvent } from '../lib/notify';
import {
  PAYROLL_MESSAGE_DEFAULT,
  PAYROLL_PERIOD_LABEL,
  payrollMessage,
  payrollRatio,
  payrollVerdict,
  payrollWindowStart,
} from '../lib/payroll';
import { Icon } from '../components/Icons';
import { ProfitSplit } from '../components/ProfitSplit';
import type { FocusRequest } from '../lib/focusTarget';

type LedgerRow = {
  key: string;
  type: FinanceType;
  category: string;
  note: string;
  amount: number;
  date: string;
  source: 'sale' | 'manual';
};

export function FinancePage({ focus }: { focus?: FocusRequest | null }) {
  const {
    transactions,
    financeEntries,
    financeCategories,
    addFinance,
    addFinanceCategory,
    deleteFinanceCategory,
    deleteFinance,
    settings,
    updateSettings,
    payrolls,
    addPayroll,
    updatePayroll,
    deletePayroll,
  } = useStore();
  const [type, setType] = useState<FinanceType>('expense');
  const categories = financeCategories[type];
  const [category, setCategory] = useState(categories[0] ?? 'Lainnya');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayKey());
  const [error, setError] = useState('');
  const [filterType, setFilterType] = useState<'all' | FinanceType>('all');
  const [search, setSearch] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [focusedPayroll, setFocusedPayroll] = useState<string | null>(null);

  // Dibuka dari notifikasi gaji: gulir ke jadwal gaji terkait lalu sorot barisnya.
  useEffect(() => {
    if (focus?.kind !== 'payroll') return undefined;
    if (!payrolls.some((item) => item.id === focus.id)) return undefined;
    setFocusedPayroll(focus.id);
    const scrollTimer = window.setTimeout(() => {
      document
        .querySelector(`[data-payroll-id="${focus.id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 160);
    const clearTimer = window.setTimeout(() => setFocusedPayroll(null), 5500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
    // Hanya bereaksi saat tautan notifikasi baru masuk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  // Form jadwal gaji + pengingat toast.
  const [payName, setPayName] = useState('');
  const [payPeriod, setPayPeriod] = useState<PayrollPeriod>('weekly');
  const [payAmount, setPayAmount] = useState('');
  const [payDue, setPayDue] = useState(todayKey());
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');
  const [reminderDraft, setReminderDraft] = useState(settings.payrollReminderMessage);

  useEffect(() => {
    setReminderDraft(settings.payrollReminderMessage);
  }, [settings.payrollReminderMessage]);

  useEffect(() => {
    if (!categories.includes(category)) setCategory(categories[0] ?? 'Lainnya');
  }, [categories, category]);

  const summary = useMemo(() => summarizeFinance(transactions, financeEntries), [transactions, financeEntries]);
  const today = useMemo(
    () => summarizeFinance(transactions, financeEntries, (iso) => todayKey(iso) === todayKey()),
    [transactions, financeEntries],
  );

  /** Ringkasan gaji + RB cost (rasio beban gaji terhadap laba kotor periode). */
  const payrollView = useMemo(() => {
    const unpaid = payrolls.filter((item) => !item.paidAt);
    const amountOf = (period: PayrollPeriod) =>
      unpaid.filter((item) => item.period === period).reduce((sum, item) => sum + item.amount, 0);
    const profitSince = (period: PayrollPeriod) => {
      const start = payrollWindowStart(period);
      return summarizeFinance(transactions, financeEntries, (iso) => todayKey(iso) >= start).grossProfit;
    };
    const weeklyAmount = amountOf('weekly');
    const monthlyAmount = amountOf('monthly');
    const weeklyProfit = profitSince('weekly');
    const monthlyProfit = profitSince('monthly');
    const weeklyRatio = payrollRatio(weeklyAmount, weeklyProfit);
    const monthlyRatio = payrollRatio(monthlyAmount, monthlyProfit);
    const ratios = [weeklyRatio, monthlyRatio].filter((value): value is number => value !== null);
    const overall = ratios.length ? Math.max(...ratios) : null;
    return {
      unpaid,
      weeklyAmount,
      monthlyAmount,
      weeklyProfit,
      monthlyProfit,
      weeklyRatio,
      monthlyRatio,
      overall,
      verdict: payrollVerdict(overall, settings.payrollMaxRatio),
    };
  }, [payrolls, transactions, financeEntries, settings.payrollMaxRatio]);

  const ledger = useMemo<LedgerRow[]>(() => {
    const sales: LedgerRow[] = transactions.map((tx) => ({
      key: `sale-${tx.id}`,
      type: 'income',
      category: 'Penjualan',
      note: `Penjualan ${tx.orderNo}${tx.customer ? ` • ${tx.customer}` : ''}`,
      amount: tx.total,
      date: tx.createdAt,
      source: 'sale',
    }));
    const manual: LedgerRow[] = financeEntries.map((entry) => ({
      key: entry.id,
      type: entry.type,
      category: entry.category,
      note: entry.note,
      amount: entry.amount,
      date: entry.date,
      source: 'manual',
    }));
    return [...sales, ...manual].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
  }, [transactions, financeEntries]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return ledger
      .filter((row) => (filterType === 'all' ? true : row.type === filterType))
      .filter(
        (row) =>
          !term || row.category.toLowerCase().includes(term) || row.note.toLowerCase().includes(term),
      );
  }, [ledger, filterType, search]);

  const saleCount = filtered.filter((row) => row.source === 'sale').length;

  const groups = useMemo(() => {
    const map = new Map<string, LedgerRow[]>();
    filtered.forEach((row) => {
      const key = todayKey(row.date);
      map.set(key, [...(map.get(key) ?? []), row]);
    });
    return [...map.entries()];
  }, [filtered]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseNumber(amount);
    if (value <= 0) {
      setError('Nominal harus lebih besar dari 0.');
      return;
    }
    if (!note.trim()) {
      setError('Keterangan wajib diisi agar catatan mudah ditelusuri.');
      return;
    }
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00`) : null;
    if (!parsedDate || !Number.isFinite(parsedDate.getTime())) {
      setError('Tanggal transaksi wajib diisi dengan benar.');
      return;
    }
    addFinance({
      type,
      category,
      note: note.trim(),
      amount: value,
      date: parsedDate.toISOString(),
    });
    setNote('');
    setAmount('');
    setError('');
  }

  function createCategory() {
    addFinanceCategory(type, newCategory);
    setNewCategory('');
  }

  function submitPayroll(event: FormEvent) {
    event.preventDefault();
    const value = parseNumber(payAmount);
    if (!payName.trim()) {
      setPayError('Nama staf wajib diisi.');
      return;
    }
    if (value <= 0) {
      setPayError('Nominal gaji harus lebih besar dari 0.');
      return;
    }
    if (!payDue) {
      setPayError('Tanggal gaji wajib diisi.');
      return;
    }
    addPayroll({
      name: payName.trim(),
      period: payPeriod,
      amount: value,
      dueDate: payDue,
      note: payNote.trim() || undefined,
    });
    setPayName('');
    setPayAmount('');
    setPayNote('');
    setPayError('');
  }

  /** Contoh toast pengingat gaji (motion maskot) tanpa menunggu tanggal gajian. */
  function previewPayrollToast() {
    const target = payrollView.unpaid[0] ?? payrolls[0];
    if (!target) return;
    notifyEvent({
      title: `Waktunya gaji ${PAYROLL_PERIOD_LABEL[target.period].toLowerCase()} 🤑`,
      message: payrollMessage(reminderDraft, target),
      tone: 'success',
      motion: 'happy',
      tag: `gaji-preview-${target.id}`,
    });
  }

  const payrollRows = useMemo(
    () => [...payrolls].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [payrolls],
  );

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Saldo kas</div>
            <div className="stat-value">{rupiah(summary.balance)}</div>
            <div className="stat-foot">Penjualan + pemasukan − pengeluaran</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Uang masuk dari penjualan</div>
            <div className="stat-value">{rupiah(summary.sales)}</div>
            <div className="stat-foot">Hari ini {rupiah(today.sales)}</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Pengeluaran operasional</div>
            <div className="stat-value">{rupiah(summary.expense)}</div>
            <div className="stat-foot">{summary.entryCount} catatan manual</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Laba bersih</div>
            <div className={`stat-value ${summary.netProfit < 0 ? 'text-amber' : ''}`}>
              {rupiah(summary.netProfit)}
            </div>
            <div className="stat-foot">
              <span className={`badge ${summary.netProfit >= 0 ? 'badge-green' : 'badge-red'}`}>
                {summary.netProfit >= 0 ? 'Untung' : 'Rugi'}
              </span>{' '}
              setelah HPP & biaya
            </div>
          </div>
        </div>
      </div>

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div className="card-title">Catat Pemasukan / Pengeluaran</div>
          </div>
          <div className="card-body">
            <form onSubmit={submit} className="finance-form">
              <div className="pay-tabs finance-tabs">
                <button
                  type="button"
                  className={type === 'expense' ? 'active' : ''}
                  onClick={() => {
                    setType('expense');
                    setCategory(financeCategories.expense[0]);
                  }}
                >
                  <Icon name="trendUp" size={16} /> Pengeluaran
                </button>
                <button
                  type="button"
                  className={type === 'income' ? 'active' : ''}
                  onClick={() => {
                    setType('income');
                    setCategory(financeCategories.income[0]);
                  }}
                >
                  <Icon name="wallet" size={16} /> Pemasukan
                </button>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>Kategori</span>
                  <select value={category} onChange={(event) => setCategory(event.target.value)}>
                    {categories.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Tanggal</span>
                  <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </label>
                <div className="field span-2">
                  <span>Kelola kategori {type === 'income' ? 'pemasukan' : 'pengeluaran'}</span>
                  <div className="cat-manager">
                    <div className="cat-chips">
                      {categories.map((item) => (
                        <span className="cat-chip" key={item}>
                          {item}
                          {categories.length > 1 && (
                            <button
                              type="button"
                              onClick={() => deleteFinanceCategory(type, item)}
                              aria-label={`Hapus kategori ${item}`}
                            >
                              <Icon name="close" size={10} />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                    <div className="cat-add">
                      <input
                        value={newCategory}
                        onChange={(event) => setNewCategory(event.target.value)}
                        placeholder="Kategori baru…"
                        aria-label="Kategori baru"
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            createCategory();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={createCategory}
                        disabled={!newCategory.trim()}
                      >
                        <Icon name="plus" size={13} /> Tambah
                      </button>
                    </div>
                  </div>
                </div>
                <label className="field span-2">
                  <span>Keterangan</span>
                  <input
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Contoh: beli susu & biji kopi mingguan"
                  />
                </label>
                <label className="field span-2">
                  <span>Nominal</span>
                  <input
                    inputMode="numeric"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))}
                    placeholder="150000"
                  />
                </label>
              </div>

              {error && (
                <div className="alert alert-danger">
                  <Icon name="alert" size={16} /> {error}
                </div>
              )}

              <button type="submit" className="btn btn-primary btn-block">
                <Icon name="plus" size={16} /> Simpan Catatan {type === 'income' ? 'Pemasukan' : 'Pengeluaran'}
              </button>
            </form>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div className="card-title">Rincian Perhitungan</div>
            <span className="badge badge-gray">cash basis</span>
          </div>
          <div className="card-body">
            <ProfitSplit summary={summary} today={today} compact />
            <div className="finance-summary">
              <div>
                <span>Penjualan (termasuk pajak & tip)</span>
                <strong>{rupiah(summary.sales)}</strong>
              </div>
              <div>
                <span>Penjualan neto</span>
                <strong>{rupiah(summary.netSales)}</strong>
              </div>
              <div>
                <span>Harga pokok terjual (HPP)</span>
                <strong className="text-amber">-{rupiah(summary.cogs)}</strong>
              </div>
              <div>
                <span>Laba kotor penjualan</span>
                <strong>{rupiah(summary.grossProfit)}</strong>
              </div>
              <div>
                <span>Tip kasir</span>
                <strong>{rupiah(summary.tips)}</strong>
              </div>
              <div>
                <span>Pemasukan lain</span>
                <strong className="text-green">+{rupiah(summary.manualIncome)}</strong>
              </div>
              <div>
                <span>Pengeluaran</span>
                <strong className="text-amber">-{rupiah(summary.expense)}</strong>
              </div>
              <div className="finance-total">
                <span>Laba bersih</span>
                <strong className={summary.netProfit < 0 ? 'text-amber' : 'text-green'}>
                  {rupiah(summary.netProfit)}
                </strong>
              </div>
            </div>
            <div className="hint-box" style={{ marginTop: 14 }}>
              Laba bersih = laba kotor penjualan + tip + pemasukan lain − pengeluaran. Saldo kas memakai uang yang
              benar-benar diterima (termasuk pajak).
            </div>
          </div>
        </section>
      </div>

      <section className="card payroll-card">
        <div className="card-head">
          <div>
            <div className="card-title">Gaji &amp; RB cost</div>
            <div className="page-sub">
              Jadwal gaji mingguan/bulanan, pengingat toast, dan rasio beban gaji
            </div>
          </div>
          <span className={`badge payroll-verdict ${payrollView.verdict.tone}`}>
            {payrollView.verdict.label}
            {payrollView.overall !== null ? ` • RB ${payrollView.overall.toFixed(1)}%` : ''}
          </span>
        </div>

        <div className="card-body payroll-grid">
          <form className="payroll-form" onSubmit={submitPayroll}>
            <div className="form-grid">
              <label className="field">
                <span>Nama staf</span>
                <input
                  value={payName}
                  onChange={(event) => {
                    setPayName(event.target.value);
                    setPayError('');
                  }}
                  placeholder="Rina"
                  aria-label="Nama staf penerima gaji"
                />
              </label>
              <label className="field">
                <span>Kategori gaji</span>
                <select
                  value={payPeriod}
                  onChange={(event) => setPayPeriod(event.target.value as PayrollPeriod)}
                  aria-label="Kategori gaji mingguan atau bulanan"
                >
                  <option value="weekly">Mingguan</option>
                  <option value="monthly">Bulanan</option>
                </select>
              </label>
              <label className="field">
                <span>Tanggal gaji</span>
                <input
                  type="date"
                  value={payDue}
                  onChange={(event) => {
                    setPayDue(event.target.value);
                    setPayError('');
                  }}
                  aria-label="Tanggal gaji"
                />
              </label>
              <label className="field">
                <span>Nominal (Rp)</span>
                <input
                  inputMode="numeric"
                  value={payAmount}
                  onChange={(event) => {
                    setPayAmount(event.target.value.replace(/\D/g, ''));
                    setPayError('');
                  }}
                  placeholder="750000"
                  aria-label="Nominal gaji"
                />
              </label>
              <label className="field span-2">
                <span>Catatan (opsional)</span>
                <input
                  value={payNote}
                  onChange={(event) => setPayNote(event.target.value)}
                  placeholder="Gaji minggu pertama, sudah termasuk bonus tutup kasir"
                />
              </label>
            </div>

            {payError && (
              <div className="alert alert-danger">
                <Icon name="alert" size={16} /> {payError}
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-block">
              <Icon name="plus" size={16} /> Simpan jadwal gaji
            </button>
          </form>

          <div className="payroll-rb">
            <div className="payroll-rb-head">
              <strong>RB cost</strong>
              <span>Rasio beban gaji ÷ laba kotor periode</span>
            </div>
            <div
              className={`payroll-rb-row ${payrollVerdict(payrollView.weeklyRatio, settings.payrollMaxRatio).tone}`}
            >
              <div>
                <span>Gaji mingguan menunggu</span>
                <strong>{rupiah(payrollView.weeklyAmount)}</strong>
              </div>
              <small>
                {payrollView.weeklyRatio === null
                  ? 'Belum ada laba kotor 7 hari terakhir'
                  : `RB ${payrollView.weeklyRatio.toFixed(1)}% dari laba kotor 7 hari (${rupiah(payrollView.weeklyProfit)})`}
              </small>
            </div>
            <div
              className={`payroll-rb-row ${payrollVerdict(payrollView.monthlyRatio, settings.payrollMaxRatio).tone}`}
            >
              <div>
                <span>Gaji bulanan menunggu</span>
                <strong>{rupiah(payrollView.monthlyAmount)}</strong>
              </div>
              <small>
                {payrollView.monthlyRatio === null
                  ? 'Belum ada laba kotor 30 hari terakhir'
                  : `RB ${payrollView.monthlyRatio.toFixed(1)}% dari laba kotor 30 hari (${rupiah(payrollView.monthlyProfit)})`}
              </small>
            </div>

            <label className="field payroll-threshold">
              <span>Ambang aman RB cost (%)</span>
              <input
                inputMode="numeric"
                value={String(settings.payrollMaxRatio)}
                aria-label="Ambang aman RB cost"
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, '');
                  updateSettings({ payrollMaxRatio: digits ? Math.min(100, Number(digits)) : 0 });
                }}
              />
            </label>
            <div className="hint-box">
              Gaji disebut aman &amp; adil bila totalnya ≤ {settings.payrollMaxRatio}% laba kotor periode. Bila
              melewati ambang, kurangi nominal atau tunda gaji sampai omzet cukup.
            </div>
          </div>
        </div>

        <div className="payroll-list">
          {payrollRows.length === 0 ? (
            <div className="empty small">
              <p>Belum ada jadwal gaji. Simpan gaji pertama lewat form di atas.</p>
            </div>
          ) : (
            payrollRows.map((item) => {
              const paid = Boolean(item.paidAt);
              return (
                <div
                  className={`payroll-row ${paid ? 'paid' : ''}${
                    focusedPayroll === item.id ? ' payroll-row-focus' : ''
                  }`}
                  data-payroll-id={item.id}
                  key={item.id}
                >
                  <span className={`payroll-dot ${item.period}`} aria-hidden="true" />
                  <div className="payroll-row-main">
                    <strong>{item.name}</strong>
                    <small>
                      {PAYROLL_PERIOD_LABEL[item.period]} • {dateKeyToLabel(item.dueDate)}
                      {item.note ? ` • ${item.note}` : ''}
                    </small>
                  </div>
                  <span className="payroll-amount">{rupiah(item.amount)}</span>
                  <span className={`badge ${paid ? 'badge-green' : 'badge-gray'}`}>
                    {paid ? 'Sudah dibayar' : 'Menunggu'}
                  </span>
                  <div className="payroll-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-soft"
                      onClick={() =>
                        updatePayroll(item.id, { paidAt: paid ? undefined : new Date().toISOString() })
                      }
                    >
                      <Icon name={paid ? 'refresh' : 'check'} size={13} />{' '}
                      {paid ? 'Batalkan' : 'Tandai dibayar'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn sm danger"
                      aria-label={`Hapus gaji ${item.name}`}
                      onClick={() => {
                        if (window.confirm(`Hapus jadwal gaji ${item.name}?`)) deletePayroll(item.id);
                      }}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="card-body payroll-reminder">
          <div className="payroll-reminder-head">
            <div>
              <strong>Pengingat gaji (opsional)</strong>
              <div className="page-sub">
                Toast bermaskot muncul otomatis saat tanggal gaji tiba dan belum dibayar.
              </div>
            </div>
            <button
              type="button"
              className={`giveaway-switch ${settings.payrollReminderEnabled ? 'on' : ''}`}
              aria-pressed={settings.payrollReminderEnabled}
              onClick={() =>
                updateSettings({ payrollReminderEnabled: !settings.payrollReminderEnabled })
              }
            >
              <span className="giveaway-knob" />
              {settings.payrollReminderEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
          <label className="field">
            <span>Isi pesan pengingat</span>
            <textarea
              rows={3}
              value={reminderDraft}
              onChange={(event) => setReminderDraft(event.target.value)}
              aria-label="Isi pesan pengingat gaji"
            />
            <small className="field-note">
              Placeholder: <code>{'{nama}'}</code>, <code>{'{kategori}'}</code>,{' '}
              <code>{'{tanggal}'}</code>, <code>{'{nominal}'}</code>.
            </small>
          </label>
          <div className="payroll-reminder-actions">
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setReminderDraft(PAYROLL_MESSAGE_DEFAULT)}
            >
              Pakai pesan bawaan
            </button>
            <button
              type="button"
              className="btn btn-sm btn-soft"
              onClick={() =>
                updateSettings({
                  payrollReminderMessage: reminderDraft.trim() || PAYROLL_MESSAGE_DEFAULT,
                })
              }
            >
              <Icon name="check" size={13} /> Simpan pesan
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={previewPayrollToast}
              disabled={payrollRows.length === 0}
            >
              <Icon name="wallet" size={13} /> Coba notifikasi
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Buku Kas</div>
            <div className="page-sub">
              {filtered.length} catatan • {saleCount} dari penjualan (otomatis tersinkron)
            </div>
          </div>
          <div className="head-actions">
            <span className="badge badge-green">
              <Icon name="refresh" size={12} /> Sinkron penjualan
            </span>
            <div className="search compact">
              <Icon name="search" size={15} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari keterangan / kategori…"
                aria-label="Cari catatan keuangan"
              />
            </div>
            <select
              value={filterType}
              onChange={(event) => setFilterType(event.target.value as typeof filterType)}
              className="select-sm"
            >
              <option value="all">Semua tipe</option>
              <option value="income">Pemasukan</option>
              <option value="expense">Pengeluaran</option>
            </select>
          </div>
        </div>

        <div className="card-body">
          {groups.length === 0 ? (
            <div className="empty">
              <div className="empty-icon">
                <Icon name="note" size={26} />
              </div>
              <strong>Belum ada catatan keuangan</strong>
              <p>Catat pengeluaran seperti bahan baku atau gaji agar laba bersih akurat.</p>
            </div>
          ) : (
            <div className="finance-groups">
              {groups.map(([key, rows]) => {
                const dayTotal = rows.reduce(
                  (sum, row) => sum + (row.type === 'income' ? row.amount : -row.amount),
                  0,
                );
                return (
                  <div className="finance-group" key={key}>
                    <div className="finance-group-head">
                      <span>{dateKeyToLabel(key)}</span>
                      <strong className={dayTotal < 0 ? 'text-amber' : 'text-green'}>
                        {dayTotal >= 0 ? '+' : ''}
                        {rupiah(dayTotal)}
                      </strong>
                    </div>
                    {rows.map((row) => (
                      <div className="finance-row" key={row.key}>
                        <span className={`finance-tag ${row.type} ${row.source === 'sale' ? 'sale' : ''}`}>
                          {row.source === 'sale'
                            ? 'PENJUALAN'
                            : row.type === 'income'
                              ? 'MASUK'
                              : 'KELUAR'}
                        </span>
                        <div className="finance-row-main">
                          <span>{row.note}</span>
                          <small>
                            {row.category}
                            {row.source === 'sale' ? ' • otomatis dari transaksi' : ''}
                          </small>
                        </div>
                        <strong className={row.type === 'income' ? 'text-green' : 'text-amber'}>
                          {row.type === 'income' ? '+' : '−'}
                          {rupiah(row.amount)}
                        </strong>
                        {row.source === 'manual' ? (
                          <button
                            className="icon-btn sm danger"
                            onClick={() => {
                              if (window.confirm(`Hapus catatan "${row.note}"?`)) deleteFinance(row.key);
                            }}
                            aria-label="Hapus catatan"
                          >
                            <Icon name="trash" size={13} />
                          </button>
                        ) : (
                          <span className="auto-sync" title="Mengikuti data transaksi">
                            <Icon name="refresh" size={12} />
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
