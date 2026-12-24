import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { Icon } from './Icons';
import { CallOverlay } from './CallOverlay';
import { SwipeToDelete } from './SwipeToDelete';
import { ChatDeleteDialog } from './ChatDeleteDialog';
import { useCall } from '../lib/call';
import { renderQrDataUrl } from '../lib/qrRender';
import { copyText } from '../lib/download';
import {
  clearRoomToken,
  createRoom,
  getRoomToken,
  lanInfo,
  pairLink,
  postChat,
  postChatDelete,
  postTyping,
  readPairToken,
  setRoomToken,
  subscribeRoom,
  type ChatDraft,
  type LanChatMessage,
} from '../lib/lan';
import {
  LAN_SOURCE_LABEL,
  buildLanOrigin,
  getLanIpOverride,
  isValidLanIp,
  resolveLanOrigin,
  setLanIpOverride,
  type LanOriginSource,
} from '../lib/lanNet';
import { getSyncStatus, subscribeSyncStatus, type SyncStatus } from '../lib/sync';
import { notifyEvent } from '../lib/notify';

type Status = 'checking' | 'offline' | 'ready';

const STICKERS = ['😀', '😂', '🥰', '😎', '🤝', '👍', '🙏', '🎉', '☕', '🍰', '🔥', '✅'];

export function LanPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings } = useStore();
  const deviceName = (settings.cashier || settings.name || 'Perangkat').slice(0, 40);
  const [status, setStatus] = useState<Status>('checking');
  const [token, setToken] = useState<string | null>(() => getRoomToken());
  const [origin, setOrigin] = useState('');
  const [originSource, setOriginSource] = useState<LanOriginSource | ''>('');
  const [ipDraft, setIpDraft] = useState(() => getLanIpOverride());
  const [netNotice, setNetNotice] = useState('');
  const [netBusy, setNetBusy] = useState(false);
  const [qr, setQr] = useState('');
  const [devices, setDevices] = useState<string[]>([]);
  const [messages, setMessages] = useState<LanChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => getSyncStatus());
  const listRef = useRef<HTMLDivElement | null>(null);
  const previousDevices = useRef<string[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const startedAtRef = useRef(0);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [pendingVoice, setPendingVoice] = useState<{ audio: string; duration: number } | null>(null);
  const [chatError, setChatError] = useState('');
  const [typingNames, setTypingNames] = useState<string[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const typingTimers = useRef<Record<string, number>>({});
  const typingStopTimer = useRef<number | null>(null);
  const typingLastSent = useRef(0);
  const call = useCall({ token, deviceName });
  // Sinyal panggilan dibaca lewat ref supaya langganan SSE tidak dibuat ulang.
  const callSignalRef = useRef(call.handleSignal);
  callSignalRef.current = call.handleSignal;

  useEffect(() => subscribeSyncStatus(setSyncStatus), []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatus('checking');
    setNotice('');

    void (async () => {
      const info = await lanInfo();
      if (cancelled) return;

      // Alamat Wi-Fi tetap dicari walau server lokal belum jalan, supaya
      // pengguna tahu alamat mana yang harus dibuka dari HP.
      const resolved = await resolveLanOrigin(info);
      if (cancelled) return;
      setOrigin(resolved.origin);
      setOriginSource(resolved.source);
      if (resolved.detected) setIpDraft(resolved.detected);

      if (!info) {
        setStatus('offline');
        return;
      }

      const originValue = resolved.origin;

      let room = getRoomToken();
      if (!room) {
        room = await createRoom().catch(() => null);
        if (cancelled) return;
        if (!room) {
          setStatus('offline');
          return;
        }
        setRoomToken(room);
        notifyEvent({
          title: 'Pairing berhasil',
          message: `Kode sesi ${room}. Perangkat lain tinggal memindai QR untuk bergabung.`,
          tone: 'success',
          motion: 'happy',
          push: true,
          tag: 'kasir-pairing',
        });
      } else if (readPairToken()) {
        notifyEvent({
          title: 'Terhubung ke sesi kasir',
          message: `Perangkat ini mengikuti sesi ${room}. Data toko ikut tersinkron otomatis.`,
          tone: 'success',
          motion: 'happy',
          push: true,
          tag: 'kasir-pairing',
        });
      }

      setToken(room);
      setStatus('ready');

      try {
        const image = await renderQrDataUrl(pairLink(originValue, room), 320, { color1: '#0f172a' });
        if (!cancelled) setQr(image);
      } catch {
        if (!cancelled) setQr('');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || status !== 'ready' || !token) return;
    return subscribeRoom(token, deviceName, {
      onPresence: (list) => {
        const previous = previousDevices.current;
        if (list.length > previous.length && list.length > 1) {
          const joined = list.filter((name) => !previous.includes(name)).slice(-1)[0] ?? 'Perangkat baru';
          notifyEvent({
            title: 'Perangkat terhubung',
            message: `${joined} bergabung ke sesi ${token}.`,
            tone: 'success',
            motion: 'happy',
            push: true,
            tag: 'kasir-device',
          });
        }
        previousDevices.current = list;
        setDevices(list);
      },
      onChat: (message) => setMessages((prev) => [...prev.slice(-79), message]),
      onTyping: (info) => handleTyping(info.name, info.typing),
      onDelete: (ids) => {
        const removed = new Set(ids);
        setMessages((prev) => prev.filter((message) => !removed.has(message.id)));
        setSelectedIds((prev) => prev.filter((id) => !removed.has(id)));
      },
      onSignal: (signal) => callSignalRef.current(signal),
      onError: () => setDevices([]),
    });
  }, [open, status, token, deviceName]);

  useEffect(() => {
    if (!open) {
      setMessages([]);
      setDevices([]);
      setDraft('');
      setNotice('');
      setStickerOpen(false);
      setPendingVoice(null);
      setChatError('');
      setRecording(false);
      setSelectMode(false);
      setSelectedIds([]);
      setDeleteIds(null);
      setDeleteBusy(false);
      setTypingNames([]);
      Object.values(typingTimers.current).forEach((id) => window.clearTimeout(id));
      typingTimers.current = {};
      if (typingStopTimer.current) {
        window.clearTimeout(typingStopTimer.current);
        typingStopTimer.current = null;
      }
      if (token && typingLastSent.current) {
        typingLastSent.current = 0;
        void postTyping(token, deviceName, false).catch(() => undefined);
      }
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
      recorderRef.current = null;
    }
  }, [open]);

  useEffect(
    () => () => {
      Object.values(typingTimers.current).forEach((id) => window.clearTimeout(id));
      if (typingStopTimer.current) window.clearTimeout(typingStopTimer.current);
    },
    [],
  );

  // Timer rekaman: berhenti otomatis di 60 detik supaya voice note tetap kecil.
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    if (recording && seconds >= 60) stopRecording();
  }, [recording, seconds]);

  // Voice note masuk diputar otomatis bila pengaturan mengizinkan.
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.name === deviceName || last.kind !== 'voice' || !last.audio) return;
    if (!settings.chatAutoplayVoice) return;
    void new Audio(last.audio).play().catch(() => undefined);
  }, [messages, deviceName, settings.chatAutoplayVoice]);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length, typingNames.length]);

  function handleTyping(name: string, typing: boolean) {
    if (name === deviceName) return;
    const timer = typingTimers.current[name];
    if (timer) window.clearTimeout(timer);
    if (!typing) {
      delete typingTimers.current[name];
      setTypingNames((prev) => prev.filter((item) => item !== name));
      return;
    }
    setTypingNames((prev) => (prev.includes(name) ? prev : [...prev, name]));
    typingTimers.current[name] = window.setTimeout(() => {
      delete typingTimers.current[name];
      setTypingNames((prev) => prev.filter((item) => item !== name));
    }, 4000);
  }

  function stopOwnTyping() {
    if (typingStopTimer.current) {
      window.clearTimeout(typingStopTimer.current);
      typingStopTimer.current = null;
    }
    if (token && typingLastSent.current) {
      typingLastSent.current = 0;
      void postTyping(token, deviceName, false).catch(() => undefined);
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    if (!token) return;
    if (!value.trim()) {
      stopOwnTyping();
      return;
    }
    const now = Date.now();
    if (now - typingLastSent.current > 1500) {
      typingLastSent.current = now;
      void postTyping(token, deviceName, true).catch(() => undefined);
    }
    if (typingStopTimer.current) window.clearTimeout(typingStopTimer.current);
    typingStopTimer.current = window.setTimeout(() => {
      typingStopTimer.current = null;
      if (typingLastSent.current) {
        typingLastSent.current = 0;
        void postTyping(token, deviceName, false).catch(() => undefined);
      }
    }, 2200);
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function removeMessagesLocally(ids: string[]) {
    const removed = new Set(ids);
    setMessages((prev) => prev.filter((message) => !removed.has(message.id)));
    setSelectedIds((prev) => prev.filter((id) => !removed.has(id)));
    setSelectMode(false);
    setDeleteIds(null);
  }

  async function confirmDelete(scope: 'me' | 'all') {
    if (!deleteIds?.length) return;
    const ids = [...deleteIds];
    if (scope === 'all' && token) {
      setDeleteBusy(true);
      try {
        await postChatDelete(token, deviceName, ids);
      } catch {
        setDeleteBusy(false);
        setChatError('Gagal menghapus untuk semua. Pastikan server lokal di komputer kasir masih berjalan.');
        return;
      }
      setDeleteBusy(false);
    }
    removeMessagesLocally(ids);
  }

  const link = token ? pairLink(origin, token) : '';

  async function paintQr(originValue: string, room: string) {
    try {
      setQr(await renderQrDataUrl(pairLink(originValue, room), 320, { color1: '#0f172a' }));
    } catch {
      setQr('');
    }
  }

  /** Simpan IP LAN manual (dipakai saat deteksi otomatis gagal). */
  async function saveManualIp() {
    const value = ipDraft.trim();
    if (!isValidLanIp(value)) {
      setNetNotice('Alamat IP tidak valid. Contoh yang benar: 192.168.1.5');
      return;
    }
    setLanIpOverride(value);
    const next = buildLanOrigin(value);
    setOrigin(next);
    setOriginSource('manual');
    setNetNotice('Alamat Wi-Fi disimpan. Minta perangkat lain memindai QR terbaru.');
    if (token) await paintQr(next, token);
  }

  /** Lupakan IP manual lalu cari ulang alamat dari server / WebRTC. */
  async function redetect() {
    setNetBusy(true);
    setNetNotice('');
    setLanIpOverride('');
    const resolved = await resolveLanOrigin(await lanInfo());
    setOrigin(resolved.origin);
    setOriginSource(resolved.source);
    setIpDraft(resolved.detected ?? '');
    if (token) await paintQr(resolved.origin, token);
    setNetBusy(false);
    setNetNotice(
      resolved.source === 'host'
        ? 'IP Wi-Fi belum terdeteksi otomatis. Isi manual dari ipconfig (Windows) atau ip addr (macOS/Linux).'
        : `Alamat Wi-Fi diperbarui (${LAN_SOURCE_LABEL[resolved.source]}).`,
    );
  }

  async function copyLink() {
    if (!link) return;
    setNotice(
      (await copyText(link))
        ? 'Tautan pairing disalin.'
        : 'Gagal menyalin. Salin tautan di atas secara manual.',
    );
  }

  async function send(extra?: ChatDraft) {
    const payload: ChatDraft = extra ?? { text: draft.trim(), kind: 'text' };
    if (!token || sending) return;
    if (!extra && !payload.text) return;
    setSending(true);
    setChatError('');
    try {
      await postChat(token, deviceName, payload);
      stopOwnTyping();
      setDraft('');
      setPendingVoice(null);
      setNotice('');
    } catch {
      setChatError('Pesan gagal dikirim. Pastikan server lokal di komputer kasir masih berjalan.');
    } finally {
      setSending(false);
    }
  }

  async function startRecording() {
    setChatError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setChatError('Perangkat ini tidak mendukung rekaman suara. Gunakan browser modern (Chrome, Edge, atau Safari).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const duration = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        if (!blob.size) {
          setChatError('Rekaman kosong, coba lagi.');
          return;
        }
        if (blob.size > 900000) {
          setChatError('Voice note terlalu panjang (maks ±60 detik). Coba rekam lebih singkat.');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => setPendingVoice({ audio: String(reader.result), duration });
        reader.onerror = () => setChatError('Rekaman tidak dapat dibaca.');
        reader.readAsDataURL(blob);
      };
      recorder.start();
      setSeconds(0);
      setRecording(true);
    } catch {
      setChatError('Izin mikrofon ditolak. Aktifkan izin mikrofon untuk mengirim voice note.');
    }
  }

  function stopRecording() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  function leave() {
    clearRoomToken();
    setToken(null);
    setQr('');
    setDevices([]);
    setMessages([]);
    onClose();
  }

  if (!open && !call.call) return null;

  return (
    <>
      {open && (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg lan-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Multi-Perangkat</div>
            <div className="modal-sub">Pairing lewat QR di Wi-Fi yang sama • data toko &amp; chat live</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup multi-perangkat">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body lan-body">
          {status === 'checking' && <div className="empty small">Memeriksa server lokal…</div>}

          {status === 'offline' && (
            <div className="lan-offline">
              <div className="lan-offline-icon">
                <Icon name="alert" size={22} />
              </div>
              <strong>Mode jaringan lokal belum aktif</strong>
              <p>
                Pairing dan chat memakai server kecil di komputer kasir, bukan internet. Jalankan perintah ini di
                komputer kasir (hentikan <span className="mono">npm run dev</span> dulu karena memakai port yang
                sama):
              </p>
              <pre className="lan-code">npm run lan:build</pre>
              <p>
                Terminal akan menampilkan alamat Wi-Fi (mis. <span className="mono">http://192.168.1.5:3000</span>).
                Buka alamat itu dari HP/tablet yang tersambung ke Wi-Fi yang sama, lalu pindai QR pairing di sini.
              </p>
              <p className="field-note">
                Sedang memakai <span className="mono">npm run dev</span>? Jalankan{' '}
                <span className="mono">PORT=3001 node server.mjs</span> di terminal kedua supaya chat dan sinkron
                aktif lewat proxy <span className="mono">/api</span>.
              </p>
              <p className="field-note">
                Sinkronisasi data toko ikut aktif saat server ini berjalan. Tanpa server, setiap perangkat tetap
                memakai data di localStorage-nya sendiri.
              </p>
              <div className="lan-net">
                <div className="lan-devices-head">
                  <span>Alamat Wi-Fi perangkat ini</span>
                  <span className={`badge ${originSource === 'host' || !originSource ? 'badge-amber' : 'badge-green'}`}>
                    {originSource ? LAN_SOURCE_LABEL[originSource] : 'memeriksa…'}
                  </span>
                </div>
                <div className="lan-net-origin mono">{origin || '-'}</div>
                <small className="lan-net-note">
                  Buka alamat ini dari HP/tablet di Wi-Fi yang sama setelah server lokal menyala.
                </small>
              </div>
            </div>
          )}

          {status === 'ready' && token && (
            <div className="lan-grid">
              <section className="lan-pair">
                <div className="lan-pair-head">
                  <span>QR pairing</span>
                  <span className="badge badge-blue mono">{token}</span>
                </div>
                {qr ? (
                  <img className="lan-qr" src={qr} alt={`QR pairing ${token}`} />
                ) : (
                  <div className="qr-placeholder">QR belum siap…</div>
                )}
                <div className="lan-link mono">{link}</div>
                <button className="btn btn-sm btn-ghost btn-block" onClick={copyLink} type="button">
                  <Icon name="copy" size={14} /> Salin tautan pairing
                </button>

                <div className="lan-net">
                  <div className="lan-devices-head">
                    <span>Alamat Wi-Fi</span>
                    <span
                      className={`badge ${originSource === 'host' || !originSource ? 'badge-amber' : 'badge-green'}`}
                    >
                      {originSource ? LAN_SOURCE_LABEL[originSource] : 'memeriksa…'}
                    </span>
                  </div>
                  <div className="lan-net-origin mono">{origin || '-'}</div>
                  <div className="lan-net-row">
                    <input
                      value={ipDraft}
                      onChange={(event) => setIpDraft(event.target.value)}
                      placeholder="IP LAN, mis. 192.168.1.5"
                      inputMode="decimal"
                      aria-label="Alamat IP LAN"
                    />
                    <button className="btn btn-sm btn-ghost" type="button" onClick={() => void saveManualIp()}>
                      Simpan
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      type="button"
                      onClick={() => void redetect()}
                      disabled={netBusy}
                    >
                      {netBusy ? 'Mendeteksi…' : 'Deteksi ulang'}
                    </button>
                  </div>
                  {netNotice && <small className="lan-net-note">{netNotice}</small>}
                  <small className="lan-net-note">
                    HP dan komputer harus di Wi-Fi yang sama. Cek IP komputer dengan{' '}
                    <span className="mono">ipconfig</span> (Windows) atau <span className="mono">ip addr</span>{' '}
                    (macOS/Linux) bila deteksi otomatis gagal.
                  </small>
                </div>

                <div className="lan-devices">
                  <div className="lan-devices-head">
                    <span>Perangkat tersambung</span>
                    <strong>{devices.length}</strong>
                  </div>
                  {devices.length === 0 ? (
                    <small>Menunggu perangkat lain masuk…</small>
                  ) : (
                    devices.map((name, index) => (
                      <span className="lan-device" key={`${name}-${index}`}>
                        <span className="live-dot" /> {name}
                        {index === 0 ? ' (anda)' : ''}
                      </span>
                    ))
                  )}
                </div>

                <div className="lan-devices">
                  <div className="lan-devices-head">
                    <span>Sinkron data toko</span>
                    <span
                      className={`badge ${
                        syncStatus === 'live'
                          ? 'badge-green'
                          : syncStatus === 'offline'
                            ? 'badge-amber'
                            : 'badge-gray'
                      }`}
                    >
                      {syncStatus === 'live'
                        ? 'Live'
                        : syncStatus === 'connecting'
                          ? 'Menghubungkan…'
                          : syncStatus === 'offline'
                            ? 'Terputus'
                            : 'Belum aktif'}
                    </span>
                  </div>
                  <small>
                    Produk, stok, transaksi, keuangan, catatan, dan keranjang otomatis sama di semua perangkat yang
                    terpairing. Perubahan tampil seketika tanpa memuat ulang halaman.
                  </small>
                </div>

                <p className="field-note">
                  Pindai QR dari HP/tablet di Wi-Fi yang sama. Sesi dan sinkronisasi berakhir saat server lokal
                  dimatikan.
                </p>
                <button className="link-btn" onClick={leave} type="button">
                  Keluar dari sesi ini
                </button>
              </section>

              <section className="lan-chat">
                <div className="lan-chat-head">
                  <span>Chat kasir</span>
                  <div className="lan-call-actions">
                    <button
                      className={`btn btn-sm btn-ghost lan-select-toggle ${selectMode ? 'active' : ''}`}
                      type="button"
                      onClick={() => {
                        setSelectMode((value) => !value);
                        setSelectedIds([]);
                      }}
                      disabled={!messages.length}
                    >
                      <Icon name="check" size={14} /> {selectMode ? 'Selesai' : 'Pilih'}
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      type="button"
                      onClick={() => void call.start('audio')}
                      disabled={!token || Boolean(call.call)}
                      title="Panggilan suara ke perangkat lain"
                    >
                      <Icon name="mic" size={14} /> Telepon
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      type="button"
                      onClick={() => void call.start('video')}
                      disabled={!token || Boolean(call.call)}
                      title="Panggilan video ke perangkat lain"
                    >
                      <Icon name="camera" size={14} /> Video
                    </button>
                  </div>
                  <small>Live • tidak disimpan</small>
                </div>
                <div className="lan-messages" ref={listRef}>
                  {messages.length === 0 ? (
                    <div className="empty small">
                      Belum ada pesan. Kirim teks, stiker, atau voice note — pesan hanya tampil selama halaman
                      ini terbuka dan hilang saat ditutup. Geser pesan ke kiri untuk menghapus.
                    </div>
                  ) : (
                    messages.map((message) => {
                      const mine = message.name === deviceName;
                      const kind = message.kind ?? 'text';
                      const selected = selectedIds.includes(message.id);
                      return (
                        <SwipeToDelete
                          key={message.id}
                          className={`lan-msg-swipe ${mine ? 'mine' : ''} ${selected ? 'selected' : ''}`}
                          disabled={selectMode}
                          deleteLabel="Hapus pesan chat"
                          onDelete={() => setDeleteIds([message.id])}
                        >
                          <div
                            className={`lan-msg ${mine ? 'mine' : ''} ${kind !== 'text' ? `lan-msg-${kind}` : ''} ${selectMode ? 'selecting' : ''} ${selected ? 'selected' : ''}`}
                            onClick={selectMode ? () => toggleSelected(message.id) : undefined}
                          >
                            <span className="lan-msg-name">
                              {selectMode && (
                                <span className={`chat-select-mark ${selected ? 'on' : ''}`} aria-hidden="true">
                                  {selected ? '✓' : ''}
                                </span>
                              )}
                              {mine ? 'Anda' : message.name}
                            </span>
                            {kind === 'sticker' ? (
                              <span className="lan-msg-sticker">{message.sticker}</span>
                            ) : kind === 'voice' && message.audio ? (
                              <span className="lan-voice">
                                <audio controls preload="metadata" src={message.audio} />
                                <em>🎤 Voice note {message.duration ?? 1} detik</em>
                              </span>
                            ) : (
                              <span className="lan-msg-text">{message.text}</span>
                            )}
                            <span className="lan-msg-time">
                              {new Date(message.at).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </SwipeToDelete>
                      );
                    })
                  )}
                  {typingNames.length > 0 && (
                    <div className="chat-typing" role="status" aria-live="polite">
                      <span>
                        <strong>{typingNames.join(', ')}</strong> sedang mengetik
                      </span>
                      <span className="typing-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                    </div>
                  )}
                </div>

                {selectMode && (
                  <div className="chat-select-hint">
                    <span>
                      {selectedIds.length > 0
                        ? `${selectedIds.length} pesan dipilih`
                        : 'Ketuk pesan yang ingin dihapus, atau geser pesan ke kiri.'}
                    </span>
                    <div>
                      {selectedIds.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => setDeleteIds(selectedIds)}
                        >
                          <Icon name="trash" size={13} /> Hapus…
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setSelectMode(false);
                          setSelectedIds([]);
                        }}
                      >
                        Selesai
                      </button>
                    </div>
                  </div>
                )}

                {notice && <div className="alert alert-warn">{notice}</div>}
                {chatError && <div className="alert alert-warn">{chatError}</div>}
                {call.error && <div className="alert alert-warn">{call.error}</div>}

                {pendingVoice && (
                  <div className="voice-draft">
                    <audio controls src={pendingVoice.audio} />
                    <span>Voice note {pendingVoice.duration} detik siap dikirim.</span>
                    <div className="voice-draft-actions">
                      <button
                        className="btn btn-primary btn-sm"
                        type="button"
                        disabled={sending}
                        onClick={() =>
                          void send({
                            kind: 'voice',
                            audio: pendingVoice.audio,
                            duration: pendingVoice.duration,
                            text: 'Voice note',
                          })
                        }
                      >
                        <Icon name="share" size={14} /> Kirim voice note
                      </button>
                      <button className="btn btn-ghost btn-sm" type="button" onClick={() => setPendingVoice(null)}>
                        Batal
                      </button>
                    </div>
                  </div>
                )}

                {stickerOpen && (
                  <div className="sticker-picker" role="group" aria-label="Pilih stiker">
                    {STICKERS.map((sticker) => (
                      <button
                        key={sticker}
                        type="button"
                        className="sticker-btn"
                        onClick={() => void send({ kind: 'sticker', sticker, text: 'Stiker' })}
                        aria-label={`Kirim stiker ${sticker}`}
                      >
                        {sticker}
                      </button>
                    ))}
                  </div>
                )}

                <div className="chat-tools">
                  <button
                    className={`btn btn-sm btn-ghost ${stickerOpen ? 'active' : ''}`}
                    type="button"
                    onClick={() => setStickerOpen((value) => !value)}
                    aria-pressed={stickerOpen}
                  >
                    😊 Stiker
                  </button>
                  <button
                    className={`btn btn-sm ${recording ? 'btn-danger' : 'btn-ghost'}`}
                    type="button"
                    onClick={() => (recording ? stopRecording() : void startRecording())}
                  >
                    <Icon name="mic" size={14} />{' '}
                    {recording ? `Stop (${seconds}s)` : 'Voice note'}
                  </button>
                </div>

                <form
                  className="lan-compose"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send();
                  }}
                >
                  <input
                    value={draft}
                    onChange={(event) => handleDraftChange(event.target.value)}
                    onBlur={stopOwnTyping}
                    placeholder="Tulis pesan ke perangkat lain…"
                    maxLength={500}
                    aria-label="Pesan chat"
                  />
                  <button className="btn btn-primary btn-sm" type="submit" disabled={!draft.trim() || sending}>
                    <Icon name="share" size={14} /> Kirim
                  </button>
                </form>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
      )}

      <CallOverlay
        call={call.call}
        localStream={call.localStream}
        remoteStream={call.remoteStream}
        muted={call.muted}
        cameraOff={call.cameraOff}
        onAccept={() => void call.accept()}
        onReject={call.reject}
        onHangUp={call.hangUp}
        onToggleMute={call.toggleMute}
        onToggleCamera={call.toggleCamera}
      />
      <ChatDeleteDialog
        open={deleteIds !== null}
        count={deleteIds?.length ?? 0}
        mode="lan"
        busy={deleteBusy}
        onClose={() => {
          if (!deleteBusy) setDeleteIds(null);
        }}
        onDeleteForMe={() => void confirmDelete('me')}
        onDeleteForAll={() => void confirmDelete('all')}
      />
    </>
  );
}
