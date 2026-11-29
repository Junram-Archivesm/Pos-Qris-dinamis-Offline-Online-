import { useEffect, useMemo } from 'react';
import { useStore } from '../state/store';
import { buildReportShare } from '../lib/reportShare';
import { formatDateTime, rupiah } from '../lib/format';
import { useNow } from '../lib/storage';
import { useThemeColors } from '../lib/theme';
import { LiveClock } from '../components/LiveClock';
import { Icon } from '../components/Icons';

/**
 * Live mirror laporan: tampilan khusus untuk dibagikan ke layar lain atau
 * pelanggan. Angka mengikuti transaksi di perangkat kasir dan diperbarui
 * otomatis tanpa memuat ulang.
 */
export function ReportMirror() {
  const { settings, transactions, products, financeEntries } = useStore();
  useThemeColors(settings);
  const now = useNow(15000);
  const report = useMemo(
    () => buildReportShare(transactions, products, financeEntries),
    [transactions, products, financeEntries],
  );

  useEffect(() => {
    document.title = `Laporan • ${settings.name}`;
    return () => {
      document.title = 'Kasir Pro — Point of Sale';
    };
  }, [settings.name]);

  const chartMax = Math.max(...report.days.map((day) => day.revenue), 1);

  return (
    <div className="report-page">
      <header className="menu-head">
        <div className="mirror-brand">
          <div className="mirror-mark">{settings.name.charAt(0).toUpperCase()}</div>
          <div>
            <div className="mirror-store">{settings.name}</div>
            <div className="mirror-sub">Live mirror laporan • diperbarui {formatDateTime(new Date(now).toISOString())}</div>
          </div>
        </div>
        <div className="menu-head-right">
          <span className="mirror-live">
            <span className="live-dot" /> LIVE
          </span>
          <span className="clock-chip">
            <Icon name="clock" size={14} />
            <LiveClock withZone />
          </span>
          <a className="btn btn-sm btn-ghost" href="#kasir">
            <Icon name="chart" size={14} /> Kasir
          </a>
        </div>
      </header>

      <main className="report-mirror-body">
        <div className="mirror-stat-grid">
          <div className="mirror-stat">
            <span>Omzet hari ini</span>
            <strong>{rupiah(report.todayRevenue)}</strong>
            <em>{report.todayCount} transaksi</em>
          </div>
          <div className="mirror-stat">
            <span>Laba kotor hari ini</span>
            <strong>{rupiah(report.todayProfit)}</strong>
            <em>Setelah harga modal</em>
          </div>
          <div className="mirror-stat">
            <span>Total transaksi</span>
            <strong>{report.count}</strong>
            <em>{report.items} item terjual</em>
          </div>
          <div className="mirror-stat">
            <span>Rata-rata / transaksi</span>
            <strong>{rupiah(report.avgTicket)}</strong>
            <em>Semua transaksi</em>
          </div>
          <div className="mirror-stat">
            <span>Laba bersih</span>
            <strong>{rupiah(report.netProfit)}</strong>
            <em>Setelah pengeluaran {rupiah(report.expense)}</em>
          </div>
        </div>

        <div className="report-mirror-grid">
          <section className="mirror-card">
            <div className="mirror-card-head">
              <strong>Tujuh hari terakhir</strong>
              <span className="mono">{rupiah(report.revenue)} total</span>
            </div>
            <div className="mirror-bars">
              {report.days.map((day) => (
                <div className="mirror-bar-col" key={day.key}>
                  <span className="mirror-bar-value">{day.revenue > 0 ? rupiah(day.revenue) : '—'}</span>
                  <div className="mirror-bar-track">
                    <div
                      className="mirror-bar-fill"
                      style={{ height: `${Math.max(3, (day.revenue / chartMax) * 100)}%` }}
                    />
                  </div>
                  <span className="mirror-bar-label">{day.label}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="mirror-card">
            <div className="mirror-card-head">
              <strong>Metode pembayaran</strong>
            </div>
            {report.payments.map((payment) => {
              const total = report.payments.reduce((sum, item) => sum + item.amount, 0) || 1;
              return (
                <div className="mirror-pay-row" key={payment.label}>
                  <div>
                    <span>{payment.label}</span>
                    <em>{payment.count} transaksi</em>
                  </div>
                  <strong>{rupiah(payment.amount)}</strong>
                  <div className="mirror-pay-bar">
                    <div style={{ width: `${(payment.amount / total) * 100}%` }} />
                  </div>
                </div>
              );
            })}
            <div className="mirror-pay-row">
              <div>
                <span>Diskon</span>
                <em>Semua transaksi</em>
              </div>
              <strong>{rupiah(report.discount)}</strong>
            </div>
            <div className="mirror-pay-row">
              <div>
                <span>Tip kasir</span>
                <em>Semua transaksi</em>
              </div>
              <strong>{rupiah(report.tip)}</strong>
            </div>
          </section>

          <section className="mirror-card">
            <div className="mirror-card-head">
              <strong>Produk terlaris</strong>
              <span>10 besar</span>
            </div>
            {report.top.length === 0 ? (
              <div className="empty small">Belum ada penjualan.</div>
            ) : (
              <ol className="mirror-rank">
                {report.top.map((product, index) => (
                  <li key={product.name}>
                    <span className="mirror-rank-no">{index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : index + 1}</span>
                    <span className="mirror-rank-name">{product.name}</span>
                    <span className="mirror-rank-qty mono">{product.qty}×</span>
                    <span className="mirror-rank-total mono">{rupiah(product.revenue)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="mirror-card">
            <div className="mirror-card-head">
              <strong>Perlu restok</strong>
            </div>
            {report.lowStock.length === 0 ? (
              <div className="empty small">Semua stok aman.</div>
            ) : (
              <div className="mirror-restock">
                {report.lowStock.map((product) => (
                  <div key={product.name}>
                    <span>{product.name}</span>
                    <span className={`badge ${product.stock === 0 ? 'badge-red' : 'badge-amber'}`}>
                      {product.stock} unit
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="mirror-foot">
        Laporan live dari kasir {settings.name} • {settings.phone}
      </footer>
    </div>
  );
}
