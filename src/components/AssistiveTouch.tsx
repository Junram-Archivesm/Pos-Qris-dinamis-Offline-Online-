/**
 * AssistiveTouch: Radial FAB (bentuk bunga) di pojok kanan bawah berisi akses
 * cepat ke WhatsApp, chat antar perangkat, AI Chatbot, layar dapur, dan mirror
 * menu pelanggan. Setiap tombol bulat punya label teks gelap yang selalu tampil
 * saat menu terbuka. Fitur ini opsional dan dinyalakan lewat switch di Pengaturan.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon, type IconName } from './Icons';
import { WhatsAppIcon } from './WhatsAppIcon';
import { WhatsAppPanel } from './WhatsAppPanel';
import { AiChatPanel } from './AiChatPanel';
import { kitchenMirrorUrl, menuMirrorUrl } from '../lib/mirror';
import { openChildWindow } from '../lib/fullscreen';

type Action = 'kitchen' | 'menu' | 'chat' | 'whatsapp' | 'ai';

const ITEMS: { action: Action; label: string; hint: string; icon: IconName }[] = [
  {
    action: 'whatsapp',
    label: 'WhatsApp',
    hint: 'Chat, scheduler & bulk',
    icon: 'mic',
  },
  { action: 'chat', label: 'Chat perangkat', hint: 'Teks, stiker, voice note', icon: 'mic' },
  {
    action: 'ai',
    label: 'AI Chatbot',
    hint: 'Analisis data toko live',
    icon: 'chart',
  },
  { action: 'kitchen', label: 'Layar dapur', hint: 'Antrean & status masak', icon: 'clock' },
  { action: 'menu', label: 'Mirror menu', hint: 'Menu live untuk pelanggan', icon: 'book' },
];

/** Jarak petal dari tombol tengah (px) dan busur 90° dari kiri ke atas. */
const PETAL_RADIUS = 132;
const PETAL_START_ANGLE = 180;
const PETAL_STEP_ANGLE = 22.5;

export function AssistiveTouch({ onOpenChat }: { onOpenChat: () => void }) {
  const [open, setOpen] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Klik di luar menu atau tombol Esc menutup menu supaya tidak menghalangi kasir.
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

  function run(action: Action) {
    setOpen(false);
    if (action === 'whatsapp') {
      setWaOpen(true);
    } else if (action === 'ai') {
      setAiOpen(true);
    } else if (action === 'kitchen') {
      openChildWindow(kitchenMirrorUrl(), 'kasir-dapur');
    } else if (action === 'menu') {
      openChildWindow(menuMirrorUrl(), 'kasir-menu');
    } else {
      onOpenChat();
    }
  }

  return (
    <div className={`assistive-touch ${open ? 'open' : ''}`} ref={rootRef}>
      {open && (
        <div className="assistive-radial" role="menu" aria-label="Menu AssistiveTouch">
          {ITEMS.map((item, index) => {
            const angle = ((PETAL_START_ANGLE + index * PETAL_STEP_ANGLE) * Math.PI) / 180;
            const tx = Math.round(Math.cos(angle) * PETAL_RADIUS);
            const ty = Math.round(Math.sin(angle) * PETAL_RADIUS);
            const isTop = index === ITEMS.length - 1;
            const style = {
              '--tx': `${tx}px`,
              '--ty': `${ty}px`,
              '--delay': `${index * 45}ms`,
            } as CSSProperties;
            return (
              <div
                key={item.action}
                className={`assistive-petal ${isTop ? 'assistive-petal-top' : ''}`}
                style={style}
              >
                <span className="assistive-label" aria-hidden="true">
                  {item.label}
                </span>
                <button
                  type="button"
                  role="menuitem"
                  className={`assistive-petal-btn ${
                    item.action === 'whatsapp' ? 'assistive-icon-wa' : ''
                  }`}
                  aria-label={`${item.label} — ${item.hint}`}
                  title={item.hint}
                  onClick={() => run(item.action)}
                >
                  {item.action === 'whatsapp' ? (
                    <WhatsAppIcon size={18} />
                  ) : (
                    <Icon name={item.icon} size={17} />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <WhatsAppPanel open={waOpen} onClose={() => setWaOpen(false)} />
      <AiChatPanel open={aiOpen} onClose={() => setAiOpen(false)} />
      <button
        type="button"
        className="assistive-btn"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? 'Tutup AssistiveTouch' : 'Buka AssistiveTouch'}
        aria-expanded={open}
        aria-haspopup="menu"
        title="AssistiveTouch"
      >
        <Icon name={open ? 'close' : 'plus'} size={22} />
      </button>
    </div>
  );
}
