import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { availableStock, isBundle, isUnlimitedStock } from '../lib/catalog';
import { bundleSummary } from '../lib/catalog';
import { productDiscount, productPrice } from '../lib/productPricing';
import { rupiah } from '../lib/format';
import { useThemeColors } from '../lib/theme';
import { LiveClock } from '../components/LiveClock';
import { Icon } from '../components/Icons';

/**
 * Live mirror menu untuk pelanggan: daftar produk yang tersedia, harga, dan
 * banner promosi dari Pengaturan. Data mengikuti produk di perangkat kasir,
 * jadi stok habis langsung terlihat tanpa memuat ulang.
 */
export function MenuMirror() {
  const { settings, products } = useStore();
  useThemeColors(settings);
  const [category, setCategory] = useState('Semua');

  useEffect(() => {
    document.title = `Menu • ${settings.name}`;
    return () => {
      document.title = 'Kasir Pro — Point of Sale';
    };
  }, [settings.name]);

  const categories = useMemo(() => {
    const used = [...new Set(products.filter((product) => product.active).map((product) => product.category))];
    return ['Semua', ...used];
  }, [products]);

  const menu = useMemo(
    () =>
      products
        .filter((product) => product.active)
        .filter((product) => category === 'Semua' || product.category === category),
    [products, category],
  );

  return (
    <div className="menu-page">
      <header className="menu-head">
        <div className="mirror-brand">
          <div className="mirror-mark">{settings.name.charAt(0).toUpperCase()}</div>
          <div>
            <div className="mirror-store">{settings.name}</div>
            <div className="mirror-sub">{settings.tagline || 'Menu & harga hari ini'}</div>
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
        </div>
      </header>

      <main className="menu-body">
        <section className={`menu-banner ${settings.menuBanner ? 'has-image' : ''}`}>
          {settings.menuBanner ? (
            <img src={settings.menuBanner} alt="Banner promosi" />
          ) : (
            <div className="menu-banner-fallback">
              <span className="menu-banner-kicker">Promo</span>
              <strong>{settings.menuBannerCaption || 'Selamat datang — pilih menu favorit Anda.'}</strong>
            </div>
          )}
          {settings.menuBanner && settings.menuBannerCaption.trim() && (
            <div className="menu-banner-caption">{settings.menuBannerCaption}</div>
          )}
        </section>

        <div className="menu-categories">
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              className={`chip ${category === item ? 'active' : ''}`}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
          <span className="menu-count">{menu.length} menu</span>
        </div>

        <div className="menu-grid">
          {menu.map((product) => {
            const stock = availableStock(product, products);
            const soldOut = Number.isFinite(stock) && stock <= 0;
            const discount = productDiscount(product);
            return (
              <article className={`menu-card ${soldOut ? 'out' : ''}`} key={product.id}>
                <div className={`menu-thumb ${product.image ? 'has-image' : ''}`}>
                  {product.image ? <img src={product.image} alt={product.name} loading="lazy" /> : product.emoji}
                </div>
                <div className="menu-card-body">
                  <div className="menu-card-head">
                    <strong>{product.name}</strong>
                    <span className={`badge ${soldOut ? 'badge-red' : 'badge-green'}`}>
                      {soldOut ? 'Habis' : isUnlimitedStock(product) ? 'Digital' : 'Tersedia'}
                    </span>
                  </div>
                  {isBundle(product) && (
                    <p className="menu-card-note">{bundleSummary(product, products)}</p>
                  )}
                  <div className="menu-card-foot">
                    <span className="menu-price">
                      {rupiah(productPrice(product))}
                      {discount > 0 && <s>{rupiah(product.price)}</s>}
                    </span>
                    {product.digital ? null : soldOut ? (
                      <span className="menu-stock">Stok habis</span>
                    ) : Number.isFinite(stock) ? (
                      <span className="menu-stock">Sisa {stock}</span>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
          {menu.length === 0 && (
            <div className="empty span-full">
              <div className="empty-icon">
                <Icon name="box" size={26} />
              </div>
              <strong>Belum ada menu</strong>
              <p>Tambahkan produk aktif di halaman Produk.</p>
            </div>
          )}
        </div>
      </main>

      <footer className="mirror-foot">
        {settings.address} • {settings.phone} — harga dapat berubah tanpa pemberitahuan.
      </footer>
    </div>
  );
}
