/**
 * Bubble Screen: tombol gelembung melayang berisi logo toko (logo unggahan
 * atau logo bawaan Kasir Pro) sebagai pintasan cepat. Gelembung bisa diseret
 * ke posisi mana pun; ketuk untuk membuka daftar halaman pintasan.
 * Opsional lewat switch di Pengaturan → Suara & Animasi.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore } from '../state/store';
import { DEFAULT_QRIS_LOGO } from '../lib/qrRender';
import { Icon, type IconName } from './Icons';

type Shortcut = { key: string; label: string; icon: IconName };

const CORE_SHORTCUTS: Shortcut[] = [
  { key: 'pos', label: 'Kasir', icon: 'pos' },
  { key: 'orders', label: 'Pesanan', icon: 'clock' },
  { key: 'products', label: 'Produk', icon: 'box' },
  { key: 'transactions', label: 'Transaksi', icon: 'receipt' },
  { key: 'reports', label: 'Laporan', icon: 'chart' },
  { key: 'settings', label: 'Pengaturan', icon: 'settings' },
];

const POS_KEY = 'kasir.bubbleShortcut.v1';
const BUBBLE_SIZE = 58;
const EDGE = 10;

/** Batas kiri gelembung: di desktop tidak boleh menutupi sidebar navigasi. */
function minX(): number {
  if (typeof document === 'undefined') return EDGE;
  if (document.documentElement.dataset.layout === 'mobile') return EDGE;
  const sidebar = document.querySelector<HTMLElement>('.app > .sidebar');
  if (!sidebar) return EDGE;
  const rect = sidebar.getBoundingClientRect();
  // Drawer ponsel yang tertutup berada di luar layar, jadi tidak dihitung.
  if (rect.width <= 0 || rect.right <= 0) return EDGE;
  return Math.max(EDGE, Math.round(rect.right) + EDGE);
}

function clampPosition(x: number, y: number): { x: number; y: number } {
  const left = minX();
  const maxX = Math.max(left, window.innerWidth - BUBBLE_SIZE - EDGE);
  const maxY = Math.max(EDGE, window.innerHeight - BUBBLE_SIZE - EDGE);
  return {
    x: Math.min(Math.max(left, x), maxX),
    y: Math.min(Math.max(EDGE, y), maxY),
  };
}

function readSavedPosition(): { x: number; y: number } | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(POS_KEY) || 'null') as { x?: unknown; y?: unknown } | null;
    if (parsed && typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return clampPosition(parsed.x, parsed.y);
    }
  } catch {
    /* posisi tersimpan tidak valid: pakai posisi bawaan */
  }
  return null;
}

export function BubbleScreen({ onNavigate }: { onNavigate: (key: string) => void }) {
  const { settings } = useStore();
  const [open, setOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    return (
      readSavedPosition() ?? {
        x: Math.min(minX() + 8, Math.max(EDGE, window.innerWidth - BUBBLE_SIZE - EDGE)),
        y: Math.max(EDGE + 8, window.innerHeight - 236),
      }
    );
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const logoSrc = settings.qrisLogo || DEFAULT_QRIS_LOGO;
  const storeName = (settings.name || 'Toko').trim();
  const shortcuts: Shortcut[] = [
    ...CORE_SHORTCUTS,
    ...(settings.rentalEnabled ? [{ key: 'rental', label: 'Rental', icon: 'rental' as IconName }] : []),
    ...(settings.laundryEnabled ? [{ key: 'laundry', label: 'Laundry', icon: 'laundry' as IconName }] : []),
  ];

  // Logo direset bila sumbernya berubah.
  useEffect(() => {
    setLogoFailed(false);
  }, [logoSrc]);

  // Jaga gelembung tetap di dalam layar saat ukuran layar berubah, dan
  // geser keluar dari sidebar saat sidebar diperluas/diciutkan di desktop.
  useEffect(() => {
    function onResize() {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      setPos((current) => clampPosition(current.x, current.y));
    }
    window.addEventListener('resize', onResize);
    const sidebar = document.querySelector<HTMLElement>('.app > .sidebar');
    const observer = sidebar ? new ResizeObserver(onResize) : null;
    if (sidebar && observer) observer.observe(sidebar);
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, []);

  // Klik di luar atau Esc menutup daftar pintasan.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button > 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
      setOpen(false);
    }
    if (drag.moved) {
      setPos(clampPosition(drag.originX + dx, drag.originY + dy));
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) {
      suppressClickRef.current = true;
      const next = clampPosition(drag.originX + (event.clientX - drag.startX), drag.originY + (event.clientY - drag.startY));
      setPos(next);
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(next));
      } catch {
        /* penyimpanan posisi opsional */
      }
    }
  }

  function handleClick() {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setOpen((value) => !value);
  }

  function goShortcut(key: string) {
    setOpen(false);
    onNavigate(key);
  }

  const menuSide = pos.y > viewport.h / 2 ? 'above' : 'below';
  // Pilih perataan menu yang tetap muat di dalam layar.
  const MENU_WIDTH = 236;
  const menuAlign =
    pos.x + MENU_WIDTH <= viewport.w - 8
      ? 'start'
      : pos.x + BUBBLE_SIZE - MENU_WIDTH >= 8
        ? 'end'
        : 'center';

  return (
    <div
      className={`bubble-shortcut ${open ? 'open' : ''}`}
      ref={rootRef}
      style={{ left: pos.x, top: pos.y }}
    >
      {open && (
        <div
          className={`bubble-shortcut-menu ${menuSide} align-${menuAlign}`}
          role="menu"
          aria-label="Pintasan Bubble Screen"
        >
          <div className="bubble-shortcut-head">
            {logoFailed ? (
              <span className="bubble-shortcut-head-fallback">{storeName.charAt(0).toUpperCase() || 'K'}</span>
            ) : (
              <img src={logoSrc} alt="" draggable={false} onError={() => setLogoFailed(true)} />
            )}
            <span className="bubble-shortcut-head-copy">
              <strong>{storeName}</strong>
              <small>Pintasan cepat</small>
            </span>
          </div>
          <div className="bubble-shortcut-grid">
            {shortcuts.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                className="bubble-shortcut-item"
                aria-label={`Pintasan ke ${item.label}`}
                onClick={() => goShortcut(item.key)}
              >
                <Icon name={item.icon} size={15} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        className="bubble-shortcut-btn"
        aria-label={open ? 'Tutup pintasan Bubble Screen' : 'Buka pintasan Bubble Screen'}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Bubble Screen — pintasan cepat"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={handleClick}
      >
        {logoFailed ? (
          <span className="bubble-shortcut-fallback">{storeName.charAt(0).toUpperCase() || 'K'}</span>
        ) : (
          <img src={logoSrc} alt="" draggable={false} onError={() => setLogoFailed(true)} />
        )}
      </button>
    </div>
  );
}
