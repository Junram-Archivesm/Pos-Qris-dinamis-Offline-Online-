import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { FinanceType } from '../types';
import { useStore } from '../state/store';
import { summarizeFinance } from '../lib/finance';
import { dateKeyToLabel, parseNumber, rupiah, todayKey } from '../lib/format';
import { Icon } from '../components/Icons';
import { ProfitSplit } from '../components/ProfitSplit';

type LedgerRow = {
  key: string;
  type: FinanceType;
  category: string;
  note: string;
  amount: number;
  date: string;
  source: 'sale' | 'manual';
};

export function FinancePage() {
  const {
    transactions,
    financeEntries,
    financeCategories,
    addFinance,
    addFinanceCategory,
    deleteFinanceCategory,
    deleteFinance,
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

  useEffect(() => {
    if (!categories.includes(category)) setCategory(categories[0] ?? 'Lainnya');
  }, [categories, category]);

  const summary = useMemo(() => summarizeFinance(transactions, financeEntries), [transactions, financeEntries]);
  const today = useMemo(
    () => summarizeFinance(transactions, financeEntries, (iso) => todayKey(iso) === todayKey()),
    [transactions, financeEntries],
  );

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
    addFinance({
      type,
      category,
      note: note.trim(),
      amount: value,
      date: new Date(`${date}T12:00:00`).toISOString(),
    });
    setNote('');
    setAmount('');
    setError('');
  }

  function createCategory() {
    addFinanceCategory(type, newCategory);
    setNewCategory('');
  }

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
