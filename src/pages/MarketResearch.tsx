import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { rupiah } from '../lib/format';
import { Icon } from '../components/Icons';
import { PieChart, type PieSlice } from '../components/PieChart';
import { RadialChart } from '../components/RadialChart';
import { basketHeat } from '../lib/ideaInsights';

const COLORS = ['#1d4ed8', '#059669', '#f59e0b', '#7c3aed', '#0891b2', '#db2777', '#ef4444', '#65a30d'];

type Insight = { tone: 'good' | 'warn' | 'info'; title: string; body: string };

export function MarketResearchPage() {
  const { transactions, products, ratings, feedbacks, settings } = useStore();
  const [metric, setMetric] = useState<'units' | 'revenue'>('units');
  const [active, setActive] = useState(0);

  const categoryOf = useMemo(
    () => new Map(products.map((product) => [product.id, product.category])),
    [products],
  );

  const categories = useMemo(() => {
    const map = new Map<string, { units: number; revenue: number }>();
    transactions.forEach((tx) =>
      tx.items.forEach((item) => {
        const key = categoryOf.get(item.productId) || 'Lainnya';
        const current = map.get(key) ?? { units: 0, revenue: 0 };
        current.units += item.qty;
        current.revenue += item.qty * item.price;
        map.set(key, current);
      }),
    );
    return [...map.entries()]
      .map(([name, value]) => ({ name, ...value }))
      .sort((a, b) => b.units - a.units);
  }, [transactions, categoryOf]);

  const totalUnits = categories.reduce((sum, item) => sum + item.units, 0);
  const totalRevenue = categories.reduce((sum, item) => sum + item.revenue, 0);
  const metricOf = (item: { units: number; revenue: number }) => (metric === 'units' ? item.units : item.revenue);
  const metricTotal = metric === 'units' ? totalUnits : totalRevenue;

  const slices = useMemo<PieSlice[]>(
    () =>
      categories.map((item, index) => ({
        label: item.name,
        value: metricOf(item),
        color: COLORS[index % COLORS.length],
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categories, metric],
  );

  const activeIndex = slices.length ? Math.min(active, slices.length - 1) : 0;
  const activeItem = categories[activeIndex];
  const activePercent = activeItem && metricTotal > 0 ? (metricOf(activeItem) / metricTotal) * 100 : 0;

  const ratingAvg = ratings.length
    ? ratings.reduce((sum, rating) => sum + rating.stars, 0) / ratings.length
    : 0;

  const heat = useMemo(() => basketHeat(transactions, products), [transactions, products]);
  const maxPair = Math.max(1, ...heat.pairs.map((pair) => pair.count));
  const maxHeat = Math.max(1, ...heat.heat.map((item) => item.qty));

  const insights = useMemo<Insight[]>(() => {
    const list: Insight[] = [];
    if (!categories.length) return list;
    const share = (value: number) => (metricTotal > 0 ? (value / metricTotal) * 100 : 0);
    const top = categories[0];
    const topShare = share(metricOf(top));
    list.push({
      tone: 'good',
      title: `Fokus produksi: ${top.name}`,
      body: `${top.name} menyumbang ${topShare.toFixed(1)}% dari total ${metric === 'units' ? `${totalUnits} unit` : rupiah(totalRevenue)}. Pertahankan konsistensi resep, porsi, dan kualitas bahan agar pelanggan setia kembali.`,
    });
    if (categories.length > 1) {
      const low = categories[categories.length - 1];
      list.push({
        tone: 'warn',
        title: `Evaluasi: ${low.name}`,
        body: `${low.name} hanya ${share(metricOf(low)).toFixed(1)}%. Uji varian rasa/ukuran, tinjau harga, atau kurangi jumlah produksi agar tidak banyak sisa.`,
      });
    }
    if (topShare >= 60) {
      list.push({
        tone: 'info',
        title: 'Risiko ketergantungan satu kategori',
        body: `${topShare.toFixed(0)}% penjualan bertumpu pada ${top.name}. Tambah variasi menu unggulan lain agar produksi tidak berisiko saat tren berubah.`,
      });
    }
    if (ratings.length) {
      list.push({
        tone: ratingAvg >= 4 ? 'good' : 'warn',
        title: `Kualitas layanan ${ratingAvg.toFixed(1)}/5`,
        body:
          ratingAvg >= 4
            ? `Dari ${ratings.length} penilaian, pelanggan puas. Pertahankan standar penyajian dan kecepatan layanan.`
            : `Rata-rata ${ratingAvg.toFixed(1)}/5 dari ${ratings.length} penilaian. Tinjau keluhan pelanggan dan tingkatkan konsistensi kualitas produk.`,
      });
    }
    if (feedbacks.length) {
      list.push({
        tone: 'info',
        title: `${feedbacks.length} saran & masukan pelanggan`,
        body: 'Baca masukan terbaru di bagian Saran & Masukan pada halaman Laporan, lalu jadikan acuan perbaikan produksi.',
      });
    }
    return list.slice(0, 4);
  }, [categories, metricTotal, metric, totalUnits, totalRevenue, ratings, ratingAvg, feedbacks.length]);

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Unit terjual</div>
            <div className="stat-value">{totalUnits}</div>
            <div className="stat-foot">{categories.length} kategori produk</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Omzet dari penjualan</div>
            <div className="stat-value">{rupiah(totalRevenue)}</div>
            <div className="stat-foot">Basis data transaksi kasir</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Kategori teratas</div>
            <div className="stat-value">{categories[0]?.name ?? '—'}</div>
            <div className="stat-foot">
              {categories[0] && metricTotal > 0
                ? `${((metricOf(categories[0]) / metricTotal) * 100).toFixed(1)}% dari penjualan`
                : 'Belum ada penjualan'}
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Rating pelayanan</div>
            <div className="stat-value">{ratings.length ? ratingAvg.toFixed(1) : '—'}</div>
            <div className="stat-foot">{feedbacks.length} saran & masukan masuk</div>
          </div>
        </div>
      </div>

      <div className="two-col research-grid">
        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Diagram Lingkaran Penjualan</div>
              <div className="page-sub">Komposisi penjualan per kategori dalam persen</div>
            </div>
            <div className="metric-toggle">
              <button className={metric === 'units' ? 'active' : ''} onClick={() => setMetric('units')}>
                Unit
              </button>
              <button className={metric === 'revenue' ? 'active' : ''} onClick={() => setMetric('revenue')}>
                Omzet
              </button>
            </div>
          </div>
          <div className="card-body">
            {metricTotal === 0 ? (
              <div className="empty small">
                Belum ada data penjualan. Riset pasar akan terisi otomatis setelah ada transaksi di kasir.
              </div>
            ) : (
              <div className="research-pie">
                <div className="pie-figure">
                  <PieChart
                    slices={slices}
                    activeIndex={activeIndex}
                    onActiveChange={setActive}
                    animate={settings.animationsEnabled}
                    title="Diagram Lingkaran Penjualan"
                    format={(value) =>
                      metric === 'units' ? `${Math.round(value)} unit` : rupiah(value)
                    }
                  />
                  <div className="pie-readout">
                    <strong className="mono">{activePercent.toFixed(1)}%</strong>
                    <span>{activeItem?.name ?? '—'}</span>
                    <small>
                      Total {metric === 'units' ? `${totalUnits} unit` : rupiah(totalRevenue)}
                    </small>
                  </div>
                </div>
                <div className="pie-legend">
                  {categories.map((item, index) => {
                    const percent = metricTotal > 0 ? (metricOf(item) / metricTotal) * 100 : 0;
                    return (
                      <div
                        className={`pie-legend-row${index === activeIndex ? ' active' : ''}`}
                        key={item.name}
                        role="button"
                        tabIndex={0}
                        aria-pressed={index === activeIndex}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => setActive(index)}
                        onFocus={() => setActive(index)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setActive(index);
                          }
                        }}
                      >
                        <span className="dot" style={{ background: COLORS[index % COLORS.length] }} />
                        <span className="pie-legend-name">{item.name}</span>
                        <span className="pie-legend-bar">
                          <span
                            style={{
                              width: `${percent}%`,
                              background: COLORS[index % COLORS.length],
                            }}
                          />
                        </span>
                        <strong className="mono">{percent.toFixed(1)}%</strong>
                        <small>
                          {item.units} unit • {rupiah(item.revenue)}
                        </small>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">Saran Peningkatan Kualitas Produksi</div>
              <div className="page-sub">Rekomendasi otomatis dari data penjualan & penilaian</div>
            </div>
          </div>
          <div className="card-body">
            <div className="insight-list">
              {insights.length === 0 ? (
                <div className="empty small">
                  Belum ada data untuk dianalisis. Selesaikan beberapa transaksi terlebih dahulu.
                </div>
              ) : (
                insights.map((insight) => (
                  <div className={`insight-row ${insight.tone}`} key={insight.title}>
                    <span className="insight-icon">
                      <Icon name={insight.tone === 'good' ? 'check' : insight.tone === 'warn' ? 'alert' : 'info'} size={15} />
                    </span>
                    <div>
                      <strong>{insight.title}</strong>
                      <p>{insight.body}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Peta Panas Toko</div>
            <div className="page-sub">
              Produk yang paling sering dibeli dan pasangan produk yang sering dibeli bersamaan.
            </div>
          </div>
          <span className="badge badge-blue">Lokal • tanpa API key</span>
        </div>
        <div className="card-body">
          <p className="field-note" style={{ marginTop: 0 }}>
            Cara pakai: taruh produk berbatang panjang di dekat kasir atau rak depan. Pasangan yang sering muncul
            cocok dijadikan paket bundling atau promo.
          </p>
          {!heat.hasData ? (
            <div className="empty small">Belum ada transaksi untuk dihitung.</div>
          ) : (
            <div className="idea-grid-2">
              <div>
                <div className="idea-subtitle">Produk paling laku</div>
                <div className="idea-list">
                  {heat.heat.map((item) => (
                    <div className="idea-heat-row" key={item.id}>
                      <span className="idea-emoji">{item.emoji}</span>
                      <div className="idea-row-main">
                        <div className="idea-heat-head">
                          <strong>{item.name}</strong>
                          <span className="muted">{item.qty} terjual</span>
                        </div>
                        <div className="idea-bar-track idea-bar-wide">
                          <div className="idea-bar-fill" style={{ width: `${(item.qty / maxHeat) * 100}%` }} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="idea-subtitle">Sering dibeli bersama</div>
                {heat.pairs.length === 0 ? (
                  <div className="empty small">Belum ada transaksi dengan lebih dari satu produk.</div>
                ) : (
                  <div className="idea-list">
                    {heat.pairs.map((pair) => (
                      <div className="idea-bar-row" key={pair.key}>
                        <div className="idea-heat-head">
                          <strong>
                            {pair.a} + {pair.b}
                          </strong>
                          <span className="badge badge-blue">{pair.count}×</span>
                        </div>
                        <div className="idea-bar-track idea-bar-wide">
                          <div className="idea-bar-fill warm" style={{ width: `${(pair.count / maxPair) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Diagram Radial Penjualan</div>
            <div className="page-sub">
              Satu cincin per kategori • cincin terluar adalah kategori terbesar
            </div>
          </div>
          <div className="metric-toggle">
            <button className={metric === 'units' ? 'active' : ''} onClick={() => setMetric('units')}>
              Unit
            </button>
            <button className={metric === 'revenue' ? 'active' : ''} onClick={() => setMetric('revenue')}>
              Omzet
            </button>
          </div>
        </div>
        <div className="card-body">
          {metricTotal === 0 ? (
            <div className="empty small">
              Belum ada data penjualan. Diagram radial terisi otomatis setelah ada transaksi di kasir.
            </div>
          ) : (
            <div className="radial-wrap">
              <RadialChart
                slices={slices}
                activeIndex={activeIndex}
                onActiveChange={setActive}
                animate={settings.animationsEnabled}
                title="Diagram Radial Penjualan"
                format={(value) =>
                  metric === 'units' ? `${Math.round(value)} unit` : rupiah(value)
                }
              />
              <div className="radial-legend">
                {categories.map((item, index) => {
                  const percent = metricTotal > 0 ? (metricOf(item) / metricTotal) * 100 : 0;
                  return (
                    <button
                      type="button"
                      className={`radial-legend-row${index === activeIndex ? ' active' : ''}`}
                      key={item.name}
                      aria-pressed={index === activeIndex}
                      onMouseEnter={() => setActive(index)}
                      onFocus={() => setActive(index)}
                      onClick={() => setActive(index)}
                    >
                      <span className="dot" style={{ background: COLORS[index % COLORS.length] }} />
                      <span className="radial-legend-name">{item.name}</span>
                      <strong className="mono">{percent.toFixed(1)}%</strong>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Rincian per Kategori</div>
            <div className="page-sub">Persentase dihitung dari {metric === 'units' ? 'unit terjual' : 'omzet'}</div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Kategori</th>
                <th className="num">Unit</th>
                <th className="num">Omzet</th>
                <th className="num">Porsi</th>
                <th>Kontribusi</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((item, index) => {
                const percent = metricTotal > 0 ? (metricOf(item) / metricTotal) * 100 : 0;
                return (
                  <tr key={item.name}>
                    <td>
                      <span className="pie-cat">
                        <span className="dot" style={{ background: COLORS[index % COLORS.length] }} />
                        {item.name}
                      </span>
                    </td>
                    <td className="num mono">{item.units}</td>
                    <td className="num mono">{rupiah(item.revenue)}</td>
                    <td className="num mono">{percent.toFixed(1)}%</td>
                    <td>
                      <div className="pie-legend-bar wide">
                        <span style={{ width: `${percent}%`, background: COLORS[index % COLORS.length] }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {categories.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <div className="empty small">Belum ada data penjualan per kategori.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
