import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icons';
import { formatTimestamp } from '../lib/format';
import { useStore } from '../state/store';
import { useNow } from '../lib/storage';
import { fraudSignals } from '../lib/ideaInsights';
import {
  clearActivityLog,
  currentClientIp,
  describeDevice,
  getClientIp,
  getLastIpSeenAt,
  readActivityLog,
  useActivityLog,
  type ActivityEntry,
  type ActivityTone,
} from '../lib/activityLog';
import type { FocusRequest } from '../lib/focusTarget';

const PAGE_SIZE = 15;

const TONE_OPTIONS: { value: 'all' | ActivityTone; label: string }[] = [
  { value: 'all', label: 'Semua status' },
  { value: 'info', label: 'Info' },
  { value: 'success', label: 'Sukses' },
  { value: 'warn', label: 'Peringatan' },
];

const TONE_LABEL: Record<ActivityTone, string> = {
  info: 'Info',
  success: 'Sukses',
  warn: 'Peringatan',
};

export function ActivityLogPage({ focus }: { focus?: FocusRequest | null }) {
  const entries = useActivityLog();
  const { transactions } = useStore();
  const now = useNow(60000);
  const fraud = useMemo(() => fraudSignals(transactions, entries, now), [transactions, entries, now]);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [toneFilter, setToneFilter] = useState<'all' | ActivityTone>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [detail, setDetail] = useState<ActivityEntry | null>(null);
  const [ip, setIp] = useState(() => currentClientIp());
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const [device] = useState(() => describeDevice());
  const [highlightId, setHighlightId] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Log Aktivitas • Kasir Pro Gen Z';
  }, []);

  // Dibuka dari notifikasi live: buka detail aktivitas, tampilkan barisnya
  // (reset filter bila perlu), lalu sorot sebentar.
  useEffect(() => {
    if (focus?.kind !== 'activity') return undefined;
    const list = readActivityLog();
    const entry = list.find((item) => item.id === focus.id);
    if (!entry) return undefined;
    const index = list.findIndex((item) => item.id === focus.id);
    setSearch('');
    setActionFilter('all');
    setToneFilter('all');
    setLimit((value) => Math.max(PAGE_SIZE, index + 1, value));
    setDetail(entry);
    setHighlightId(entry.id);
    const scrollTimer = window.setTimeout(() => {
      document
        .querySelector(`[data-activity-id="${entry.id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 180);
    const clearTimer = window.setTimeout(() => setHighlightId(null), 5500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
    // Hanya bereaksi saat tautan notifikasi baru masuk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  // Ambil IP sekali saat halaman dibuka agar kartu IP langsung berisi data.
  useEffect(() => {
    let alive = true;
    void getClientIp().then((value) => {
      if (alive) setIp(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  const actionOptions = useMemo(
    () => [...new Set(entries.map((entry) => entry.action))].sort((a, b) => a.localeCompare(b, 'id')),
    [entries],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (toneFilter !== 'all' && entry.tone !== toneFilter) return false;
      if (!term) return true;
      return [entry.action, entry.detail, entry.actor, entry.ip, entry.device]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [entries, search, actionFilter, toneFilter]);

  // Setiap filter berubah, daftar kembali ke halaman pertama.
  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [search, actionFilter, toneFilter]);

  const visible = filtered.slice(0, limit);
  const remaining = filtered.length - visible.length;
  const hasFilter = Boolean(search.trim()) || actionFilter !== 'all' || toneFilter !== 'all';
  const lastSeen = getLastIpSeenAt();
  const lastSeenText = formatTimestamp(lastSeen);

  async function refreshIp() {
    setChecking(true);
    const value = await getClientIp(true);
    setIp(value);
    setChecking(false);
    setMessage('IP diperbarui.');
    window.setTimeout(() => setMessage(''), 2500);
  }

  function handleClear() {
    if (!window.confirm('Hapus semua log aktivitas? Tindakan ini tidak bisa dibatalkan.')) return;
    clearActivityLog();
    setMessage('Log aktivitas dihapus.');
    window.setTimeout(() => setMessage(''), 2500);
  }

  function resetFilters() {
    setSearch('');
    setActionFilter('all');
    setToneFilter('all');
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">IP perangkat ini</div>
            <div className="page-sub">Alamat IP publik dipakai untuk menandai setiap aktivitas di log</div>
          </div>
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => void refreshIp()} disabled={checking}>
            <Icon name="refresh" size={15} /> {checking ? 'Memeriksa…' : 'Periksa IP'}
          </button>
        </div>
        <div className="card-body activity-ip-card">
          <div className="activity-ip">
            <span className="activity-ip-label">IP publik</span>
            <strong className="mono">{ip}</strong>
          </div>
          <div className="activity-meta">
            <span>
              <Icon name="user" size={13} /> {device}
            </span>
            <span>
              <Icon name="clock" size={13} />{' '}
              {lastSeenText !== '—' ? `Diperiksa ${lastSeenText}` : 'Belum pernah diperiksa'}
            </span>
            <span>
              <Icon name="note" size={13} /> {entries.length} aktivitas tersimpan
            </span>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Deteksi Kecurangan Halus</div>
            <div className="page-sub">
              Sistem membaca transaksi dan log aktivitas, lalu menandai hal yang tidak wajar. Contohnya diskon
              sangat besar, hapus data berulang, atau piutang besar.
            </div>
          </div>
          <span className={`badge ${fraud.length ? 'badge-amber' : 'badge-green'}`}>
            {fraud.length ? `${fraud.length} tanda perlu dicek` : 'Tidak ada tanda'}
          </span>
        </div>
        <div className="card-body">
          <p className="field-note" style={{ marginTop: 0 }}>
            Cara pakai: periksa daftar tanda di bawah secara berkala. Tanda ini bukan tuduhan, hanya pengingat untuk
            dicek pemilik.
          </p>
          {fraud.length === 0 ? (
            <div className="alert alert-success">
              <Icon name="check" size={16} /> Tidak ada pola mencurigakan dari data saat ini.
            </div>
          ) : (
            <div className="idea-list">
              {fraud.map((signal) => (
                <div className={`idea-signal ${signal.tone}`} key={signal.id}>
                  <span className="idea-signal-icon">
                    <Icon name={signal.tone === 'warn' ? 'alert' : 'info'} size={16} />
                  </span>
                  <div>
                    <strong>{signal.title}</strong>
                    <span>{signal.detail}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Log Aktivitas</div>
            <div className="page-sub">
              Catatan login, transaksi, produk, stok, dan laporan. Aktivitas berstatus Peringatan otomatis masuk
              ke lonceng notifikasi.
            </div>
          </div>
          <div className="head-actions">
            <div className="search compact">
              <Icon name="search" size={15} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari aksi, pengguna, atau IP"
                aria-label="Cari log aktivitas"
              />
            </div>
            <button className="btn btn-sm btn-ghost" type="button" onClick={handleClear} disabled={!entries.length}>
              <Icon name="trash" size={15} /> Hapus log
            </button>
          </div>
        </div>
        <div className="card-body">
          {message && (
            <div className="alert alert-success">
              <Icon name="check" size={16} /> {message}
            </div>
          )}

          <div className="activity-filters">
            <label className="field compact-field">
              <span>Jenis aktivitas</span>
              <select value={actionFilter} onChange={(event) => setActionFilter(event.target.value)}>
                <option value="all">Semua aktivitas</option>
                {actionOptions.map((action) => (
                  <option key={action} value={action}>
                    {action}
                  </option>
                ))}
              </select>
            </label>
            <label className="field compact-field">
              <span>Status</span>
              <select
                value={toneFilter}
                onChange={(event) => setToneFilter(event.target.value as 'all' | ActivityTone)}
              >
                {TONE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="activity-filter-foot">
              <span className="badge badge-blue">
                {filtered.length} dari {entries.length} aktivitas
              </span>
              {hasFilter && (
                <button className="btn btn-sm btn-ghost" type="button" onClick={resetFilters}>
                  <Icon name="close" size={14} /> Reset filter
                </button>
              )}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="empty small">
              <div className="empty-icon">
                <Icon name="note" size={22} />
              </div>
              <strong>{entries.length ? 'Tidak ada log yang cocok' : 'Belum ada aktivitas'}</strong>
              <p>
                {entries.length
                  ? 'Ubah kata kunci atau reset filter untuk melihat log lain.'
                  : 'Aktivitas seperti login, transaksi, dan perubahan produk akan tercatat di sini.'}
              </p>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Waktu</th>
                      <th>Pengguna</th>
                      <th>Aktivitas</th>
                      <th>Detail</th>
                      <th>IP</th>
                      <th>Perangkat</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((entry) => (
                      <tr
                        key={entry.id}
                        data-activity-id={entry.id}
                        className={highlightId === entry.id ? 'activity-row-focus' : undefined}
                      >
                        <td className="mono activity-time">{formatTimestamp(entry.at)}</td>
                        <td>{entry.actor}</td>
                        <td>
                          <span className={`activity-tag ${entry.tone}`}>{entry.action}</span>
                        </td>
                        <td className="activity-detail">{entry.detail || '—'}</td>
                        <td className="mono">{entry.ip}</td>
                        <td className="activity-device">{entry.device}</td>
                        <td>
                          <button
                            className="btn btn-sm btn-ghost"
                            type="button"
                            onClick={() => setDetail(entry)}
                            aria-label={`Lihat detail ${entry.action}`}
                          >
                            <Icon name="eye" size={14} /> Detail
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="activity-more">
                <span className="muted">
                  Menampilkan {visible.length} dari {filtered.length} aktivitas
                </span>
                {remaining > 0 && (
                  <button
                    className="btn btn-sm btn-soft"
                    type="button"
                    onClick={() => setLimit((value) => value + PAGE_SIZE)}
                  >
                    <Icon name="refresh" size={14} /> Muat {Math.min(PAGE_SIZE, remaining)} aktivitas lagi
                    {remaining > PAGE_SIZE ? ` (sisa ${remaining})` : ''}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {detail && (
        <div className="overlay" onClick={() => setDetail(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="modal-title">Detail Aktivitas</div>
                <div className="modal-sub">{detail.action}</div>
              </div>
              <button className="icon-btn" onClick={() => setDetail(null)} aria-label="Tutup detail aktivitas">
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body">
              <dl className="activity-detail-grid">
                <dt>Waktu</dt>
                <dd className="mono">{formatTimestamp(detail.at)}</dd>
                <dt>Pengguna</dt>
                <dd>{detail.actor}</dd>
                <dt>Aktivitas</dt>
                <dd>
                  <span className={`activity-tag ${detail.tone}`}>{detail.action}</span>
                </dd>
                <dt>Status</dt>
                <dd>{TONE_LABEL[detail.tone]}</dd>
                <dt>Detail</dt>
                <dd>{detail.detail || '—'}</dd>
                <dt>IP</dt>
                <dd className="mono">{detail.ip}</dd>
                <dt>Perangkat</dt>
                <dd>{detail.device}</dd>
                <dt>ID log</dt>
                <dd className="mono activity-log-id">{detail.id}</dd>
              </dl>
              <button className="btn btn-ghost btn-block" type="button" onClick={() => setDetail(null)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
