import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from './state/store';
import { PosPage } from './pages/Pos';
import { CustomerMirror } from './pages/CustomerMirror';
import { KitchenMirror } from './pages/KitchenMirror';
import { LiveClock } from './components/LiveClock';
import { Icon, SidebarToggleIcon, type IconName } from './components/Icons';
import { GuideModal } from './components/GuideModal';
import { CalculatorModal } from './components/CalculatorModal';
import { CloseShiftModal } from './components/CloseShiftModal';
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
import { getClientIp } from './lib/activityLog';
import { ensureActiveShift } from './lib/shift';
import { enterFullscreen, isStandaloneDisplay } from './lib/fullscreen';
import { PAYROLL_PERIOD_LABEL, payrollIsDue, payrollMessage } from './lib/payroll';
import { readPairToken } from './lib/lan';
import { useHashView } from './lib/hashRoute';
import { useDeviceSync } from './lib/useDeviceSync';
import { useThemeColors } from './lib/theme';
import { formatDateOnly, rupiah, todayKey } from './lib/format';
import { LoginScreen } from './components/LoginScreen';
import { PinScreen } from './components/PinScreen';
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
const SIDEBAR_KEY = 'kasir.sidebarCollapsed.v1';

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
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [motivationOpen, setMotivationOpen] = useState(false);
  const [lanOpen, setLanOpen] = useState(() => Boolean(readPairToken()));
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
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
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1080px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1080px)');
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  // Di ponsel, sentuhan pertama masuk layar penuh supaya bilah URL peramban
  // tidak muncul lagi saat halaman digulir dari bawah ke atas.
  useEffect(() => {
    if (!isMobile || isStandaloneDisplay()) return;
    const onFirstTouch = () => enterFullscreen();
    window.addEventListener('pointerup', onFirstTouch, { once: true, capture: true });
    return () => window.removeEventListener('pointerup', onFirstTouch, true);
  }, [isMobile]);
  const navExpanded = isMobile ? navOpen : !collapsed;
  const { settings, cart, totals, transactions, products, financeEntries, notes, payrolls } = useStore();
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
  }, [page, collapsed, navOpen]);
  const { username } = useAuth();
  useThemeColors(settings);

  // Simpan IP publik lebih awal supaya log aktivitas langsung berisi IP.
  useEffect(() => {
    void getClientIp();
  }, []);

  // Shift dimulai saat kasir membuka aplikasi; rekap shift memakai waktu ini.
  useEffect(() => {
    ensureActiveShift(settings.cashier || 'Kasir');
  }, [settings.cashier]);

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
  const initials = (settings.name || 'KS')
    .split(' ')
    .map((word) => word.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();

  function go(next: PageKey) {
    setPage(next);
    setNavOpen(false);
    window.scrollTo({ top: 0 });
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
      className={`app ${collapsed ? 'sidebar-collapsed' : ''} ${settings.assistiveTouchEnabled ? 'assistive-on' : ''}`}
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
            {settings.qrisLogo ? <img src={settings.qrisLogo} alt="Logo toko" /> : 'K'}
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
            {NAV.map((item) => (
              <button
                key={item.key}
                className={`nav-btn ${page === item.key ? 'active' : ''}`}
                onClick={() => go(item.key)}
                data-tip={item.label}
                title={collapsed ? item.label : undefined}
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
            <button className="nav-btn" onClick={() => setCalcOpen(true)} data-tip="Kalkulator" title={collapsed ? 'Kalkulator' : undefined}>
              <Icon name="calculator" size={18} />
              <span className="nav-text">Kalkulator</span>
            </button>
            <button className="nav-btn" onClick={() => setLanOpen(true)} data-tip="Multi-Perangkat" title={collapsed ? 'Multi-Perangkat' : undefined}>
              <Icon name="qr" size={18} />
              <span className="nav-text">Multi-Perangkat</span>
            </button>
            <button className="nav-btn" onClick={() => setGuideOpen(true)} data-tip="Panduan" title={collapsed ? 'Panduan' : undefined}>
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
            title={collapsed ? 'Tutup Kasir' : undefined}
          >
            <Icon name="receipt" size={15} /> <span className="btn-label">Tutup Kasir</span>
          </button>
          <button
            className="btn btn-sm btn-ghost btn-block logout-btn"
            onClick={() => signOut()}
            data-tip="Keluar"
            title={collapsed ? 'Keluar dari akun' : undefined}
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
            <button className="icon-btn" onClick={() => setCalcOpen(true)} aria-label="Buka kalkulator">
              <Icon name="calculator" />
            </button>
            <button className="icon-btn" onClick={() => setGuideOpen(true)} aria-label="Buka panduan">
              <Icon name="book" />
            </button>
            <div className="avatar" title={settings.cashier}>
              {initials}
            </div>
          </div>
        </header>

        <main className="content">
          <Suspense fallback={<div className="empty small">Memuat halaman…</div>}>
            {page === 'pos' && <PosPage onGoSettings={() => go('settings')} />}
            {page === 'orders' && <OrdersPage />}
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
          items={NAV.map((item) => ({ key: item.key, label: item.label, icon: item.icon }))}
          cartCount={totals.itemCount}
          unpaidCount={unpaidCount}
          cashier={settings.cashier || 'Kasir'}
          todayCount={todayCount}
          onNavigate={(next) => go(next as PageKey)}
          onCalc={() => setCalcOpen(true)}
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
      <CalculatorModal open={calcOpen} onClose={() => setCalcOpen(false)} />
    </div>
  );
}

/** Hanya aplikasi kasir yang butuh login; mirror pelanggan/dapur tetap terbuka. */
function AuthGate() {
  const auth = useAuth();
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    void initAuth();
    ensurePin();
  }, []);

  // Setiap logout, PIN diminta lagi saat login berikutnya.
  useEffect(() => {
    if (!auth.signedIn) setUnlocked(false);
  }, [auth.signedIn]);

  if (!auth.ready) {
    return (
      <div className="auth-page">
        <div className="auth-loading">Menyiapkan akun…</div>
      </div>
    );
  }

  if (!auth.signedIn) return <LoginScreen />;
  if (!unlocked) return <PinScreen onUnlocked={() => setUnlocked(true)} />;
  return <Shell onExitCashier={() => setUnlocked(false)} />;
}

export default function App() {
  // Hash didengarkan lewat useHashView supaya #dapur / #pelanggan / #menu /
  // #laporan bisa dibuka langsung atau diklik tanpa memuat ulang halaman.
  const view = useHashView();
  return (
    <StoreProvider>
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
    </StoreProvider>
  );
}
