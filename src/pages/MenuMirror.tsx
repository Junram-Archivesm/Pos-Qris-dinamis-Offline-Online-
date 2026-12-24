import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../state/store';
import { availableStock, isBundle, isUnlimitedStock } from '../lib/catalog';
import { bundleSummary } from '../lib/catalog';
import { productDiscount, productPrice } from '../lib/productPricing';
import { rupiah } from '../lib/format';
import { useThemeColors } from '../lib/theme';
import { LiveClock } from '../components/LiveClock';
import { Icon } from '../components/Icons';
import type { Product } from '../types';

/**
 * Live mirror menu untuk pelanggan: daftar produk yang tersedia, harga, dan
 * banner promosi dari Pengaturan. Data mengikuti produk di perangkat kasir,
 * jadi stok habis langsung terlihat tanpa memuat ulang.
 */
export function MenuMirror() {
  const { settings, products } = useStore();
  useThemeColors(settings);
  const [category, setCategory] = useState('Semua');
  // Banner aktif: beberapa gambar baru, atau satu banner lama dari Pengaturan.
  const banners = useMemo(
    () =>
      settings.menuBanners?.length
        ? settings.menuBanners
        : settings.menuBanner
          ? [settings.menuBanner]
          : [],
    [settings.menuBanners, settings.menuBanner],
  );
  const [slide, setSlide] = useState(0);
  const swipeStart = useRef<number | null>(null);
  // Detail produk yang diketuk: kartu membesar halus dari titik ketukan.
  const [detailId, setDetailId] = useState<string | null>(null);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 0, y: 0 });
  const detail = useMemo(
    () => (detailId ? products.find((product) => product.id === detailId) ?? null : null),
    [detailId, products],
  );

  // Banner bergeser halus otomatis dengan jeda custom dari Pengaturan.
  useEffect(() => {
    if (banners.length < 2) return;
    const seconds = Math.min(30, Math.max(2, settings.menuBannerInterval || 6));
    const timer = window.setInterval(
      () => setSlide((value) => (value + 1) % banners.length),
      seconds * 1000,
    );
    return () => window.clearInterval(timer);
  }, [banners.length, settings.menuBannerInterval]);

  useEffect(() => {
    if (slide >= banners.length) setSlide(0);
  }, [banners.length, slide]);

  const openDetail = (product: Product, x?: number, y?: number) => {
    setZoomOrigin({
      x: x ?? window.innerWidth / 2,
      y: y ?? window.innerHeight / 2,
    });
    setDetailId(product.id);
  };

  // Saat detail terbuka: kunci gulir latar dan tutup dengan Escape.
  useEffect(() => {
    if (!detail) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDetailId(null);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [detail]);

  useEffect(() => {
    document.title = `Menu • ${settings.name}`;
    return () => {
      document.title = 'Kasir Pro Gen Z — Point of Sale';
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
        <section
          className={`menu-banner ${banners.length ? 'has-image' : ''} ${
            banners.length > 1 ? 'is-carousel' : ''
          }`}
          onTouchStart={(event) => {
            swipeStart.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            const start = swipeStart.current;
            swipeStart.current = null;
            if (start === null || banners.length < 2) return;
            const delta = (event.changedTouches[0]?.clientX ?? start) - start;
            if (Math.abs(delta) < 40) return;
            setSlide((value) => (value + (delta < 0 ? 1 : banners.length - 1)) % banners.length);
          }}
        >
          {banners.length ? (
            <div
              className="menu-banner-track"
              style={{ transform: `translate3d(-${slide * 100}%, 0, 0)` }}
            >
              {banners.map((src, index) => (
                <img
                  key={`${index}-${src.slice(-16)}`}
                  src={src}
                  alt={`Banner promosi ${index + 1}`}
                  draggable={false}
                />
              ))}
            </div>
          ) : (
            <div className="menu-banner-fallback">
              <span className="menu-banner-kicker">Promo</span>
              <strong>{settings.menuBannerCaption || 'Selamat datang — pilih menu favorit Anda.'}</strong>
            </div>
          )}
          {banners.length > 1 && (
            <div className="menu-banner-dots" role="tablist" aria-label="Pilih banner promosi">
              {banners.map((_, index) => (
                <button
                  key={index}
                  type="button"
                  role="tab"
                  aria-selected={index === slide}
                  aria-label={`Banner ${index + 1}`}
                  className={`menu-banner-dot ${index === slide ? 'active' : ''}`}
                  onClick={() => setSlide(index)}
                />
              ))}
            </div>
          )}
          {banners.length > 0 && settings.menuBannerCaption.trim() && (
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
            const openFromCard = (x?: number, y?: number) => openDetail(product, x, y);
            return (
              <article
                className={`menu-card ${soldOut ? 'out' : ''}`}
                key={product.id}
                role="button"
                tabIndex={0}
                aria-haspopup="dialog"
                aria-label={`Lihat detail ${product.name}`}
                onClick={(event) => openFromCard(event.clientX, event.clientY)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  const rect = event.currentTarget.getBoundingClientRect();
                  openFromCard(rect.left + rect.width / 2, rect.top + rect.height / 2);
                }}
              >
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

      {detail && (() => {
        const stock = availableStock(detail, products);
        const soldOut = Number.isFinite(stock) && stock <= 0;
        const discount = productDiscount(detail);
        const bundle = isBundle(detail) ? bundleSummary(detail, products) : '';
        const description = detail.description?.trim() || bundle || 'Belum ada deskripsi untuk produk ini.';
        return (
          <div
            className="menu-detail-overlay"
            role="presentation"
            onClick={() => setDetailId(null)}
            style={
              {
                '--menu-zoom-x': `${zoomOrigin.x}px`,
                '--menu-zoom-y': `${zoomOrigin.y}px`,
              } as CSSProperties
            }
          >
            <div
              className="menu-detail-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="menu-detail-title"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="menu-detail-close"
                onClick={() => setDetailId(null)}
                aria-label="Tutup detail produk"
              >
                <Icon name="close" size={18} />
              </button>
              <div className={`menu-detail-media ${detail.image ? 'has-image' : ''}`}>
                {detail.image ? (
                  <img src={detail.image} alt={detail.name} />
                ) : (
                  <span aria-hidden="true">{detail.emoji}</span>
                )}
              </div>
              <div className="menu-detail-info">
                <div className="menu-detail-top">
                  <span className="menu-detail-category">{detail.category}</span>
                  <span className={`badge ${soldOut ? 'badge-red' : 'badge-green'}`}>
                    {soldOut ? 'Habis' : isUnlimitedStock(detail) ? 'Digital' : 'Tersedia'}
                  </span>
                </div>
                <h2 id="menu-detail-title" className="menu-detail-title">
                  {detail.name}
                </h2>
                <div className="menu-detail-price">
                  {rupiah(productPrice(detail))}
                  {discount > 0 && <s>{rupiah(detail.price)}</s>}
                </div>
                <p className="menu-detail-desc">{description}</p>
                <dl className="menu-detail-meta">
                  <div>
                    <dt>Kategori</dt>
                    <dd>{detail.category}</dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd>
                      {soldOut
                        ? 'Stok habis'
                        : isUnlimitedStock(detail)
                          ? 'Produk digital'
                          : Number.isFinite(stock)
                            ? `Sisa ${stock}`
                            : 'Tersedia'}
                    </dd>
                  </div>
                  {detail.unit && (
                    <div>
                      <dt>Satuan</dt>
                      <dd>{detail.unit}</dd>
                    </div>
                  )}
                  {detail.sku && (
                    <div>
                      <dt>Kode</dt>
                      <dd>{detail.sku}</dd>
                    </div>
                  )}
                </dl>
                {bundle && <p className="menu-detail-bundle">Isi paket: {bundle}</p>}
              </div>
            </div>
          </div>
        );
      })()}

      <footer className="mirror-foot">
        {settings.address} • {settings.phone} — harga dapat berubah tanpa pemberitahuan.
      </footer>
    </div>
  );
}
