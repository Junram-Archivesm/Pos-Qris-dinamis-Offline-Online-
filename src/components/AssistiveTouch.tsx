/**
 * AssistiveTouch: tombol melayang di pojok kanan bawah berisi akses cepat ke
 * layar dapur, mirror menu pelanggan, dan chat antar perangkat. Fitur ini
 * opsional dan dinyalakan lewat switch di Pengaturan.
 */
import { useEffect, useRef, useState } from 'react';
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
  { action: 'chat', label: 'Chat', hint: 'Teks, stiker, voice note', icon: 'mic' },
  {
    action: 'ai',
    label: 'AI Chatbot',
    hint: 'Analisis data toko live',
    icon: 'chart',
  },
  { action: 'kitchen', label: 'Layar dapur', hint: 'Antrean & status masak', icon: 'clock' },
  { action: 'menu', label: 'Buka mirror menu', hint: 'Menu live untuk pelanggan', icon: 'book' },
];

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
        <div className="assistive-menu" role="menu" aria-label="Menu AssistiveTouch">
          {ITEMS.map((item) => (
            <button
              key={item.action}
              type="button"
              role="menuitem"
              className="assistive-item"
              onClick={() => run(item.action)}
            >
              <span
                className={`assistive-icon ${item.action === 'whatsapp' ? 'assistive-icon-wa' : ''}`}
              >
                {item.action === 'whatsapp' ? (
                  <WhatsAppIcon size={17} />
                ) : (
                  <Icon name={item.icon} size={16} />
                )}
              </span>
              <span className="assistive-copy">
                <strong>{item.label}</strong>
                <small>{item.hint}</small>
              </span>
            </button>
          ))}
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
