import { useEffect, useState, type CSSProperties } from 'react';
import { Icon, type IconName } from './Icons';

export type MobileNavItem = { key: string; label: string; icon: IconName };

/** Empat menu utama yang tampil langsung di bar bawah. */
const PRIMARY_KEYS = ['pos', 'orders', 'products', 'transactions'];
const MORE_KEY = 'more';

/**
 * Navigasi bawah khusus ponsel.
 *
 * Bar melayang dengan "notch" cair: bola gradien yang meluncur mulus ke tab
 * aktif dan memantul lembut saat pindah menu. Menu lain dibuka lewat lembar
 * "Lainnya" yang memuat semua halaman tersisa, bantuan, tutup kasir, dan keluar.
 */
export function MobileNav({
  page,
  items,
  cartCount,
  unpaidCount,
  cashier,
  todayCount,
  onNavigate,
  onCalc,
  onLan,
  onGuide,
  onCloseShift,
  onLogout,
}: {
  page: string;
  items: MobileNavItem[];
  cartCount: number;
  unpaidCount: number;
  cashier: string;
  todayCount: number;
  onNavigate: (key: string) => void;
  onCalc: () => void;
  onLan: () => void;
  onGuide: () => void;
  onCloseShift: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const primary = PRIMARY_KEYS.map((key) => items.find((item) => item.key === key)).filter(
    (item): item is MobileNavItem => Boolean(item),
  );
  const moreItems = items.filter((item) => !PRIMARY_KEYS.includes(item.key));
  const moreActive = !PRIMARY_KEYS.includes(page);
  const activeMore = moreItems.find((item) => item.key === page);
  const activeIndex = moreActive ? primary.length : Math.max(0, primary.findIndex((item) => item.key === page));
  const activeIcon: IconName = moreActive
    ? (activeMore?.icon ?? 'menu')
    : (primary[activeIndex]?.icon ?? 'menu');
  const tabs: MobileNavItem[] = [
    ...primary,
    { key: MORE_KEY, label: 'Lainnya', icon: moreActive ? activeIcon : 'menu' },
  ];

  useEffect(() => {
    setOpen(false);
  }, [page]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function pick(key: string) {
    setOpen(false);
    onNavigate(key);
  }

  return (
    <div className="mobile-nav">
      <div className="mnav-bar">
        <div className="mnav-inner">
          <span
            className="mnav-liquid"
            aria-hidden="true"
            style={{ '--mnav-i': activeIndex } as CSSProperties}
          >
            <span className="mnav-blob" key={activeIndex}>
              <svg viewBox="0 0 64 50" focusable="false">
                <defs>
                  <linearGradient id="mnavLiquidGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" className="mnav-stop-a" stopColor="var(--brand)" />
                    <stop offset="1" className="mnav-stop-b" stopColor="var(--brand-dark)" />
                  </linearGradient>
                </defs>
                <path
                  d="M32 1C20.4 1 11 10.4 11 22c0 7.2 3.6 13.5 9 17.3-4.5 1.7-9 4.7-12 10.7h48c-3-6-7.5-9-12-10.7 5.4-3.8 9-10.1 9-17.3C53 10.4 43.6 1 32 1Z"
                  fill="url(#mnavLiquidGrad)"
                />
                <ellipse
                  cx="24"
                  cy="14"
                  rx="10"
                  ry="4.6"
                  fill="rgba(255,255,255,0.3)"
                  transform="rotate(-24 24 14)"
                />
              </svg>
            </span>
            <span className="mnav-liquid-icon" key={`icon-${activeIndex}-${activeIcon}`}>
              <Icon name={activeIcon} size={21} />
            </span>
          </span>

          {tabs.map((tab, index) => {
            const active = index === activeIndex;
            const isMore = tab.key === MORE_KEY;
            return (
              <button
                key={tab.key}
                type="button"
                className={`mnav-tab${active ? ' active' : ''}`}
                onClick={() => (isMore ? setOpen(true) : pick(tab.key))}
                aria-label={tab.label}
                aria-current={active ? 'page' : undefined}
                aria-expanded={isMore ? open : undefined}
              >
                <span className="mnav-ic">
                  <Icon name={tab.icon} size={20} />
                </span>
                {tab.key === 'pos' && cartCount > 0 && (
                  <span className="mnav-dot">{cartCount > 99 ? '99+' : cartCount}</span>
                )}
                {isMore && unpaidCount > 0 && (
                  <span className="mnav-dot mnav-dot-amber">{unpaidCount > 9 ? '9+' : unpaidCount}</span>
                )}
                <span className="mnav-label">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {open && (
        <>
          <div className="mnav-scrim" onClick={() => setOpen(false)} />
          <div className="mnav-sheet" role="dialog" aria-modal="true" aria-label="Menu lainnya">
            <div className="mnav-sheet-head">
              <span className="mnav-sheet-grip" aria-hidden="true" />
              <div className="mnav-sheet-title">
                <strong>Menu Utama</strong>
                <small>
                  {cashier || 'Kasir'} • {todayCount} transaksi hari ini
                </small>
              </div>
              <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Tutup menu">
                <Icon name="close" size={18} />
              </button>
            </div>

            <div className="mnav-sheet-grid">
              {moreItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`mnav-sheet-item${page === item.key ? ' active' : ''}`}
                  onClick={() => pick(item.key)}
                  aria-current={page === item.key ? 'page' : undefined}
                >
                  <span className="mnav-sheet-ic">
                    <Icon name={item.icon} size={18} />
                  </span>
                  <span className="mnav-sheet-name">{item.label}</span>
                  {item.key === 'receivables' && unpaidCount > 0 && (
                    <span className="mnav-sheet-badge">{unpaidCount}</span>
                  )}
                </button>
              ))}
            </div>

            <div className="mnav-sheet-actions">
              <button
                type="button"
                className="mnav-chip"
                onClick={() => {
                  setOpen(false);
                  onCalc();
                }}
              >
                <Icon name="calculator" size={15} /> Kalkulator
              </button>
              <button
                type="button"
                className="mnav-chip"
                onClick={() => {
                  setOpen(false);
                  onLan();
                }}
              >
                <Icon name="qr" size={15} /> Multi-Perangkat
              </button>
              <button
                type="button"
                className="mnav-chip"
                onClick={() => {
                  setOpen(false);
                  onGuide();
                }}
              >
                <Icon name="book" size={15} /> Panduan
              </button>
            </div>

            <div className="mnav-sheet-foot">
              <button
                type="button"
                className="btn btn-sm btn-ghost mnav-sheet-shift"
                onClick={() => {
                  setOpen(false);
                  onCloseShift();
                }}
              >
                <Icon name="receipt" size={15} /> Tutup Kasir
              </button>
              <button type="button" className="btn btn-sm btn-ghost mnav-sheet-logout" onClick={onLogout}>
                <Icon name="logout" size={15} /> Keluar
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
