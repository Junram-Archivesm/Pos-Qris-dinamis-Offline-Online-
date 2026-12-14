import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icons';
import { formatDateTime } from '../lib/format';
import {
  clearActivityLog,
  currentClientIp,
  describeDevice,
  getClientIp,
  getLastIpSeenAt,
  useActivityLog,
} from '../lib/activityLog';

export function ActivityLogPage() {
  const entries = useActivityLog();
  const [search, setSearch] = useState('');
  const [ip, setIp] = useState(() => currentClientIp());
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const [device] = useState(() => describeDevice());

  useEffect(() => {
    document.title = 'Log Aktivitas • Kasir Pro Gen Z';
  }, []);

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

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return entries;
    return entries.filter((entry) =>
      [entry.action, entry.detail, entry.actor, entry.ip, entry.device]
        .join(' ')
        .toLowerCase()
        .includes(term),
    );
  }, [entries, search]);

  const lastSeen = getLastIpSeenAt();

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
              {lastSeen ? `Diperiksa ${formatDateTime(new Date(lastSeen).toISOString())}` : 'Belum pernah diperiksa'}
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
            <div className="card-title">Log Aktivitas</div>
            <div className="page-sub">Catatan login, transaksi, produk, stok, dan laporan</div>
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
          {filtered.length === 0 ? (
            <div className="empty small">
              <div className="empty-icon">
                <Icon name="note" size={22} />
              </div>
              <strong>{entries.length ? 'Tidak ada log yang cocok' : 'Belum ada aktivitas'}</strong>
              <p>
                {entries.length
                  ? 'Coba kata kunci lain.'
                  : 'Aktivitas seperti login, transaksi, dan perubahan produk akan tercatat di sini.'}
              </p>
            </div>
          ) : (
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
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((entry) => (
                    <tr key={entry.id}>
                      <td className="mono activity-time">{formatDateTime(new Date(entry.at).toISOString())}</td>
                      <td>{entry.actor}</td>
                      <td>
                        <span className={`activity-tag ${entry.tone}`}>{entry.action}</span>
                      </td>
                      <td className="activity-detail">{entry.detail || '—'}</td>
                      <td className="mono">{entry.ip}</td>
                      <td className="activity-device">{entry.device}</td>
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
