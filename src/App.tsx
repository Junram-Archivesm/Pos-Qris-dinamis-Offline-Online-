import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from './state/store';
import { PosPage } from './pages/Pos';
import { CustomerMirror } from './pages/CustomerMirror';
import { KitchenMirror } from './pages/KitchenMirror';
import { LiveClock } from './components/LiveClock';
import { Icon, SidebarToggleIcon, type IconName } from './components/Icons';
import { GuideModal } from './components/GuideModal';
import { Chart3DProvider } from './components/ChartZoom';
import { CalculatorModal } from './components/CalculatorModal';
import { CloseShiftModal } from './components/CloseShiftModal';
import { FullscreenStatus } from './components/FullscreenStatus';
import { BatteryAlert } from './components/BatteryAlert';
import { MobileNav } from './components/MobileNav';
import { MotivationOverlay } from './components/MotivationOverlay';
import { LanPanel } from './components/LanPanel';
import { PlanAlerts } from './components/PlanAlerts';
import { DriveAutoBackup } from './components/DriveAutoBackup';
import { ExpiryAlerts } from './components/ExpiryAlerts';
import { ToastCenter } from './components/ToastCenter';
import { OrderNotifier } from './components/OrderNotifier';
import { ChatFloat } from './components/ChatFloat';
import { AssistiveTouch } from './components/AssistiveTouch';
import { notifyEvent } from './lib/notify';
import { DEFAULT_QRIS_LOGO } from './lib/qrRender';
import { getClientIp } from './lib/activityLog';
import { readActiveShift } from './lib/shift';
import {
  enterFullscreen,
  exitFullscreen,
  hasOpenChildWindow,
  isFullscreenActive,
  isStandaloneDisplay,
} from './lib/fullscreen';
import { PAYROLL_PERIOD_LABEL, payrollIsDue, payrollMessage } from './lib/payroll';
import { readPairToken } from './lib/lan';
import { useHashView } from './lib/hashRoute';
import { useDeviceSync } from './lib/useDeviceSync';
import { useThemeColors } from './lib/theme';
import { formatDateOnly, rupiah, todayKey } from './lib/format';
import { LoginScreen } from './components/LoginScreen';
import { PinScreen } from './components/PinScreen';
import { OpenShiftScreen } from './components/OpenShiftScreen';
import { useAuth } from './lib/useAuth';
import { initAuth, signOut } from './lib/auth';
import { ensurePin } from './lib/pin';
import { transactionProfit } from './lib/finance';
import { announce, configureVoice } from './lib/voice';

// Halaman selain Kasir dimuat sesuai kebutuhan supaya bundle awal lebih kecil.
const ProductsPage = lazy(() => import('./pages/Products').then((module) => ({ default: module.ProductsPage })));
const TransactionsPage = lazy(() =>
  import('./pages/Transactions').then((module) => ({ default: module.TransactionsPage })),
);
const FinancePage = lazy(() => import('./pages/Finance').then((module) => ({ default: module.FinancePage })));
const NotesPage = lazy(() => import('./pages/Notes').then((module) => ({ default: module.NotesPage })));
const ReportsPage = lazy(() => import('./pages/Reports').then((module) => ({ default: module.ReportsPage })));
const MarketResearchPage = lazy(() =>
  import('./pages/MarketResearch').then((module) => ({ default: module.MarketResearchPage })),
);
const SettingsPage = lazy(() => import('./pages/Settings').then((module) => ({ default: module.SettingsPage })));
const OrdersPage = lazy(() => import('./pages/Orders').then((module) => ({ default: module.OrdersPage })));
const LaundryPage = lazy(() => import('./pages/Laundry').then((module) => ({ default: module.LaundryPage })));
const RentalPage = lazy(() => import('./pages/Rental').then((module) => ({ default: module.RentalPage })));
const SupplierPage = lazy(() => import('./pages/Supplier').then((module) => ({ default: module.SupplierPage })));
const ReceivablesPage = lazy(() =>
  import('./pages/Receivables').then((module) => ({ default: module.ReceivablesPage })),
);
const ShiftRecapPage = lazy(() =>
  import('./pages/ShiftRecap').then((module) => ({ default: module.ShiftRecapPage })),
);
const ActivityLogPage = lazy(() =>
  import('./pages/ActivityLog').then((module) => ({ default: module.ActivityLogPage })),
);
const MenuMirrorPage = lazy(() =>
  import('./pages/MenuMirror').then((module) => ({ default: module.MenuMirror })),
);
const ReportMirrorPage = lazy(() =>
  import('./pages/ReportMirror').then((module) => ({ default: module.ReportMirror })),
);
type PageKey =
  | 'pos'
  | 'orders'
  | 'laundry'
  | 'rental'
  | 'supplier'
  | 'receivables'
  | 'products'
  | 'transactions'
  | 'finance'
  | 'notes'
  | 'reports'
  | 'research'
  | 'shift'
  | 'activity'
  | 'settings';

const NAV: { key: PageKey; label: string; icon: IconName; title: string; sub: string }[] = [
  { key: 'pos', label: 'Kasir', icon: 'pos', title: 'Kasir', sub: 'Proses transaksi tunai & QRIS' },
  { key: 'orders', label: 'Pesanan', icon: 'clock', title: 'Pesanan', sub: 'Antrean, status dapur, split bill & pesanan online' },
  { key: 'laundry', label: 'Laundry', icon: 'laundry', title: 'Laundry', sub: 'Alur status cucian & template pesan WhatsApp siap diambil' },
  { key: 'rental', label: 'Rental', icon: 'rental', title: 'Rental & Penginapan', sub: 'Papan sesi PS/billiard & kamar hotel/homestay' },
  { key: 'supplier', label: 'Supplier', icon: 'box', title: 'Supplier', sub: 'Data supplier / pemasok barang & produk tertaut' },
  { key: 'receivables', label: 'Piutang', icon: 'cash', title: 'Piutang', sub: 'Pesanan bayar nanti & pelunasan' },
  { key: 'products', label: 'Produk', icon: 'box', title: 'Produk', sub: 'Katalog, barcode, bundling, produk digital' },
  { key: 'transactions', label: 'Transaksi', icon: 'receipt', title: 'Transaksi', sub: 'Riwayat pembayaran dan struk' },
  { key: 'finance', label: 'Keuangan', icon: 'wallet', title: 'Keuangan', sub: 'Buku kas, pemasukan & pengeluaran' },
  { key: 'shift', label: 'Rekap Shift', icon: 'calendar', title: 'Rekap Shift', sub: 'Ringkasan shift aktif dan riwayat tutup kasir' },
  { key: 'notes', label: 'Catatan', icon: 'note', title: 'Catatan', sub: 'Catatan toko dengan dikte suara' },
  { key: 'reports', label: 'Laporan', icon: 'chart', title: 'Laporan', sub: 'Untung/rugi, pemantauan real-time' },
  { key: 'research', label: 'Riset Pasar', icon: 'trendUp', title: 'Riset Pasar', sub: 'Diagram lingkaran penjualan & saran kualitas produksi' },
  { key: 'activity', label: 'Log Aktivitas', icon: 'activity', title: 'Log Aktivitas', sub: 'Riwayat aktivitas kasir lengkap dengan alamat IP perangkat' },
  { key: 'settings', label: 'Pengaturan', icon: 'settings', title: 'Pengaturan', sub: 'Profil toko dan pembayaran QRIS' },
];

const GUIDE_KEY = 'kasir.guideSeen.v1';
const THEME_KEY = 'kasir.theme.v1';
const SIDEBAR_KEY = 'kasir.sidebarRail.v1';

/** UA perangkat ponsel/tablet; desktop dan mode "situs desktop" tidak cocok. */
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|IEMobile|Opera Mini|BlackBerry/i;

/**
 * Bar bawah hanya untuk perangkat ponsel yang layarnya sempit. Browser desktop
 * selalu memakai sidebar walau jendelanya ≤1080px, dan mode "situs desktop"
 * di browser ponsel memakai UA desktop sehingga juga mendapat sidebar.
 */
function detectMobileShell(): boolean {
  if (typeof window === 'undefined') return false;
  if (!window.matchMedia('(max-width: 1080px)').matches) return false;
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent || '';
  return MOBILE_UA.test(ua);
}

type Theme = 'light' | 'dark';

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    /* ignore storage errors */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function Shell({ onExitCashier }: { onExitCashier: () => void }) {
  useDeviceSync();
  const [page, setPage] = useState<PageKey>('pos');
  const [navOpen, setNavOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcTab, setCalcTab] = useState<'calc' | 'fast'>('calc');
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [motivationOpen, setMotivationOpen] = useState(false);
  const [lanOpen, setLanOpen] = useState(() => Boolean(readPairToken()));
  const [theme, setTheme] = useState<Theme>(initialTheme);
  // Bentuk bawaan sidebar adalah rel ikon ramping seperti referensi; "0" berarti
  // pengguna sengaja memperluasnya ke sidebar berlabel.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [guideOpen, setGuideOpen] = useState(() => {
    try {
      return localStorage.getItem(GUIDE_KEY) !== '1';
    } catch {
      return true;
    }
  });
  // Di ponsel sidebar adalah drawer: status buka/tutupnya navOpen, bukan collapsed.
  const [isMobile, setIsMobile] = useState(() => detectMobileShell());
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1080px)');
    const onChange = () => setIsMobile(detectMobileShell());
    mq.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('resize', onChange);
    };
  }, []);
  // CSS memakai atribut ini supaya browser desktop (termasuk jendela sempit
  // atau mode "situs desktop") tetap memakai sidebar, bukan bar bawah.
  useLayoutEffect(() => {
    document.documentElement.dataset.layout = isMobile ? 'mobile' : 'desktop';
  }, [isMobile]);
  const navExpanded = isMobile ? navOpen : !collapsed;
  // Di ponsel drawer selalu berlabel; kelas ciut hanya berlaku di desktop.
  const compact = !isMobile && collapsed;
  const { settings, cart, totals, transactions, products, financeEntries, notes, payrolls } = useStore();
  // Menu Laundry & Rental hanya tampil saat modenya dinyalakan di Pengaturan.
  const navItems = NAV.filter(
    (item) =>
      (item.key !== 'laundry' || settings.laundryEnabled) &&
      (item.key !== 'rental' || settings.rentalEnabled),
  );
  useEffect(() => {
    if (!settings.laundryEnabled && page === 'laundry') setPage('pos');
    if (!settings.rentalEnabled && page === 'rental') setPage('pos');
  }, [settings.laundryEnabled, settings.rentalEnabled, page]);
  // Liquid rail: indikator yang mengalir mengikuti menu aktif di sidebar.
  const navRef = useRef<HTMLElement | null>(null);
  const [rail, setRail] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const sync = () => {
      const active = nav.querySelector<HTMLElement>('.nav-btn.active');
      setRail(active ? { top: active.offsetTop, height: active.offsetHeight } : null);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(nav);
    window.addEventListener('resize', sync);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, [page, compact, navOpen]);
  const { username } = useAuth();
  useThemeColors(settings);

  // Simpan IP publik lebih awal supaya log aktivitas langsung berisi IP.
  useEffect(() => {
    void getClientIp();
  }, []);

  // Semua notifikasi suara memakai pengaturan terbaru dari Pengaturan.
  useEffect(() => {
    configureVoice(settings.voiceEnabled, settings.voiceEngine);
  }, [settings.voiceEnabled, settings.voiceEngine]);

  // Pengingat gaji: toast bermaskot berisi tanggal & kategori gaji, muncul sekali
  // per gaji per hari selama tanggal gajian sudah tiba dan belum dibayar.
  const payrollNotified = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!settings.payrollReminderEnabled) return;
    const day = todayKey();
    payrolls
      .filter((item) => payrollIsDue(item, day) && !payrollNotified.current.has(`${item.id}:${day}`))
      .forEach((item) => {
        payrollNotified.current.add(`${item.id}:${day}`);
        notifyEvent({
          title: `Waktunya gaji ${PAYROLL_PERIOD_LABEL[item.period].toLowerCase()} 🤑`,
          message: payrollMessage(settings.payrollReminderMessage, item),
          tone: 'success',
          motion: 'happy',
          tag: `gaji-${item.id}`,
          actionLabel: 'Buka Keuangan',
          onAction: () => go('finance'),
        });
      });
  }, [payrolls, settings.payrollReminderEnabled, settings.payrollReminderMessage]);

  /** Ringkasan yang dibacakan saat sebuah halaman dibuka. */
  function pageAnnouncement(): string {
    const day = todayKey();
    const todayTx = transactions.filter((tx) => todayKey(tx.createdAt) === day);
    switch (page) {
      case 'orders':
        return `Pesanan. ${transactions.length} transaksi tercatat, ${todayTx.length} di antaranya hari ini.`;
      case 'laundry': {
        const readyCount = transactions.filter((tx) => tx.laundryStatus === 'ready').length;
        return `Laundry. ${readyCount} cucian siap diambil.`;
      }
      case 'rental':
        return 'Rental dan penginapan. Papan sesi dan kamar aktif.';
      case 'supplier':
        return 'Supplier. Data pemasok barang dan produk tertaut.';
      case 'receivables':
        return `Piutang. ${transactions.filter((tx) => tx.paymentStatus === 'unpaid').length} pesanan belum lunas.`;
      case 'products':
        return `Produk. ${products.length} produk di katalog, ${products.filter((item) => item.active).length} aktif.`;
      case 'transactions':
        return `Transaksi. ${transactions.length} transaksi tersimpan.`;
      case 'finance':
        return `Keuangan. ${financeEntries.length} catatan pemasukan dan pengeluaran.`;
      case 'notes':
        return `Catatan. ${notes.length} catatan tersimpan.`;
      case 'reports': {
        const revenue = todayTx.reduce((sum, tx) => sum + tx.total, 0);
        const profit = todayTx.reduce((sum, tx) => sum + transactionProfit(tx), 0);
        return `Laporan. ${todayTx.length} transaksi hari ini, omzet ${rupiah(revenue)}, laba kotor ${rupiah(profit)}.`;
      }
      case 'shift':
        return `Rekap shift. ${todayTx.length} transaksi sejak shift dimulai.`;
      case 'research':
        return `Riset pasar. ${transactions.length} transaksi dianalisis untuk saran produksi.`;
      case 'activity':
        return 'Log aktivitas. Riwayat aktivitas kasir dan alamat IP perangkat.';
      case 'settings':
        return `Pengaturan toko ${settings.name}.`;
      default:
        return `Kasir. ${totals.itemCount} item di keranjang.`;
    }
  }

  // Ringkasan hanya dibacakan saat halaman benar-benar berpindah, supaya
  // pengumuman pembayaran tidak terpotong ketika transaksi berubah.
  const announcedPage = useRef<PageKey | null>(null);
  useEffect(() => {
    if (announcedPage.current === page) return;
    announcedPage.current = page;
    announce(pageAnnouncement());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore storage errors */
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch {
      /* ignore storage errors */
    }
  }, [collapsed]);

  const meta = NAV.find((item) => item.key === page) ?? NAV[0];
  const today = todayKey();
  const todayCount = transactions.filter((tx) => todayKey(tx.createdAt) === today).length;
  const unpaidCount = transactions.filter((tx) => tx.paymentStatus === 'unpaid').length;
  // Logo toko memakai unggahan pengguna; bila belum ada, pakai logo bawaan (bukan huruf).
  const logoSrc = settings.qrisLogo || DEFAULT_QRIS_LOGO;

  function go(next: PageKey) {
    setPage(next);
    setNavOpen(false);
    window.scrollTo({ top: 0 });
  }

  /** Buka kalkulator; tab 'fast' langsung membuka kalkulator fast QRIS. */
  function openCalc(tab: 'calc' | 'fast' = 'calc') {
    setCalcTab(tab);
    setCalcOpen(true);
  }

  function closeGuide() {
    setGuideOpen(false);
    try {
      localStorage.setItem(GUIDE_KEY, '1');
    } catch {
      /* ignore storage errors */
    }
  }

  function startSelling() {
    closeGuide();
    setMotivationOpen(true);
  }

  /** Selesai di Tutup Kasir: tutup shift lalu langsung keluar ke layar Buka Kasir. */
  function finishShift() {
    setCloseShiftOpen(false);
    setPage('pos');
    onExitCashier();
  }

  /** Satu grip untuk semua ukuran layar: ciutkan di desktop, buka/tutup drawer di ponsel. */
  function toggleNav() {
    if (isMobile) setNavOpen((value) => !value);
    else setCollapsed((value) => !value);
  }

  return (
    <div
      className={`app ${compact ? 'sidebar-collapsed' : ''} ${settings.assistiveTouchEnabled ? 'assistive-on' : ''}`}
      data-motion={settings.animationsEnabled ? 'on' : 'off'}
    >
      {!navOpen && !isMobile && (
        <button
          type="button"
          className="sidebar-edge-tab"
          onClick={() => setNavOpen(true)}
          aria-label="Buka sidebar"
          title="Buka sidebar"
        >
                  <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
      )}

      <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <img src={logoSrc} alt="Logo toko" />
          </div>
          <div className="brand-copy">
            <div className="brand-name">Kasir Pro Gen Z</div>
            <div className="brand-sub">Point of Sale</div>
          </div>
        </div>

        <button
          type="button"
          className="sidebar-grip"
          onClick={toggleNav}
          aria-label={navExpanded ? 'Ciutkan sidebar' : 'Perluas sidebar'}
          aria-expanded={navExpanded}
          title={navExpanded ? 'Ciutkan sidebar' : 'Perluas sidebar'}
        >
          <SidebarToggleIcon open={navExpanded} size={14} />
        </button>

        <div className="nav-scroll">
          <nav className="nav" ref={navRef}>
            <span
              className={`nav-rail${rail ? ' ready' : ''}`}
              aria-hidden="true"
              style={rail ? { transform: `translateY(${rail.top}px)`, height: rail.height } : undefined}
            />
            <div className="nav-label">Menu Utama</div>
            {navItems.map((item) => (
              <button
                key={item.key}
                className={`nav-btn ${page === item.key ? 'active' : ''}`}
                onClick={() => go(item.key)}
                data-tip={item.label}
                title={compact ? item.label : undefined}
                aria-label={item.label}
              >
                <Icon name={item.icon} size={18} />
                <span className="nav-text">{item.label}</span>
                {item.key === 'pos' && cart.length > 0 && <span className="nav-badge">{totals.itemCount}</span>}
                {item.key === 'receivables' && unpaidCount > 0 && (
                  <span className="nav-badge nav-badge-amber">{unpaidCount}</span>
                )}
              </button>
            ))}
          </nav>

          <nav className="nav nav-helper">
            <div className="nav-label">Bantuan</div>
            <button className="nav-btn" onClick={() => openCalc('calc')} data-tip="Kalkulator" title={compact ? 'Kalkulator' : undefined}>
              <Icon name="calculator" size={18} />
              <span className="nav-text">Kalkulator</span>
            </button>
            <button className="nav-btn" onClick={() => setLanOpen(true)} data-tip="Multi-Perangkat" title={compact ? 'Multi-Perangkat' : undefined}>
              <Icon name="qr" size={18} />
              <span className="nav-text">Multi-Perangkat</span>
            </button>
            <button className="nav-btn" onClick={() => setGuideOpen(true)} data-tip="Panduan" title={compact ? 'Panduan' : undefined}>
              <Icon name="book" size={18} />
              <span className="nav-text">Panduan</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-foot">
          <div className="foot-row">
            <span className="foot-label">Shift aktif</span>
            <span className="live-dot" />
          </div>
          <div className="foot-name">{settings.cashier || 'Kasir'}</div>
          <div className="foot-meta">{todayCount} transaksi hari ini</div>
          <div className="foot-account" title={`Login sebagai ${username}`}>
            <Icon name="user" size={12} /> {username || 'Akun'}
          </div>
          <button
            className="btn btn-sm btn-ghost btn-block close-shift-btn"
            onClick={() => setCloseShiftOpen(true)}
            data-tip="Tutup Kasir"
            title={compact ? 'Tutup Kasir' : undefined}
          >
            <Icon name="receipt" size={15} /> <span className="btn-label">Tutup Kasir</span>
          </button>
          <button
            className="btn btn-sm btn-ghost btn-block logout-btn"
            onClick={() => signOut()}
            data-tip="Keluar"
            title={compact ? 'Keluar dari akun' : undefined}
          >
            <Icon name="logout" size={15} /> <span className="btn-label">Keluar</span>
          </button>
        </div>
      </aside>

      {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <div>
            <div className="page-title">{meta.title}</div>
            <div className="page-sub">{meta.sub}</div>
          </div>
          <div className="topbar-actions">
            <div className="clock-chip" title="Waktu Indonesia Barat">
              <Icon name="clock" size={15} />
              <LiveClock withZone />
            </div>
            <div className="date-chip">
              <Icon name="calendar" size={15} />
              {formatDateOnly(new Date().toISOString())}
            </div>
            <button
              className="icon-btn theme-btn"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
            <button className="icon-btn" onClick={() => openCalc('calc')} aria-label="Buka kalkulator">
              <Icon name="calculator" />
            </button>
            <button className="icon-btn" onClick={() => setGuideOpen(true)} aria-label="Buka panduan">
              <Icon name="book" />
            </button>
            <div className="avatar" title={settings.cashier}>
              <img src={logoSrc} alt="Logo toko" />
            </div>
          </div>
        </header>

        <main className="content">
          <Suspense fallback={<div className="empty small">Memuat halaman…</div>}>
            {page === 'pos' && (
              <PosPage onGoSettings={() => go('settings')} onOpenFastCalc={() => openCalc('fast')} />
            )}
            {page === 'orders' && <OrdersPage />}
            {page === 'laundry' && <LaundryPage />}
            {page === 'rental' && <RentalPage />}
            {page === 'supplier' && <SupplierPage />}
            {page === 'receivables' && <ReceivablesPage />}
            {page === 'products' && <ProductsPage onGoSettings={() => go('settings')} />}
            {page === 'transactions' && <TransactionsPage />}
            {page === 'finance' && <FinancePage />}
            {page === 'shift' && <ShiftRecapPage onCloseShift={() => setCloseShiftOpen(true)} />}
            {page === 'notes' && <NotesPage />}
            {page === 'reports' && <ReportsPage />}
            {page === 'research' && <MarketResearchPage />}
            {page === 'activity' && <ActivityLogPage />}
            {page === 'settings' && <SettingsPage />}
          </Suspense>
        </main>

        {settings.footerText.trim() && (
          <footer className="app-footer">
            <span>{settings.footerText}</span>
            <span className="app-footer-meta">
              {settings.name} • {settings.phone}
            </span>
          </footer>
        )}
      </div>

      {isMobile && (
        <MobileNav
          page={page}
          items={navItems.map((item) => ({ key: item.key, label: item.label, icon: item.icon }))}
          cartCount={totals.itemCount}
          unpaidCount={unpaidCount}
          cashier={settings.cashier || 'Kasir'}
          todayCount={todayCount}
          onNavigate={(next) => go(next as PageKey)}
          onCalc={() => openCalc('calc')}
          onLan={() => setLanOpen(true)}
          onGuide={() => setGuideOpen(true)}
          onCloseShift={() => setCloseShiftOpen(true)}
          onLogout={() => signOut()}
        />
      )}

      <CloseShiftModal
        open={closeShiftOpen}
        onClose={() => setCloseShiftOpen(false)}
        onFinish={finishShift}
      />
      <GuideModal open={guideOpen} onClose={closeGuide} onStart={startSelling} />
      <MotivationOverlay open={motivationOpen} onClose={() => setMotivationOpen(false)} />
      <LanPanel open={lanOpen} onClose={() => setLanOpen(false)} />
      <PlanAlerts onOpenNotes={() => go('notes')} />
      <DriveAutoBackup />
      <ExpiryAlerts onOpenProducts={() => go('products')} />
      <ChatFloat onOpen={() => setLanOpen(true)} />
      {settings.assistiveTouchEnabled && <AssistiveTouch onOpenChat={() => setLanOpen(true)} />}
      <OrderNotifier onOpenOrders={() => go('orders')} />
      <ToastCenter />
      <CalculatorModal
        open={calcOpen}
        initialTab={calcTab}
        onClose={() => setCalcOpen(false)}
        onGoSettings={() => {
          setCalcOpen(false);
          go('settings');
        }}
      />
    </div>
  );
}

/** Hanya aplikasi kasir yang butuh login; mirror pelanggan/dapur tetap terbuka. */
function AuthGate() {
  const auth = useAuth();
  const [unlocked, setUnlocked] = useState(false);
  // Shift dianggap belum dibuka bila belum ada modal kembalian / setelah Tutup Kasir.
  const [shiftNeeded, setShiftNeeded] = useState(() => !readActiveShift());

  useEffect(() => {
    void initAuth();
    ensurePin();
  }, []);

  // Setiap logout, PIN diminta lagi saat login berikutnya.
  useEffect(() => {
    if (!auth.signedIn) setUnlocked(false);
  }, [auth.signedIn]);

  useEffect(() => {
    if (!unlocked) setShiftNeeded(!readActiveShift());
  }, [unlocked]);

  if (!auth.ready) {
    return (
      <div className="auth-page">
        <div className="auth-loading">Menyiapkan akun…</div>
      </div>
    );
  }

  if (!auth.signedIn) return <LoginScreen />;
  if (!unlocked) {
    return (
      <PinScreen
        onUnlocked={() => {
          // Setelah PIN: bila shift sudah ditutup, kasir wajib Buka Kasir dulu.
          setShiftNeeded(!readActiveShift());
          setUnlocked(true);
        }}
      />
    );
  }
  if (shiftNeeded) return <OpenShiftScreen onOpened={() => setShiftNeeded(false)} />;
  return <Shell onExitCashier={() => setUnlocked(false)} />;
}

/**
 * Pengendali layar penuh di seluruh aplikasi (termasuk login, PIN, dan mirror).
 * Saat switch aktif, klik/ketuk nyata pertama masuk fullscreen supaya bilah URL
 * peramban tidak muncul lagi saat halaman digulir ke atas.
 */
function FullscreenController({ disableOnExit = true }: { disableOnExit?: boolean }) {
  const { settings, updateSettings } = useStore();
  useEffect(() => {
    if (!settings.fullscreenEnabled) {
      void exitFullscreen();
      return;
    }
    if (isStandaloneDisplay()) return;
    const onGesture = () => {
      if (!isFullscreenActive()) void enterFullscreen();
    };
    window.addEventListener('click', onGesture, true);
    return () => window.removeEventListener('click', onGesture, true);
  }, [settings.fullscreenEnabled]);
  // Kembali ke tab/jendela ini (mis. setelah membuka mirror): coba masuk lagi
  // ke layar penuh. Bila peramban belum mengizinkan, klik berikutnya yang
  // memasukkannya lewat onGesture di atas.
  useEffect(() => {
    if (!settings.fullscreenEnabled || isStandaloneDisplay()) return;
    const onReturn = () => {
      if (document.visibilityState === 'visible' && !isFullscreenActive()) void enterFullscreen();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [settings.fullscreenEnabled]);
  // Bila keluar dari layar penuh lewat Esc / tombol back, switch ikut mati
  // supaya status di Pengaturan tetap sesuai kondisi sebenarnya. Keluar karena
  // membuka jendela mirror/menu/dapur tidak dihitung, jadi mode tidak beralih.
  useEffect(() => {
    if (!disableOnExit) return;
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const onChange = () => {
      if (!settings.fullscreenEnabled || isStandaloneDisplay()) return;
      if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
        if (hasOpenChildWindow()) return;
        updateSettings({ fullscreenEnabled: false });
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, [settings.fullscreenEnabled, updateSettings, disableOnExit]);
  return <FullscreenStatus enabled={settings.fullscreenEnabled} showSpeed={settings.networkSpeedEnabled} />;
}

export default function App() {
  // Hash didengarkan lewat useHashView supaya #dapur / #pelanggan / #menu /
  // #laporan bisa dibuka langsung atau diklik tanpa memuat ulang halaman.
  const view = useHashView();
  return (
    <StoreProvider>
      <Chart3DProvider>
      <FullscreenController disableOnExit={view === 'app'} />
      <BatteryAlert />
      <Suspense fallback={<div className="empty small">Memuat tampilan…</div>}>
        {view === 'dapur' ? (
          <KitchenMirror />
        ) : view === 'pelanggan' ? (
          <CustomerMirror />
        ) : view === 'menu' ? (
          <MenuMirrorPage />
        ) : view === 'laporan' ? (
          <ReportMirrorPage />
        ) : (
          <AuthGate />
        )}
      </Suspense>
      </Chart3DProvider>
    </StoreProvider>
  );
}
