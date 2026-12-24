/**
 * Klien untuk mode multi-perangkat lewat server lokal (satu jaringan Wi-Fi).
 * Chat bersifat live: tidak disimpan di server maupun di perangkat.
 */

export type LanInfo = { ok: boolean; port: number; lanUrls: string[] };

export type LanChatKind = 'text' | 'sticker' | 'voice';

export type LanChatMessage = {
  id: string;
  name: string;
  text: string;
  at: number;
  /** Jenis pesan: teks, stiker, atau voice note. Pesan lama dianggap teks. */
  kind?: LanChatKind;
  sticker?: string;
  /** Voice note sebagai data URL audio (webm/ogg/mp4). */
  audio?: string;
  duration?: number;
};

export type ChatDraft = {
  text?: string;
  kind?: LanChatKind;
  sticker?: string;
  audio?: string;
  duration?: number;
};

/** Jenis panggilan: suara saja atau suara + video. */
export type LanCallType = 'audio' | 'video';

/** Pesan sinyal WebRTC untuk memulai, menjawab, dan mengakhiri panggilan. */
export type LanSignalKind = 'offer' | 'answer' | 'ice' | 'hangup' | 'reject';

export type LanSignal = {
  id: string;
  from: string;
  /** ID unik per tab/perangkat; dua perangkat boleh memakai nama kasir yang sama. */
  deviceId?: string;
  kind: LanSignalKind;
  callType: LanCallType;
  sdp?: string;
  candidate?: RTCIceCandidateInit;
  at: number;
};

export type SignalDraft = {
  kind: LanSignalKind;
  callType: LanCallType;
  deviceId?: string;
  sdp?: string;
  candidate?: RTCIceCandidateInit;
};

const ROOM_KEY = 'kasir.lanRoom.v1';

/** Token pairing dari tautan QR (#pair=KODE). */
export function readPairToken(): string | null {
  try {
    const hash = window.location.hash.replace(/^#\/?/, '');
    if (!hash) return null;
    const token = new URLSearchParams(hash).get('pair');
    return token ? token.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

export function getRoomToken(): string | null {
  try {
    return sessionStorage.getItem(ROOM_KEY) ?? readPairToken();
  } catch {
    return readPairToken();
  }
}

const ROOM_EVENT = 'kasir:room';

function notifyRoom(): void {
  try {
    window.dispatchEvent(new Event(ROOM_EVENT));
  } catch {
    /* ignore */
  }
}

/** Dengarkan perubahan sesi pairing supaya sinkronisasi data ikut aktif/berhenti. */
export function subscribeRoomToken(handler: () => void): () => void {
  window.addEventListener(ROOM_EVENT, handler);
  return () => window.removeEventListener(ROOM_EVENT, handler);
}

export function setRoomToken(token: string): void {
  try {
    sessionStorage.setItem(ROOM_KEY, token);
  } catch {
    /* sessionStorage bisa diblokir */
  }
  notifyRoom();
}

export function clearRoomToken(): void {
  try {
    sessionStorage.removeItem(ROOM_KEY);
  } catch {
    /* ignore */
  }
  notifyRoom();
}

/** Alamat yang bisa dibuka perangkat lain: IP Wi-Fi bila aplikasi dibuka lewat localhost. */
export function lanOrigin(info: LanInfo): string {
  const host = window.location.hostname;
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '0.0.0.0';
  if (isLoopback && info.lanUrls.length > 0) return info.lanUrls[0];
  return window.location.origin;
}

/**
 * Tautan pairing: pertahankan sub-path aplikasi (mis. /kasir/) supaya QR tetap
 * benar saat aplikasi tidak dipasang di akar domain.
 */
export function pairLink(origin: string, token: string): string {
  const base = origin.replace(/\/+$/, '');
  const path = window.location.pathname.replace(/\/+$/, '');
  return `${base}${path}/#pair=${token}`;
}

export async function lanInfo(): Promise<LanInfo | null> {
  try {
    const response = await fetch('/api/info', { cache: 'no-store' });
    if (!response.ok) return null;
    const data = (await response.json()) as LanInfo;
    if (!data?.ok) return null;
    return data;
  } catch {
    return null;
  }
}

export async function createRoom(): Promise<string> {
  const response = await fetch('/api/rooms', { method: 'POST' });
  if (!response.ok) throw new Error('room-failed');
  const data = (await response.json()) as { token?: string };
  if (!data.token) throw new Error('room-failed');
  return data.token;
}

export async function postChat(token: string, name: string, draft: ChatDraft): Promise<void> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room: token, name, ...draft }),
  });
  if (!response.ok) throw new Error('chat-failed');
}

/** Kirim status sedang mengetik ke perangkat lain di room yang sama. */
export async function postTyping(token: string, name: string, typing: boolean): Promise<void> {
  const response = await fetch('/api/typing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room: token, name, typing }),
  });
  if (!response.ok) throw new Error('typing-failed');
}

/** Hapus pesan untuk semua perangkat di room (pesan hanya ada di memori klien). */
export async function postChatDelete(token: string, name: string, ids: string[]): Promise<void> {
  const response = await fetch('/api/chat/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room: token, name, ids }),
  });
  if (!response.ok) throw new Error('chat-delete-failed');
}

/** Kirim sinyal panggilan (offer/answer/ICE/hangup) ke perangkat lain di sesi yang sama. */
export async function postSignal(token: string, name: string, draft: SignalDraft): Promise<void> {
  const response = await fetch('/api/signal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room: token, name, ...draft }),
  });
  if (!response.ok) throw new Error('signal-failed');
}

type Handlers = {
  onPresence?: (devices: string[]) => void;
  onChat?: (message: LanChatMessage) => void;
  onTyping?: (info: { name: string; typing: boolean }) => void;
  onDelete?: (ids: string[]) => void;
  onSignal?: (signal: LanSignal) => void;
  onError?: () => void;
};

/** Berlangganan presence & chat lewat Server-Sent Events (tanpa WebSocket). */
export function subscribeRoom(token: string, name: string, handlers: Handlers): () => void {
  let source: EventSource;
  try {
    source = new EventSource(
      `/api/events?room=${encodeURIComponent(token)}&name=${encodeURIComponent(name)}`,
    );
  } catch {
    handlers.onError?.();
    return () => undefined;
  }

  const onPresence = (event: MessageEvent<string>) => {
    try {
      const data = JSON.parse(event.data) as { devices?: string[] };
      handlers.onPresence?.(Array.isArray(data.devices) ? data.devices : []);
    } catch {
      /* ignore malformed payload */
    }
  };

  const onChat = (event: MessageEvent<string>) => {
    try {
      const data = JSON.parse(event.data) as LanChatMessage;
      if (data?.id && (data.text || data.sticker || data.audio)) handlers.onChat?.(data);
    } catch {
      /* ignore malformed payload */
    }
  };

  const onTyping = (event: MessageEvent<string>) => {
    try {
      const data = JSON.parse(event.data) as { name?: string; typing?: boolean };
      if (data?.name) handlers.onTyping?.({ name: String(data.name), typing: Boolean(data.typing) });
    } catch {
      /* ignore malformed payload */
    }
  };

  const onDelete = (event: MessageEvent<string>) => {
    try {
      const data = JSON.parse(event.data) as { ids?: unknown };
      const ids = Array.isArray(data?.ids)
        ? data.ids.filter((id): id is string => typeof id === 'string' && Boolean(id))
        : [];
      if (ids.length) handlers.onDelete?.(ids);
    } catch {
      /* ignore malformed payload */
    }
  };

  const onSignal = (event: MessageEvent<string>) => {
    try {
      const data = JSON.parse(event.data) as LanSignal;
      if (data?.id && data.from && data.kind) handlers.onSignal?.(data);
    } catch {
      /* ignore malformed payload */
    }
  };

  source.addEventListener('presence', onPresence as EventListener);
  source.addEventListener('chat', onChat as EventListener);
  source.addEventListener('typing', onTyping as EventListener);
  source.addEventListener('chat-delete', onDelete as EventListener);
  source.addEventListener('signal', onSignal as EventListener);
  source.onerror = () => handlers.onError?.();

  return () => source.close();
}
