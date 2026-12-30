import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import type { StampCard } from '../types';
import { Icon } from './Icons';
import { copyText, downloadDataUrl } from '../lib/download';
import { decodeQrisImage } from '../lib/qris';
import { notifyEvent } from '../lib/notify';
import { renderQrDataUrl } from '../lib/qrRender';
import {
  addDaysKey,
  isStampExpired,
  printStampCard,
  readStampToken,
  renderStampCardDataUrl,
  stampCardUrl,
  stampGoal,
  stampProgress,
  stampWhatsAppMessage,
  todayStampKey,
} from '../lib/stamp';
import { isValidPhone, waLink } from '../lib/whatsapp';

type DetectorResult = { rawValue: string };
type BarcodeDetectorLike = { detect(source: CanvasImageSource): Promise<DetectorResult[]> };
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;
/** Jarak minimal sebelum token yang sama boleh menambah stempel lagi (ms). */
const SCAN_COOLDOWN = 4000;
const SCAN_INTERVAL = 400;

/**
 * Kartu stempel pelanggan (opsional, dari layar kasir).
 *
 * Alur: kasir membuat kartu dengan nama, nomor telepon, dan kadaluarsa → kartu
 * dicetak/dibagikan (QR) → saat pelanggan kembali, QR kartu dipindai atau
 * gambarnya diunggah untuk menambah satu stempel → kartu penuh bisa ditukar
 * hadiah. Struk ikut mencetak QR kartu berisi jumlah stempel terakhir.
 */
export function StampCardModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    settings,
    stampCards,
    activeStampCardId,
    setActiveStampCard,
    createStampCard,
    deleteStampCard,
    addStamp,
    redeemStamp,
    updateSettings,
  } = useStore();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  const [hit, setHit] = useState(-1);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [camera, setCamera] = useState<'idle' | 'starting' | 'live' | 'error' | 'unsupported'>('idle');
  const [scanInfo, setScanInfo] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  // Info stempel yang siap dikirim ke WhatsApp pelanggan bila tab diblokir browser.
  const [pendingWa, setPendingWa] = useState<{ phone: string; text: string; label: string } | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState({
    stampTitle: settings.stampTitle,
    stampGoal: settings.stampGoal,
    stampReward: settings.stampReward,
    stampValidityDays: settings.stampValidityDays,
    stampColor1: settings.stampColor1,
    stampColor2: settings.stampColor2,
    stampNote: settings.stampNote,
  });
  const fileRef = useRef<HTMLInputElement | null>(null);
  const hitTimer = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimer = useRef<number | null>(null);
  const scanBusy = useRef(false);
  const lastHit = useRef<{ token: string; at: number }>({ token: '', at: 0 });

  const goal = stampGoal(settings);
  const activeCard = stampCards.find((card) => card.id === activeStampCardId) ?? null;
  const filled = activeCard ? stampProgress(activeCard, settings) : 0;
  const expired = activeCard ? isStampExpired(activeCard) : false;
  const full = filled >= goal;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return stampCards.slice(0, 20);
    return stampCards
      .filter((card) => card.name.toLowerCase().includes(term) || card.phone.includes(term) || card.token.toLowerCase().includes(term))
      .slice(0, 20);
  }, [stampCards, search]);

  useEffect(() => {
    if (!open) return;
    setName('');
    setPhone('');
    setExpiresAt(addDaysKey(settings.stampValidityDays));
    setNotice('');
    setError('');
    setTokenInput('');
    setSearch('');
    setPendingWa(null);
    setHit(-1);
    setEditOpen(false);
    setDraft({
      stampTitle: settings.stampTitle,
      stampGoal: settings.stampGoal,
      stampReward: settings.stampReward,
      stampValidityDays: settings.stampValidityDays,
      stampColor1: settings.stampColor1,
      stampColor2: settings.stampColor2,
      stampNote: settings.stampNote,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // QR kartu aktif dibuat ulang setiap token berubah.
  useEffect(() => {
    let cancelled = false;
    setQr('');
    if (!open || !activeCard) return;
    void (async () => {
      try {
        const image = await renderQrDataUrl(stampCardUrl(activeCard.token), 360, {
          margin: 1,
          color1: '#111827',
        });
        if (!cancelled) setQr(image);
      } catch {
        if (!cancelled) setQr('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, activeCard]);

  useEffect(() => {
    return () => {
      if (hitTimer.current !== null) window.clearTimeout(hitTimer.current);
      stopScan();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Kamera ikut berhenti saat modal ditutup supaya lampu kamera tidak menyala terus.
  useEffect(() => {
    if (!open) stopScan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  function flashNotice(message: string, tone: 'ok' | 'warn' = 'ok') {
    setNotice(message);
    if (tone === 'warn') setError('');
  }

  function animate(index: number) {
    setHit(index);
    if (hitTimer.current !== null) window.clearTimeout(hitTimer.current);
    hitTimer.current = window.setTimeout(() => setHit(-1), 900);
  }

  /**
   * Buka chat WhatsApp berisi info stempel. Browser hanya mengizinkan tab baru
   * dari klik pengguna, jadi bila diblokir (mis. hasil pindai kamera) pesannya
   * disimpan dan tombol manual ditampilkan.
   */
  function openWaChat(target: { phone: string; text: string }): boolean {
    try {
      const tab = window.open(waLink(target.phone, target.text), '_blank');
      if (!tab) return false;
      try {
        tab.opener = null;
      } catch {
        /* sebagian browser melarang set opener */
      }
      return true;
    } catch {
      return false;
    }
  }

  function notifyStampByWhatsApp(card: StampCard) {
    if (settings.stampWaEnabled === false) return;
    const phone = (card.phone || '').trim();
    if (!isValidPhone(phone)) return;
    const text = stampWhatsAppMessage(settings, card);
    const label = card.name || card.token;
    if (openWaChat({ phone, text })) {
      setPendingWa(null);
      return;
    }
    setPendingWa({ phone, text, label });
    setError('Tab WhatsApp diblokir browser. Izinkan pop-up, lalu kirim info stempel lewat tombol di bawah.');
  }

  function handleStamp(raw: string) {
    const result = addStamp(raw);
    setTokenInput('');
    if (!result.ok) {
      flashNotice(result.message, 'warn');
      notifyEvent({ title: 'Stempel gagal', message: result.message, tone: 'warning', motion: 'alert', tag: 'stamp' });
      return;
    }
    if (result.card) notifyStampByWhatsApp(result.card);
    const count = result.card ? stampProgress(result.card, settings) : 0;
    animate(Math.max(0, count - 1));
    flashNotice(result.message);
    notifyEvent({
      title: result.full ? 'Kartu stempel penuh 🎉' : 'Stempel ditambahkan',
      message: result.card?.stamps
        ? `${result.message}${result.full ? ` Hadiah siap: ${settings.stampReward}.` : ''}`
        : result.message,
      tone: result.full ? 'success' : 'info',
      motion: result.full ? 'happy' : 'alert',
      tag: 'stamp',
    });
  }

  function submitCard() {
    setError('');
    if (!name.trim()) {
      setError('Nama pelanggan wajib diisi.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 8) {
      setError('Nomor telepon minimal 8 angka.');
      return;
    }
    if (!expiresAt) {
      setError('Tanggal kadaluarsa kartu wajib diisi.');
      return;
    }
    if (expiresAt <= todayStampKey()) {
      setError('Tanggal kadaluarsa harus setelah hari ini.');
      return;
    }
    const card = createStampCard({ name, phone, expiresAt });
    setName('');
    setPhone('');
    setNotice(`Kartu ${card.name} dibuat. Cetak atau bagikan QR-nya ke pelanggan.`);
    notifyEvent({
      title: 'Kartu stempel dibuat',
      message: `${card.name} • ${card.token} • berlaku sampai ${card.expiresAt}.`,
      tone: 'success',
      motion: 'happy',
      tag: 'stamp',
    });
  }

  function stopScan() {
    if (scanTimer.current !== null) {
      window.clearInterval(scanTimer.current);
      scanTimer.current = null;
    }
    scanBusy.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera('idle');
    setScanInfo('');
  }

  /**
   * Pemindai QR kartu real-time: kamera membaca frame terus-menerus, lalu token
   * dicocokkan dengan kartu yang sudah dibuat. Stempel langsung ditambahkan saat
   * QR terbaca dan berhenti menduplikasi token yang sama selama beberapa detik.
   */
  async function startScan() {
    if (camera === 'live' || camera === 'starting') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('unsupported');
      setError('Browser ini tidak menyediakan kamera. Unggah gambar QR kartu atau ketik tokennya.');
      return;
    }
    setCamera('starting');
    setError('');
    setNotice('');
    setScanInfo('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      setCamera('live');
      setScanInfo('Kamera aktif — arahkan ke QR kartu');

      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
      const qrDecoder = detector ? null : (await import('jsqr')).default;
      const canvas = document.createElement('canvas');

      scanTimer.current = window.setInterval(() => {
        void (async () => {
          const target = videoRef.current;
          if (!target || target.readyState < 2 || scanBusy.current) return;
          scanBusy.current = true;
          try {
            let raw = '';
            if (detector) {
              const results = await detector.detect(target);
              raw = results.find((item) => item.rawValue?.trim())?.rawValue ?? '';
            } else if (qrDecoder && target.videoWidth > 0) {
              const scale = Math.min(1, 720 / Math.max(target.videoWidth, target.videoHeight));
              canvas.width = Math.max(1, Math.round(target.videoWidth * scale));
              canvas.height = Math.max(1, Math.round(target.videoHeight * scale));
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (!ctx) return;
              ctx.drawImage(target, 0, 0, canvas.width, canvas.height);
              const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
              raw =
                qrDecoder(frame.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' })?.data ?? '';
            }
            if (!raw) return;

            const token = readStampToken(raw);
            if (!token) {
              setScanInfo('QR terbaca, tetapi bukan QR kartu stempel toko ini.');
              return;
            }
            if (!stampCards.some((card) => card.token === token)) {
              setScanInfo(`QR ${token} bukan kartu yang tersimpan di perangkat ini.`);
              return;
            }
            const now = Date.now();
            if (lastHit.current.token === token && now - lastHit.current.at < SCAN_COOLDOWN) return;
            lastHit.current = { token, at: now };
            handleStamp(token);
            setScanInfo(`QR ${token} terbaca — stempel diproses.`);
          } catch {
            /* frame berikutnya dicoba lagi */
          } finally {
            scanBusy.current = false;
          }
        })();
      }, SCAN_INTERVAL);
    } catch {
      setCamera('error');
      setError(
        'Kamera tidak dapat diakses (izin ditolak atau tidak ada perangkat). Unggah gambar QR kartu atau ketik tokennya.',
      );
    }
  }

  async function onPickImage(file: File | null) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const raw = await decodeQrisImage(file);
      const token = readStampToken(raw);
      if (!token) {
        setError('QR pada gambar bukan kartu stempel toko ini.');
        return;
      }
      handleStamp(token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function printCard(card: StampCard) {
    try {
      await printStampCard(settings, card);
      flashNotice(`Kartu ${card.name || card.token} disiapkan untuk printer.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function downloadCard(card: StampCard) {
    try {
      const image = await renderStampCardDataUrl(settings, card);
      await downloadDataUrl(image, `kartu-stempel-${card.token}.png`);
      flashNotice('Gambar kartu stempel diunduh.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function downloadQr(card: StampCard) {
    try {
      const image = await renderQrDataUrl(stampCardUrl(card.token), 512, { margin: 2, color1: '#111827' });
      await downloadDataUrl(image, `kartu-stempel-${card.token}.png`);
      flashNotice('Gambar QR kartu diunduh.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  /**
   * Bagikan kartu: utamakan file gambar PNG lewat share sheet (bisa langsung
   * dikirim di WhatsApp/chat), lalu cadangan tautan, lalu salin teks.
   */
  async function shareCard(card: StampCard) {
    if (sharing) return;
    setSharing(true);
    try {
      const url = stampCardUrl(card.token);
      const title = settings.stampTitle || 'Kartu Stempel';
      const text = `${title} ${settings.name} • ${card.name} • ${card.stamps}/${goal} stempel`;
      if (navigator.share) {
        if (typeof navigator.canShare === 'function') {
          try {
            const image = await renderStampCardDataUrl(settings, card);
            const blob = await (await fetch(image)).blob();
            const file = new File([blob], `kartu-stempel-${card.token}.png`, { type: 'image/png' });
            if (navigator.canShare({ files: [file] })) {
              try {
                await navigator.share({ files: [file], title, text });
                flashNotice('Kartu dibagikan sebagai gambar.');
                return;
              } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') return;
                /* share file gagal — coba bagikan tautan */
              }
            }
          } catch {
            /* gambar gagal dibuat — coba bagikan tautan */
          }
        }
        try {
          await navigator.share({ title, text, url });
          flashNotice('Kartu dibagikan.');
          return;
        } catch {
          /* pengguna membatalkan atau berbagi tidak didukung */
        }
      }
      const copied = await copyText(`${text}\n${url}`);
      flashNotice(
        copied ? 'Tautan kartu disalin untuk dibagikan.' : 'Gagal menyalin. Salin tautan di bawah secara manual.',
      );
    } finally {
      setSharing(false);
    }
  }

  function saveDraft() {
    const nextGoal = Math.max(1, Math.min(50, Math.round(Number(draft.stampGoal) || 10)));
    updateSettings({
      stampTitle: draft.stampTitle.trim() || 'Kartu Stempel',
      stampGoal: nextGoal,
      stampReward: draft.stampReward.trim(),
      stampValidityDays: Math.max(1, Math.min(3650, Math.round(Number(draft.stampValidityDays) || 90))),
      stampColor1: draft.stampColor1,
      stampColor2: draft.stampColor2,
      stampNote: draft.stampNote,
    });
    setEditOpen(false);
    flashNotice('Pengaturan kartu stempel disimpan.');
  }

  const cardStyle = {
    backgroundImage: `linear-gradient(135deg, ${settings.stampColor1}, ${settings.stampColor2})`,
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg stamp-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Kartu Stempel</div>
            <div className="modal-sub">Cetak, pindai, dan tukar hadiah pelanggan • offline di perangkat ini</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup kartu stempel">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body stamp-body">
          {!settings.stampEnabled ? (
            <div className="stamp-off">
              <Icon name="note" size={22} />
              <strong>Kartu stempel belum aktif</strong>
              <p>Aktifkan untuk mencetak kartu pelanggan, memindai QR kartu, dan menampilkan QR stempel di struk.</p>
              <button className="btn btn-primary" onClick={() => updateSettings({ stampEnabled: true })}>
                <Icon name="check" size={15} /> Aktifkan kartu stempel
              </button>
            </div>
          ) : (
            <div className="stamp-grid">
              <section className="stamp-main">
                {activeCard ? (
                  <>
                    <div className="stamp-card" style={cardStyle}>
                      <div className="stamp-card-head">
                        <span>{settings.stampTitle || 'Kartu Stempel'}</span>
                        <span className="stamp-card-store">{settings.name}</span>
                      </div>
                      <div className="stamp-card-body">
                        <div
                          className="stamp-slots"
                          style={{ ['--stamp-cols' as string]: String(Math.min(5, Math.max(2, goal))) }}
                        >
                          {Array.from({ length: goal }, (_, index) => {
                            const done = index < filled;
                            return (
                              <span
                                key={index}
                                className={`stamp-slot ${done ? 'done' : ''} ${index === hit ? 'hit' : ''}`}
                                aria-label={`Stempel ${index + 1}${done ? ' terisi' : ' kosong'}`}
                              >
                                {done ? '★' : index + 1}
                              </span>
                            );
                          })}
                        </div>
                        {qr && <img className="stamp-card-qr" src={qr} alt={`QR kartu ${activeCard.token}`} />}
                      </div>
                      <div className="stamp-card-foot">
                        <span>
                          <strong>{activeCard.name || 'Pelanggan'}</strong>
                          <br />
                          {activeCard.phone || '-'}
                        </span>
                        <span className="stamp-card-expiry">
                          {expired ? 'Kadaluarsa' : `s/d ${activeCard.expiresAt}`}
                          <br />
                          <span className="mono">{activeCard.token}</span>
                        </span>
                      </div>
                    </div>

                    <div className="stamp-meta">
                      <span className={`badge ${expired ? 'badge-amber' : full ? 'badge-green' : 'badge-blue'}`}>
                        {expired ? 'Kadaluarsa' : full ? 'Hadiah siap' : `${filled}/${goal} stempel`}
                      </span>
                      <span className="muted">{settings.stampReward || 'Hadiah belum diatur'}</span>
                      {activeCard.redeemed > 0 && <span className="muted">• {activeCard.redeemed}× hadiah ditukar</span>}
                    </div>

                    <div className="stamp-actions">
                      <button
                        className="btn btn-primary"
                        onClick={() => {
                          if (camera === 'live' || camera === 'starting') stopScan();
                          else void startScan();
                        }}
                        disabled={expired}
                        title="Pindai QR kartu secara real-time lewat kamera"
                      >
                        <Icon name="camera" size={15} />{' '}
                        {camera === 'starting'
                          ? 'Membuka kamera…'
                          : camera === 'live'
                            ? 'Hentikan kamera'
                            : 'Scan QR real-time'}
                      </button>
                      <button
                        className="btn btn-soft motion-action motion-upload"
                        onClick={() => fileRef.current?.click()}
                        disabled={busy || expired}
                        title="Pilih foto QR kartu dari galeri"
                      >
                        <Icon name="upload" size={15} /> {busy ? 'Membaca QR…' : 'Unggah gambar QR'}
                      </button>
                      <button
                        className="btn btn-soft"
                        onClick={() => void printCard(activeCard)}
                      >
                        <Icon name="receipt" size={15} /> Cetak kartu
                      </button>
                      <button
                        className="btn btn-ghost motion-action motion-download"
                        onClick={() => void downloadCard(activeCard)}
                        title="Unduh gambar kartu stempel (PNG)"
                      >
                        <Icon name="download" size={15} /> Unduh kartu
                      </button>
                      <button className="btn btn-ghost motion-action motion-download" onClick={() => void downloadQr(activeCard)}>
                        <Icon name="download" size={15} /> Unduh QR
                      </button>
                      <button
                        className="btn btn-ghost motion-action motion-share"
                        onClick={() => void shareCard(activeCard)}
                        disabled={sharing}
                        title="Bagikan gambar kartu stempel, atau tautannya bila gambar tidak didukung"
                      >
                        <Icon name="share" size={15} /> {sharing ? 'Menyiapkan…' : 'Bagikan'}
                      </button>
                      {full && (
                        <button
                          className="btn btn-soft"
                          onClick={() => {
                            const result = redeemStamp(activeCard.id);
                            flashNotice(result.message, result.ok ? 'ok' : 'warn');
                            if (result.ok) {
                              notifyEvent({
                                title: 'Hadiah ditukar',
                                message: result.message,
                                tone: 'success',
                                motion: 'happy',
                                tag: 'stamp',
                              });
                            }
                          }}
                        >
                          <Icon name="check" size={15} /> Tukar hadiah
                        </button>
                      )}
                    </div>

                    {camera !== 'idle' && (
                      <div className="stamp-scan">
                        <div className={`scan-frame ${camera === 'live' ? 'live' : ''}`}>
                          <video ref={videoRef} muted playsInline />
                          {camera !== 'live' && (
                            <div className="scan-placeholder">
                              <div className="scan-placeholder-icon">
                                <Icon name="scan" size={26} />
                              </div>
                              <strong>
                                {camera === 'starting'
                                  ? 'Membuka kamera…'
                                  : camera === 'unsupported'
                                    ? 'Kamera tidak tersedia'
                                    : 'Kamera gagal dibuka'}
                              </strong>
                              <span>
                                {camera === 'error' || camera === 'unsupported'
                                  ? 'Gunakan tombol “Unggah gambar QR” atau ketik token kartu di bawah.'
                                  : 'Izinkan akses kamera, lalu arahkan ke QR kartu stempel.'}
                              </span>
                            </div>
                          )}
                          {camera === 'live' && <span className="scan-line" />}
                          {camera === 'live' && scanInfo && (
                            <span className="scan-detect-badge">{scanInfo}</span>
                          )}
                        </div>
                        <span className="field-note">
                          Pemindaian berjalan terus-menerus: stempel bertambah otomatis begitu QR kartu yang
                          sudah dibuat terbaca, tanpa menekan tombol lagi.
                        </span>
                      </div>
                    )}

                    <div className="stamp-token-row">
                      <input
                        value={tokenInput}
                        onChange={(event) => setTokenInput(event.target.value.toUpperCase())}
                        placeholder="Atau ketik token kartu, mis. STP-7K2M9Q"
                        aria-label="Token kartu stempel"
                      />
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          if (!tokenInput.trim()) {
                            setError('Isi token kartu terlebih dahulu.');
                            return;
                          }
                          handleStamp(tokenInput);
                        }}
                      >
                        Tambah stempel
                      </button>
                    </div>

                    <div className="stamp-link mono">{stampCardUrl(activeCard.token)}</div>
                    <button
                      className="link-btn"
                      onClick={() => void deleteStampCard(activeCard.id)}
                      type="button"
                    >
                      Hapus kartu ini
                    </button>
                  </>
                ) : (
                  <div className="empty small">Belum ada kartu aktif. Buat kartu baru di samping.</div>
                )}

                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(event) => void onPickImage(event.target.files?.[0] ?? null)}
                />

                {pendingWa && (
                  <div className="stamp-wa-pending">
                    <span>
                      <Icon name="share" size={14} /> Info stempel untuk <strong>{pendingWa.label}</strong> siap
                      dikirim ke WhatsApp.
                    </span>
                    <div className="stamp-wa-pending-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => {
                          if (openWaChat(pendingWa)) {
                            setPendingWa(null);
                            setError('');
                            flashNotice(`Chat WhatsApp info stempel untuk ${pendingWa.label} dibuka.`);
                          }
                        }}
                      >
                        <Icon name="share" size={13} /> Buka chat WhatsApp
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setPendingWa(null)}
                      >
                        Lewati
                      </button>
                    </div>
                  </div>
                )}

                {notice && <div className="alert alert-success">{notice}</div>}
                {error && <div className="alert alert-danger">{error}</div>}
              </section>

              <aside className="stamp-side">
                <div className="stamp-form">
                  <strong>Kartu baru</strong>
                  <label className="field">
                    <span>Nama pelanggan</span>
                    <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Mis. Sinta" maxLength={40} />
                  </label>
                  <label className="field">
                    <span>Nomor telepon</span>
                    <input
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      inputMode="tel"
                      placeholder="0812xxxxxxx"
                      maxLength={20}
                    />
                  </label>
                  <label className="field">
                    <span>Kadaluarsa kartu</span>
                    <input type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
                  </label>
                  <button className="btn btn-primary btn-block" onClick={submitCard}>
                    <Icon name="plus" size={15} /> Buat kartu
                  </button>
                </div>

                <div className="stamp-form">
                  <div className="stamp-form-head">
                    <strong>Kustom kartu</strong>
                    <button className="link-btn" onClick={() => setEditOpen((value) => !value)} type="button">
                      {editOpen ? 'Tutup' : 'Ubah'}
                    </button>
                  </div>
                  {editOpen ? (
                    <>
                      <label className="field">
                        <span>Judul kartu</span>
                        <input
                          value={draft.stampTitle}
                          onChange={(event) => setDraft({ ...draft, stampTitle: event.target.value })}
                          maxLength={40}
                        />
                      </label>
                      <div className="stamp-two">
                        <label className="field">
                          <span>Target stempel</span>
                          <input
                            inputMode="numeric"
                            value={draft.stampGoal}
                            onChange={(event) =>
                              setDraft({ ...draft, stampGoal: Number(event.target.value.replace(/\D/g, '')) || 0 })
                            }
                          />
                        </label>
                        <label className="field">
                          <span>Masa berlaku (hari)</span>
                          <input
                            inputMode="numeric"
                            value={draft.stampValidityDays}
                            onChange={(event) =>
                              setDraft({ ...draft, stampValidityDays: Number(event.target.value.replace(/\D/g, '')) || 0 })
                            }
                          />
                        </label>
                      </div>
                      <label className="field">
                        <span>Hadiah</span>
                        <input
                          value={draft.stampReward}
                          onChange={(event) => setDraft({ ...draft, stampReward: event.target.value })}
                          placeholder="Mis. 1 Kopi Susu gratis"
                          maxLength={60}
                        />
                      </label>
                      <div className="stamp-two">
                        <label className="field">
                          <span>Warna 1</span>
                          <input
                            type="color"
                            value={draft.stampColor1}
                            onChange={(event) => setDraft({ ...draft, stampColor1: event.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>Warna 2</span>
                          <input
                            type="color"
                            value={draft.stampColor2}
                            onChange={(event) => setDraft({ ...draft, stampColor2: event.target.value })}
                          />
                        </label>
                      </div>
                      <label className="stamp-wa-row">
                        <input
                          type="checkbox"
                          checked={settings.stampWaEnabled !== false}
                          onChange={(event) => updateSettings({ stampWaEnabled: event.target.checked })}
                        />
                        <span>
                          <strong>Auto kirim info stempel ke WhatsApp</strong>
                          <small>
                            Setiap stempel bertambah, chat WhatsApp berisi progres stempel dibuka untuk nomor
                            pelanggan agar catatannya transparan.
                          </small>
                        </span>
                      </label>
                      <label className="field">
                        <span>Syarat singkat</span>
                        <textarea
                          rows={2}
                          value={draft.stampNote}
                          onChange={(event) => setDraft({ ...draft, stampNote: event.target.value })}
                          maxLength={160}
                        />
                      </label>
                      <button className="btn btn-primary btn-block" onClick={saveDraft}>
                        Simpan pengaturan
                      </button>
                    </>
                  ) : (
                    <small className="field-note">
                      {settings.stampTitle} • {goal} stempel → {settings.stampReward || 'hadiah'} • berlaku{' '}
                      {settings.stampValidityDays} hari
                    </small>
                  )}
                </div>

                <div className="stamp-list">
                  <div className="stamp-form-head">
                    <strong>Daftar kartu</strong>
                    <span className="badge badge-gray">{stampCards.length}</span>
                  </div>
                  <input
                    className="stamp-search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Cari nama / telepon / token"
                    aria-label="Cari kartu stempel"
                  />
                  {filtered.length === 0 ? (
                    <small className="field-note">Belum ada kartu tersimpan.</small>
                  ) : (
                    filtered.map((card) => (
                      <button
                        key={card.id}
                        className={`stamp-row ${card.id === activeStampCardId ? 'active' : ''}`}
                        onClick={() => setActiveStampCard(card.id)}
                      >
                        <span className="stamp-row-main">
                          <strong>{card.name || 'Pelanggan'}</strong>
                          <small>
                            {card.phone || '-'} • {stampProgress(card, settings)}/{goal}
                            {isStampExpired(card) ? ' • kadaluarsa' : ''}
                          </small>
                        </span>
                        <span className="stamp-row-token mono">{card.token}</span>
                      </button>
                    ))
                  )}
                </div>
              </aside>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
