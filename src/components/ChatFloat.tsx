/**
 * Popup teks mengambang khusus chat: pesan dari perangkat lain (teks, stiker,
 * atau voice note) muncul sebagai gelembung melayang di sudut layar.
 */
import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { getRoomToken, subscribeRoom, subscribeRoomToken, type LanChatKind } from '../lib/lan';
import { notifyEvent } from '../lib/notify';

type Bubble = {
  id: string;
  name: string;
  kind: LanChatKind;
  text: string;
  sticker?: string;
  audio?: string;
  duration?: number;
};

function previewOf(message: Bubble): string {
  if (message.kind === 'sticker') return `${message.sticker ?? '🙂'} stiker`;
  if (message.kind === 'voice') return `🎤 Voice note ${message.duration ?? 1} detik`;
  return message.text;
}

export function ChatFloat({ onOpen }: { onOpen: () => void }) {
  const { settings } = useStore();
  const deviceName = (settings.cashier || settings.name || 'Perangkat').slice(0, 40);
  const [token, setToken] = useState<string | null>(() => getRoomToken());
  const [bubbles, setBubbles] = useState<Bubble[]>([]);

  useEffect(() => subscribeRoomToken(() => setToken(getRoomToken())), []);

  useEffect(() => {
    if (!token) return;
    return subscribeRoom(token, deviceName, {
      onChat: (message) => {
        if (message.name === deviceName) return;
        const bubble: Bubble = {
          id: message.id,
          name: message.name,
          kind: message.kind ?? 'text',
          text: message.text,
          sticker: message.sticker,
          audio: message.audio,
          duration: message.duration,
        };
        setBubbles((prev) => [...prev.slice(-2), bubble]);
        notifyEvent({
          title: `Chat dari ${message.name}`,
          message: previewOf(bubble),
          tone: 'info',
          motion: 'happy',
          tag: 'kasir-chat',
        });
        // Voice note diputar otomatis bila pengguna mengizinkannya.
        if (bubble.kind === 'voice' && bubble.audio && settings.chatAutoplayVoice) {
          void new Audio(bubble.audio).play().catch(() => undefined);
        }
      },
    });
  }, [token, deviceName, settings.chatAutoplayVoice]);

  useEffect(() => {
    if (bubbles.length === 0) return;
    const timer = window.setTimeout(() => setBubbles((prev) => prev.slice(1)), 9000);
    return () => window.clearTimeout(timer);
  }, [bubbles]);

  if (bubbles.length === 0) return null;

  return (
    <div className="chat-float" role="status" aria-live="polite" aria-label="Pesan chat masuk">
      {bubbles.map((bubble) => (
        <button
          key={bubble.id}
          type="button"
          className="chat-bubble"
          onClick={() => {
            onOpen();
            setBubbles([]);
          }}
        >
          <span className="chat-bubble-name">{bubble.name}</span>
          {bubble.kind === 'sticker' ? (
            <span className="chat-bubble-sticker">{bubble.sticker}</span>
          ) : (
            <span className="chat-bubble-text">{previewOf(bubble)}</span>
          )}
          <span className="chat-bubble-hint">Klik untuk membalas</span>
        </button>
      ))}
    </div>
  );
}
