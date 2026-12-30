import { useEffect, useRef, useState } from 'react';
import { formatTimestamp, rupiah } from '../lib/format';
import { Icon } from './Icons';
import {
  checkBackend,
  collectLocalData,
  fetchServerAnalytics,
  getLastSync,
  isAutoBackupEnabled,
  pushBackendSnapshot,
  readBackendSnapshot,
  restoreLocalData,
  setAutoBackup,
  setLastSync,
  type BackendStatus,
  type ServerAnalytics,
} from '../lib/backend';

const AUTO_INTERVAL = 5 * 60 * 1000;

export function BackendCard() {
  const [status, setStatus] = useState<BackendStatus>('checking');
  const [lastSync, setLastSyncState] = useState<number | null>(() => getLastSync());
  const [serverRevision, setServerRevision] = useState<number | null>(null);
  const [serverSavedAt, setServerSavedAt] = useState<string>('');
  const [auto, setAuto] = useState(() => isAutoBackupEnabled());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [analytics, setAnalytics] = useState<ServerAnalytics | null>(null);
  const busyRef = useRef(false);

  async function detect(showMessage = false) {
    const online = await checkBackend();
    setStatus(online ? 'online' : 'offline');
    if (!online) {
      setServerRevision(null);
      setServerSavedAt('');
      if (showMessage) {
        setError('Server tidak terhubung. Jalankan "npm run lan" di komputer kasir, atau data tetap dipakai dari localStorage.');
        setMessage('');
      }
      return false;
    }
    const snapshot = await readBackendSnapshot();
    if (snapshot) {
      const saved = snapshot.hasState ? formatTimestamp(snapshot.updatedAt) : '';
      setServerRevision(snapshot.hasState ? snapshot.revision : null);
      setServerSavedAt(saved !== '—' ? saved : '');
    }
    const report = await fetchServerAnalytics(30);
    setAnalytics(report);
    if (showMessage) {
      setError('');
      setMessage(online ? 'Server terhubung.' : '');
    }
    return true;
  }

  async function backup(silent = false) {
    if (busyRef.current) return;
    busyRef.current = true;
    if (!silent) setBusy(true);
    try {
      const online = await detect();
      if (!online) {
        if (!silent) setError('Cadangan gagal: server tidak terhubung.');
        return;
      }
      const result = await pushBackendSnapshot(collectLocalData());
      if (!result) {
        if (!silent) setError('Cadangan gagal dikirim ke server.');
        return;
      }
      const now = Date.now();
      setLastSync(now);
      setLastSyncState(now);
      setError('');
      if (!silent) setMessage('Data perangkat berhasil dicadangkan ke server.');
      void detect();
    } finally {
      busyRef.current = false;
      if (!silent) setBusy(false);
    }
  }

  async function restore() {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const snapshot = await readBackendSnapshot();
      if (!snapshot?.state?.data) {
        setError('Belum ada cadangan di server.');
        return;
      }
      const ok = window.confirm(
        'Pulihkan data dari server? Data yang ada di perangkat ini akan diganti dengan cadangan terakhir.',
      );
      if (!ok) return;
      const count = restoreLocalData(snapshot.state.data);
      window.location.reload();
      setMessage(`${count} kelompok data dipulihkan. Memuat ulang…`);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void detect();
    const timer = window.setInterval(() => void detect(), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!auto) return;
    const timer = window.setInterval(() => void backup(true), AUTO_INTERVAL);
    return () => window.clearInterval(timer);
  }, [auto]);

  const online = status === 'online';
  const lastSyncText = formatTimestamp(lastSync);

  return (
    <section className="card backend-card">
      <div className="card-head">
        <div>
          <div className="card-title">Backend &amp; Sinkronisasi</div>
          <div className="page-sub">Online memakai server; offline tetap tersimpan di localStorage perangkat</div>
        </div>
        <span
          className={`badge ${
            status === 'online' ? 'badge-green' : status === 'checking' ? 'badge-gray' : 'badge-amber'
          }`}
        >
          {status === 'online' ? 'Online' : status === 'checking' ? 'Memeriksa…' : 'Offline'}
        </span>
      </div>
      <div className="card-body">
        <div className="backend-grid">
          <div className="backend-cell">
            <span>Server API</span>
            <strong>{online ? 'Terhubung' : 'Tidak terhubung'}</strong>
            <small>
              {online
                ? `Revisi cadangan ${serverRevision ?? 0}${serverSavedAt ? ` • ${serverSavedAt}` : ''}`
                : 'Jalankan npm run lan di komputer kasir'}
            </small>
          </div>
          <div className="backend-cell">
            <span>Cadangan terakhir dari perangkat ini</span>
            <strong>{lastSyncText !== '—' ? lastSyncText : 'Belum pernah'}</strong>
            <small>{auto ? 'Cadangan otomatis aktif (tiap 5 menit)' : 'Cadangan otomatis dimatikan'}</small>
          </div>
        </div>

        {online && analytics && analytics.source !== 'kosong' && (
          <div className="backend-grid backend-analytics">
            <div className="backend-cell">
              <span>Laporan 30 hari (dihitung server)</span>
              <strong>{rupiah(analytics.totals.revenue)}</strong>
              <small>
                Laba {rupiah(analytics.totals.profit)} • {analytics.totals.transactions} transaksi
              </small>
            </div>
            <div className="backend-cell">
              <span>Stok menipis</span>
              <strong>{analytics.lowStock.count} produk</strong>
              <small>
                {analytics.lowStock.items.slice(0, 3).map((item) => item.name).join(', ') ||
                  'Semua stok masih aman'}
              </small>
            </div>
            <div className="backend-cell">
              <span>Performa agregasi</span>
              <strong>{analytics.computeMs} ms</strong>
              <small>
                {analytics.cached ? 'Dipakai dari cache server' : 'Baru dihitung'} • sumber {analytics.source}
              </small>
            </div>
            <div className="backend-cell">
              <span>Produk terlaris 30 hari</span>
              <strong>{analytics.topProducts[0]?.name ?? '-'}</strong>
              <small>
                {analytics.topProducts[0]
                  ? `${analytics.topProducts[0].qty} terjual • ${rupiah(analytics.topProducts[0].revenue)}`
                  : 'Belum ada penjualan'}
              </small>
            </div>
          </div>
        )}

        <label className="backend-auto">
          <input
            type="checkbox"
            checked={auto}
            onChange={(event) => {
              setAuto(event.target.checked);
              setAutoBackup(event.target.checked);
            }}
          />
          Cadangkan otomatis saat online
        </label>

                  <div className="head-actions">
          <button className="btn btn-sm btn-primary motion-action motion-upload" onClick={() => void backup()} disabled={busy || !online}>
            <Icon name="upload" size={14} /> Cadangkan sekarang
          </button>
          <button className="btn btn-sm btn-ghost motion-action motion-download" onClick={() => void restore()} disabled={busy || !online || !serverRevision}>
            <Icon name="download" size={14} /> Pulihkan dari server
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => void detect(true)} disabled={busy}>
            <Icon name="refresh" size={14} /> Cek ulang
          </button>
        </div>

        {message && <div className="alert alert-success">{message}</div>}
        {error && <div className="alert alert-warn">{error}</div>}

        <p className="field-note">
          Saat offline, aplikasi memakai localStorage seperti biasa dan tidak ada data yang dikirim ke mana pun.
          Saat server tersedia, cadangan (produk, transaksi, keuangan, catatan, pengaturan) dikirim ke server lokal
          dan bisa dipulihkan di perangkat lain pada Wi-Fi yang sama. Perangkat yang terpairing lewat menu
          Multi-Perangkat juga mencerminkan perubahan data secara live, tanpa perlu menekan Pulihkan.
        </p>
      </div>
    </section>
  );
}
