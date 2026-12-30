import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { StoreSettings } from '../types';
import { useStore } from '../state/store';
import { BUSINESS_MODES, MODE_SETTING_KEYS } from '../lib/businessModes';
import { cleanPayload, decodeQrisImage, readQrisInfo, sampleStaticQris, validateQris } from '../lib/qris';
import { formatDateTime, parseNumber } from '../lib/format';
import { Icon } from '../components/Icons';
import { QrImage } from '../components/QrImage';
import { DEFAULT_QRIS_LOGO, DEFAULT_QRIS_LOGO_SIZE, QR_COLOR_PRESETS } from '../lib/qrRender';
import { DEFAULT_GIVEAWAY_MESSAGE, isGiveawayUrl, normalizeGiveawayUrl } from '../lib/giveaway';
import { speakNotification } from '../lib/voice';
import {
  disablePushSubscription,
  pushPermission,
  pushSubscriptionState,
  requestPushPermission,
  sendPush,
  type PushPermission,
} from '../lib/push';
import { notifyLight } from '../lib/notyf';
import { sweetAlert } from '../lib/sweet';
import { BackendCard } from '../components/BackendCard';
import { DriveBackupCard } from '../components/DriveBackupCard';
import { notifyEvent } from '../lib/notify';
import {
  ACCENT_PRESETS,
  GLASS_DEFAULT_1,
  GLASS_DEFAULT_2,
  GLASS_GRADIENTS,
  SURFACE_TONES,
  glassGradient,
  glassImageLayer,
  normalizeAccent,
  normalizeHex,
} from '../lib/theme';
import { menuMirrorUrl } from '../lib/mirror';
import { prepareGlassImage } from '../lib/glassImage';
import { DetectionPanel } from '../components/DetectionPanel';
import { DEFAULT_LAUNDRY_WA_TEMPLATE } from '../lib/laundry';
import { PrinterPanel } from '../components/PrinterPanel';
import { printerConnectionLabel, printerGuidance } from '../lib/printer';
import { AccountPanel } from '../components/AccountPanel';
import {
  enterFullscreen,
  exitFullscreen,
  openChildWindow,
  isFullscreenSupported,
  isStandaloneDisplay,
} from '../lib/fullscreen';
import {
  DEFAULT_RECEIPT_ACCENT,
  RECEIPT_TEMPLATES,
  receiptAccentOf,
  receiptTemplateOf,
} from '../lib/thermal';

const RECEIPT_ACCENTS = ['#111827', '#1d4ed8', '#0f766e', '#7a4a21', '#b91c1c'];

const SHAPE_LABEL: Record<string, string> = {
  square: 'Kotak',
  rounded: 'Membulat',
  dots: 'Titik',
  classy: 'Klasik',
};

export function SettingsPage() {
  const { settings, updateSettings, resetAll, resetTransactions, transactions, products } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(settings);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [qrisMessage, setQrisMessage] = useState('');
  const [pushPerm, setPushPerm] = useState<PushPermission>(() => pushPermission());
  const [pushNote, setPushNote] = useState('');
  const [pushSub, setPushSub] = useState({ supported: false, subscribed: false, endpoint: '', vapidConfigured: false });
  const [qrisError, setQrisError] = useState('');
  const [payloadInput, setPayloadInput] = useState('');
  const [giveaway, setGiveaway] = useState({
    enabled: settings.giveawayEnabled,
    url: settings.giveawayUrl,
    message: settings.giveawayMessage,
    mirrorOpen: settings.giveawayMirrorOpen,
  });
  const [giveawaySaved, setGiveawaySaved] = useState('');
  const [voiceNote, setVoiceNote] = useState('');
  const [bannerNote, setBannerNote] = useState('');
  const [fullscreenNote, setFullscreenNote] = useState('');
  // Daftar banner aktif: menuBanners baru, atau menuBanner lama (data satu gambar).
  const banners = settings.menuBanners?.length
    ? settings.menuBanners
    : settings.menuBanner
      ? [settings.menuBanner]
      : [];
  const glassImageRef = useRef<HTMLInputElement>(null);
  const [glassImageNote, setGlassImageNote] = useState('');
  const [glassImageError, setGlassImageError] = useState('');
  const [glassImageBusy, setGlassImageBusy] = useState(false);

  async function uploadGlassImage(file: File | undefined) {
    if (!file) return;
    setGlassImageBusy(true);
    setGlassImageNote('');
    setGlassImageError('');
    try {
      const prepared = await prepareGlassImage(file);
      updateSettings({ glassImage: prepared.dataUrl });
      setGlassImageNote(
        `Gambar latar ${prepared.width}×${prepared.height} dipasang dan tampil utuh menyesuaikan layar perangkat. Aktif saat efek kaca menyala.`,
      );
    } catch (err) {
      setGlassImageError((err as Error).message);
    } finally {
      setGlassImageBusy(false);
      if (glassImageRef.current) glassImageRef.current.value = '';
    }
  }

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    let alive = true;
    void pushSubscriptionState().then((state) => {
      if (!alive) return;
      setPushPerm(state.permission);
      setPushSub({
        supported: state.supported,
        subscribed: state.subscribed,
        endpoint: state.endpoint,
        vapidConfigured: state.vapidConfigured,
      });
    });
    return () => {
      alive = false;
    };
  }, [pushPerm, settings.pushVapidPublicKey, settings.pushEnabled]);

  useEffect(() => {
    setGiveaway({
      enabled: settings.giveawayEnabled,
      url: settings.giveawayUrl,
      message: settings.giveawayMessage,
      mirrorOpen: settings.giveawayMirrorOpen,
    });
  }, [
    settings.giveawayEnabled,
    settings.giveawayUrl,
    settings.giveawayMessage,
    settings.giveawayMirrorOpen,
  ]);

  const giveawayActive = settings.giveawayEnabled && isGiveawayUrl(settings.giveawayUrl);

  const qrisCheck = settings.staticQris ? validateQris(settings.staticQris) : null;
  const transferReady = Boolean(
    settings.transferName.trim() && settings.transferBank.trim() && settings.transferNumber.trim(),
  );
  const qrisInfo = settings.staticQris ? readQrisInfo(settings.staticQris) : null;
  const receiptAccent = receiptAccentOf(settings);
  const receiptTemplate = receiptTemplateOf(settings);
  const receiptTemplateMeta =
    RECEIPT_TEMPLATES.find((option) => option.value === receiptTemplate) ?? RECEIPT_TEMPLATES[0];
  const activeBusinessModes = BUSINESS_MODES.filter((mode) => settings[MODE_SETTING_KEYS[mode.id]]);
  const activeBusinessModeCount = activeBusinessModes.length;
  const rentalFnbActive = settings.rentalEnabled && settings.rentalFnBEnabled;
  const activeUsahaModes: string[] = [
    ...activeBusinessModes.map((mode) => mode.shortLabel),
    ...(settings.rentalEnabled ? ['Rental & Penginapan'] : []),
    ...(rentalFnbActive ? ['F&B Sesi/Kamar'] : []),
  ];
  const activeUsahaCount = activeUsahaModes.length;
  const hasExtraFeature =
    settings.wholesaleEnabled || settings.rentalEnabled || rentalFnbActive || activeBusinessModeCount > 0;
  const laundryPreview = (settings.laundryWaTemplate?.trim() || DEFAULT_LAUNDRY_WA_TEMPLATE)
    .replace(/\{\{\s*nama\s*\}\}|\{\s*nama\s*\}|\[nama\]/gi, 'Siti')
    .replace(/\{\{\s*nomor\s*\}\}|\{\s*nomor\s*\}|\[nomor\]/gi, 'A-007')
    .replace(/\{\{\s*toko\s*\}\}|\{\s*toko\s*\}|\[toko\]/gi, settings.name.trim() || 'toko kami')
    .replace(/\{\{\s*total\s*\}\}|\{\s*total\s*\}|\[total\]/gi, 'Rp 25.000')
    .replace(/\{\{\s*status\s*\}\}|\{\s*status\s*\}|\[status\]/gi, 'Siap diambil')
  const pushStatus =
    pushPerm === 'granted'
      ? 'diizinkan'
      : pushPerm === 'denied'
        ? 'diblokir browser'
        : pushPerm === 'unsupported'
          ? 'tidak didukung'
          : 'belum diminta';

  /** Switch notifikasi push: meminta izin browser sebelum mengaktifkan. */
  async function refreshPushState(perm: PushPermission) {
    const state = await pushSubscriptionState();
    setPushPerm(perm);
    setPushSub({
      supported: state.supported,
      subscribed: state.subscribed,
      endpoint: state.endpoint,
      vapidConfigured: state.vapidConfigured,
    });
  }

  async function togglePush() {
    setPushNote('');
    if (settings.pushEnabled) {
      updateSettings({ pushEnabled: false });
      void disablePushSubscription();
      setPushNote('Notifikasi push dimatikan dan langganan Web Push dilepas.');
      notifyLight('Notifikasi push dimatikan.', 'info');
      return;
    }
    const perm = await requestPushPermission();
    await refreshPushState(perm);
    if (perm === 'granted') {
      updateSettings({ pushEnabled: true });
      setPushNote(
        'Notifikasi push aktif. Pesanan baru & pesanan siap diambil dikirim lewat service worker ke bagian atas layar HP dan layar kunci.',
      );
      notifyLight('Notifikasi push aktif.', 'success');
      return;
    }
    if (perm === 'denied') {
      setPushNote(
        'Izin notifikasi diblokir. Buka pengaturan situs di browser (ikon gembok) → Notifikasi → Izinkan, lalu coba lagi.',
      );
      notifyLight('Izin notifikasi diblokir browser.', 'danger');
      return;
    }
    if (perm === 'unsupported') {
      setPushNote('Browser ini tidak mendukung notifikasi. Coba Chrome, Edge, atau Safari iOS 16.4+.');
      void sweetAlert(
        'Notifikasi tidak didukung',
        'Browser ini belum mendukung Notifications API. Coba Chrome, Edge, atau Safari iOS 16.4+ yang dipasang ke Layar Utama.',
        'warning',
      );
      return;
    }
    setPushNote('Izin notifikasi belum diberikan, jadi push tetap nonaktif.');
  }

  /** Uji cepat SweetAlert2 dan Notyf dari Pengaturan. */
  function testSweetAlert() {
    void sweetAlert(
      'SweetAlert2 aktif',
      'Popup peringatan penting seperti koneksi internet terputus memakai SweetAlert2 dengan tema aplikasi.',
      'info',
    );
  }

  function testNotyf() {
    notifyLight('Notyf aktif — pesan singkat tampil di pojok layar.', 'success');
  }

  /** Switch layar penuh: minta Fullscreen API langsung dari klik pengguna. */
  async function toggleFullscreen() {
    setFullscreenNote('');
    if (settings.fullscreenEnabled) {
      updateSettings({ fullscreenEnabled: false });
      await exitFullscreen();
      setFullscreenNote('Layar penuh dimatikan. Bilah URL peramban tampil lagi.');
      return;
    }
    if (isStandaloneDisplay()) {
      updateSettings({ fullscreenEnabled: true });
      setFullscreenNote('Aplikasi sudah terpasang di layar utama, jadi bilah URL memang tidak tampil.');
      return;
    }
    if (!isFullscreenSupported()) {
      updateSettings({ fullscreenEnabled: false });
      setFullscreenNote(
        'Peramban ini tidak mendukung layar penuh (mis. Safari iPhone). Pasang aplikasi ke Layar Utama (Add to Home Screen) agar bilah URL hilang.',
      );
      return;
    }
    const ok = await enterFullscreen();
    if (ok) {
      updateSettings({ fullscreenEnabled: true });
      setFullscreenNote(
        'Layar penuh aktif. Bilah URL peramban disembunyikan dan tidak muncul lagi saat halaman digulir ke atas.',
      );
    } else {
      updateSettings({ fullscreenEnabled: false });
      setFullscreenNote('Peramban menolak permintaan layar penuh. Coba lagi setelah berinteraksi dengan halaman.');
    }
  }

  /** Tombol uji: mengirim satu notifikasi tanpa mengubah data transaksi. */
  async function testPush() {
    setPushNote('');
    if (pushPerm !== 'granted') {
      const perm = await requestPushPermission();
      await refreshPushState(perm);
      if (perm !== 'granted') {
        setPushNote('Izin notifikasi belum diberikan, notifikasi uji tidak dikirim.');
        notifyLight('Izin notifikasi belum diberikan.', 'warning');
        return;
      }
    }
    const sent = await sendPush(
      'Notifikasi uji Kasir Pro Gen Z',
      'Notifikasi uji layar kunci: muncul walau tab diminimize atau layar dikunci.',
      { force: true, tag: 'kasir-test', requireInteraction: true },
    );
    setPushNote(
      sent
        ? 'Notifikasi uji terkirim lewat service worker. Cek bagian atas layar atau layar kunci perangkat Anda.'
        : 'Gagal mengirim notifikasi uji — pastikan situs dibuka lewat HTTPS dan izin sudah diberikan.',
    );
    notifyLight(
      sent ? 'Notifikasi uji dikirim ke perangkat.' : 'Gagal mengirim notifikasi uji.',
      sent ? 'success' : 'danger',
    );
  }

  function saveProfile() {
    updateSettings({
      name: form.name.trim() || 'Toko Saya',
      tagline: form.tagline,
      address: form.address,
      phone: form.phone,
      website: form.website.trim(),
      cashier: form.cashier,
      taxPercent: Math.min(100, Math.max(0, Number(form.taxPercent) || 0)),
      footerNote: form.footerNote,
      footerText: form.footerText,
    });
    setSaved('Profil toko tersimpan.');
    window.setTimeout(() => setSaved(''), 2500);
  }

  async function testVoice() {
    const used = await speakNotification(
      'Halo, saya maskot Kasir Pro Gen Z. Notifikasi suara siap digunakan.',
      settings.voiceEngine,
    );
    setVoiceNote(
      used === 'soundoftext'
        ? 'Suara dari Sound of Text API diputar.'
        : used === 'browser'
          ? 'Suara browser diputar (fallback tanpa internet).'
          : 'Suara tidak dapat diputar di browser ini.',
    );
    window.setTimeout(() => setVoiceNote(''), 5000);
  }

  function saveGiveaway() {
    const url = normalizeGiveawayUrl(giveaway.url);
    const message = giveaway.message.trim() || DEFAULT_GIVEAWAY_MESSAGE;
    updateSettings({
      giveawayEnabled: giveaway.enabled && isGiveawayUrl(url),
      giveawayUrl: url,
      giveawayMessage: message,
      giveawayMirrorOpen: giveaway.mirrorOpen,
    });
    setGiveaway({ ...giveaway, url, message });
    setGiveawaySaved('Pengaturan giveaway tersimpan.');
    window.setTimeout(() => setGiveawaySaved(''), 2500);
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setQrisError('');
    setQrisMessage('');
    try {
      const payload = await decodeQrisImage(file);
      const check = validateQris(payload);
      if (!check.ok) throw new Error(check.message);
      updateSettings({ staticQris: payload, qrisUploadedAt: new Date().toISOString() });
      setQrisMessage('QRIS statis berhasil dibaca. Pembayaran QRIS dinamis siap digunakan.');
    } catch (error) {
      setQrisError((error as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleLogo(file: File | undefined) {
    if (!file) return;
    setQrisError('');
    setQrisMessage('');
    try {
      if (!file.type.startsWith('image/')) throw new Error('Logo harus berupa file gambar.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Logo tidak dapat dibaca.'));
        reader.readAsDataURL(file);
      });
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('File gambar tidak valid.'));
        img.src = dataUrl;
      });
      const max = 420;
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      const optimized = ctx ? (ctx.drawImage(image, 0, 0, canvas.width, canvas.height), canvas.toDataURL('image/png')) : dataUrl;
      updateSettings({ qrisLogo: optimized });
      setQrisMessage('Logo QRIS tersimpan dan langsung tampil di tengah QR code.');
    } catch (error) {
      setQrisError((error as Error).message);
    } finally {
      if (logoRef.current) logoRef.current.value = '';
    }
  }

  /** Optimalkan satu gambar banner: lebar maksimal 1280px, JPEG 0.82. */
  async function optimizeBanner(file: File): Promise<string> {
    if (!file.type.startsWith('image/')) throw new Error(`"${file.name}" bukan berkas gambar.`);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Banner tidak dapat dibaca.'));
      reader.readAsDataURL(file);
    });
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('File gambar tidak valid.'));
      img.src = dataUrl;
    });
    const max = 1280;
    const scale = Math.min(1, max / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    return ctx
      ? (ctx.drawImage(image, 0, 0, canvas.width, canvas.height), canvas.toDataURL('image/jpeg', 0.82))
      : dataUrl;
  }

  /** Unggah satu atau beberapa banner sekaligus; banner lama tetap disimpan. */
  async function handleBanner(files: FileList | null) {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setBannerNote('');
    try {
      const optimized: string[] = [];
      for (const file of list) optimized.push(await optimizeBanner(file));
      const batas = 8;
      const next = [...banners, ...optimized].slice(0, batas);
      updateSettings({ menuBanners: next, menuBanner: '' });
      setBannerNote(
        `${optimized.length} banner ditambahkan — total ${next.length} banner${
          banners.length + optimized.length > batas ? ` (maksimal ${batas}, sisanya diabaikan)` : ''
        }.`,
      );
    } catch (error) {
      setBannerNote((error as Error).message);
    } finally {
      if (bannerRef.current) bannerRef.current.value = '';
    }
  }

  function removeBanner(index: number) {
    const next = banners.filter((_, position) => position !== index);
    updateSettings({ menuBanners: next, menuBanner: '' });
    setBannerNote(next.length ? `Satu banner dihapus — sisa ${next.length}.` : 'Semua banner dihapus.');
  }

  function clearBanners() {
    updateSettings({ menuBanners: [], menuBanner: '' });
    setBannerNote('Semua banner dihapus.');
  }

  function applyPayload(raw: string) {
    const clean = cleanPayload(raw);
    if (!clean) {
      setQrisError('Tempel payload QRIS terlebih dahulu.');
      return;
    }
    const check = validateQris(clean);
    if (!check.ok) {
      setQrisError(check.message);
      return;
    }
    updateSettings({ staticQris: clean, qrisUploadedAt: new Date().toISOString() });
    setQrisError('');
    setQrisMessage('Payload QRIS tersimpan.');
    setPayloadInput('');
  }

  return (
    <div className="page-stack">
      <BackendCard />
      <DriveBackupCard />
      <div className="two-col wide-left">
        <section className="card">
          <div className="card-head">
            <div className="card-title">Profil Toko</div>
            {saved && <span className="badge badge-green">{saved}</span>}
          </div>
          <div className="card-body">
            <div className="form-grid">
              <label className="field">
                <span>Nama toko</span>
                <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
              <label className="field">
                <span>Tagline</span>
                <input value={form.tagline} onChange={(event) => setForm({ ...form, tagline: event.target.value })} />
              </label>
              <label className="field span-2">
                <span>Alamat</span>
                <input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
              </label>
              <label className="field">
                <span>Telepon / WhatsApp</span>
                <input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
              </label>
              <label className="field span-2">
                <span>Website</span>
                <input
                  value={form.website}
                  onChange={(event) => setForm({ ...form, website: event.target.value })}
                  placeholder="Contoh: www.kopisenja.id"
                />
                <span className="field-note">
                  Tampil di kepala struk dan menjadi watermark transparan bersama logo dan nama toko.
                </span>
              </label>
              <label className="field">
                <span>Nama kasir</span>
                <input value={form.cashier} onChange={(event) => setForm({ ...form, cashier: event.target.value })} />
              </label>
              <label className="field">
                <span>Pajak / PPN (%)</span>
                <input
                  inputMode="numeric"
                  value={String(form.taxPercent)}
                  onChange={(event) =>
                    setForm({ ...form, taxPercent: parseNumber(event.target.value) })
                  }
                />
              </label>
              <label className="field">
                <span>Catatan di struk</span>
                <input
                  value={form.footerNote}
                  onChange={(event) => setForm({ ...form, footerNote: event.target.value })}
                />
              </label>
              <label className="field span-2">
                <span>Footer aplikasi</span>
                <input
                  value={form.footerText}
                  onChange={(event) => setForm({ ...form, footerText: event.target.value })}
                  placeholder="Contoh: © 2026 Kopi Senja • Jl. Merdeka 88 • 0812-3456-7890"
                />
              </label>
            </div>
            <div className="hint-box" style={{ marginTop: 12 }}>
              Footer tampil di bagian bawah semua halaman aplikasi. Kosongkan bila tidak ingin menampilkannya.
            </div>
            <div className="form-actions">
              <button className="btn btn-primary" onClick={saveProfile}>
                <Icon name="check" size={16} /> Simpan Perubahan
              </button>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div className="card-title">Ringkasan Data</div>
          </div>
          <div className="card-body">
            <div className="detail-grid">
              <div>
                <span>Total transaksi</span>
                <strong>{transactions.length}</strong>
              </div>
              <div>
                <span>Status QRIS</span>
                <strong>{qrisCheck?.ok ? 'Siap' : 'Belum siap'}</strong>
              </div>
              <div>
                <span>Pembayaran QRIS</span>
                <strong>Dinamis (CRC16)</strong>
              </div>
              <div>
                <span>Penyimpanan</span>
                <strong>Lokal browser</strong>
              </div>
            </div>
            <div className="divider" />
            <div className="btn-stack">
              <button
                className="btn btn-ghost btn-block"
                onClick={() => {
                  if (window.confirm('Hapus seluruh riwayat transaksi? Stok produk tidak dikembalikan.')) {
                    resetTransactions();
                  }
                }}
              >
                <Icon name="trash" size={16} /> Hapus Riwayat Transaksi
              </button>
              <button
                className="btn btn-danger btn-block"
                onClick={() => {
                  if (window.confirm('Reset semua data (produk, transaksi, pengaturan) ke awal?')) {
                    resetAll();
                  }
                }}
              >
                <Icon name="refresh" size={16} /> Reset Semua Data
              </button>
            </div>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Pembayaran QRIS</div>
            <div className="page-sub">
              Unggah gambar QRIS statis — sistem mengubahnya menjadi QRIS dinamis dengan nominal otomatis dan
              checksum CRC16 yang valid.
            </div>
          </div>
          {qrisCheck && (
            <span className={`badge ${qrisCheck.ok ? 'badge-green' : 'badge-red'}`}>
              {qrisCheck.ok ? 'QRIS valid' : 'QRIS tidak valid'}
            </span>
          )}
        </div>

        <div className="card-body qris-settings">
          <div className="qris-left">
          <div className="qris-current">
            <div className="qris-preview">
              {settings.staticQris ? <QrImage value={settings.staticQris} size={188} /> : <div className="qr-placeholder">Tanpa QR</div>}
            </div>
            <div className="qris-detail">
              <div className="qris-title">{qrisInfo?.merchantName || 'Belum ada merchant'}</div>
              <div className="qris-city">
                {qrisInfo ? `${qrisInfo.city}${qrisInfo.postalCode ? ` ${qrisInfo.postalCode}` : ''}` : 'Unggah QRIS untuk melihat detail'}
              </div>
              <div className="kv">
                <span>NMID</span>
                <strong className="mono">{qrisInfo?.nmid || '-'}</strong>
              </div>
              <div className="kv">
                <span>Merchant ID</span>
                <strong className="mono">{qrisInfo?.merchantId || '-'}</strong>
              </div>
              <div className="kv">
                <span>CRC</span>
                <strong className="mono">{qrisInfo?.crc || '-'}</strong>
              </div>
              <div className="kv">
                <span>Diunggah</span>
                <strong>{settings.qrisUploadedAt ? formatDateTime(settings.qrisUploadedAt) : 'Data contoh'}</strong>
              </div>
              <div className="qris-buttons">
                <button className="btn btn-sm btn-primary" onClick={() => fileRef.current?.click()} disabled={busy}>
                  <Icon name="upload" size={14} /> {busy ? 'Membaca QR…' : 'Unggah Gambar QRIS'}
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => applyPayload(sampleStaticQris('KOPI SENJA'))}>
                  <Icon name="refresh" size={14} /> Gunakan contoh
                </button>
                {settings.staticQris && (
                  <button
                    className="btn btn-sm btn-ghost danger-text"
                    onClick={() => updateSettings({ staticQris: '', qrisUploadedAt: '' })}
                  >
                    <Icon name="trash" size={14} /> Hapus
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="logo-panel">
            <div className="logo-head">
              <span>Logo di tengah QRIS</span>
              {settings.qrisLogo ? (
                <span className="badge badge-green">Aktif</span>
              ) : (
                <span className="badge badge-blue">Default</span>
              )}
            </div>
            <div className="logo-row">
              <div className="logo-preview">
                <img src={settings.qrisLogo || DEFAULT_QRIS_LOGO} alt="Logo QRIS" />
              </div>
              <div className="logo-controls">
                <div className="logo-actions">
                  <button className="btn btn-sm btn-ghost motion-action motion-upload" onClick={() => logoRef.current?.click()}>
                    <Icon name="upload" size={14} /> Unggah Logo
                  </button>
                  {settings.qrisLogo && (
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() =>
                        updateSettings({ qrisLogo: '', qrisLogoSize: DEFAULT_QRIS_LOGO_SIZE })
                      }
                    >
                      <Icon name="refresh" size={14} /> Pakai Logo Default
                    </button>
                  )}
                </div>
                <label className="field logo-size">
                  <span>Ukuran logo: {settings.qrisLogoSize}% dari QR</span>
                  <input
                    type="range"
                    min={8}
                    max={25}
                    step={1}
                    value={settings.qrisLogoSize}
                    onChange={(event) => updateSettings({ qrisLogoSize: Number(event.target.value) })}
                  />
                </label>
                <div className="hint-box">
                  Logo bawaan Kasir Pro (By JUNRAM) tampil bulat penuh tanpa bingkai pada ukuran{' '}
                  {DEFAULT_QRIS_LOGO_SIZE}% dari QR. Unggah logo sendiri untuk menggantinya. Ukuran logo
                  dibatasi maksimal 25% dan QR memakai koreksi galat tinggi plus zona tenang 4 modul agar
                  tetap terbaca aplikasi bank dan e-wallet.
                </div>
              </div>
            </div>
            <input
              ref={logoRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="hidden-file"
              onChange={(event) => handleLogo(event.target.files?.[0])}
            />
          </div>

          <div className="qr-style-panel">
            <div className="logo-head">
              <span>Warna &amp; bentuk QR</span>
              <span className="badge badge-blue">
                {settings.qrisColorMode === 'gradient' ? 'Gradien' : 'Classic'} •{' '}
                {SHAPE_LABEL[settings.qrisShape] ?? 'Kotak'}
              </span>
            </div>
            <div className="qr-style-body">
              <div className="qr-style-preview">
                <QrImage value={settings.staticQris || sampleStaticQris('KOPI SENJA')} size={132} />
              </div>
              <div className="qr-style-grid">
                <label className="field">
                  <span>Mode warna</span>
                  <select
                    value={settings.qrisColorMode}
                    onChange={(event) =>
                      updateSettings({ qrisColorMode: event.target.value as 'classic' | 'gradient' })
                    }
                  >
                    <option value="classic">Classic (satu warna)</option>
                    <option value="gradient">Gradien (dua warna)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Warna utama</span>
                  <input
                    type="color"
                    value={settings.qrisColor1}
                    onChange={(event) => updateSettings({ qrisColor1: event.target.value })}
                  />
                  <span className="color-hex mono">{settings.qrisColor1}</span>
                </label>
                {settings.qrisColorMode === 'gradient' && (
                  <label className="field">
                    <span>Warna kedua</span>
                    <input
                      type="color"
                      value={settings.qrisColor2}
                      onChange={(event) => updateSettings({ qrisColor2: event.target.value })}
                    />
                    <span className="color-hex mono">{settings.qrisColor2}</span>
                  </label>
                )}
                {settings.qrisColorMode === 'gradient' && (
                  <label className="field">
                    <span>Arah gradien</span>
                    <select
                      value={settings.qrisGradient}
                      onChange={(event) =>
                        updateSettings({
                          qrisGradient: event.target.value as 'diagonal' | 'horizontal' | 'vertical',
                        })
                      }
                    >
                      <option value="diagonal">Diagonal</option>
                      <option value="horizontal">Horizontal</option>
                      <option value="vertical">Vertikal</option>
                    </select>
                  </label>
                )}
                <label className="field">
                  <span>Bentuk modul</span>
                  <select
                    value={settings.qrisShape}
                    onChange={(event) =>
                      updateSettings({
                        qrisShape: event.target.value as 'square' | 'rounded' | 'dots' | 'classy',
                      })
                    }
                  >
                    <option value="square">Kotak (classic)</option>
                    <option value="rounded">Membulat</option>
                    <option value="dots">Bulat / titik</option>
                    <option value="classy">Klasik (classy)</option>
                  </select>
                </label>
                <div className="field span-2">
                  <span>Preset warna</span>
                  <div className="qr-preset-row">
                    {QR_COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className="color-dot"
                        style={{ background: color }}
                        onClick={() => updateSettings({ qrisColor1: color })}
                        aria-label={`Pakai warna ${color}`}
                        title={color}
                      />
                    ))}
                  </div>
                </div>
                <div className="field span-2">
                  <span>Tip / biaya admin di QR (opsional)</span>
                  <div className="giveaway-settings-head">
                    <div>
                      <strong>Kirim tip lewat tag 55 &amp; 56</strong>
                      <span>
                        Tag 55 = 02 (indikator biaya), tag 56 = nominal tip/biaya admin, tag 54 tetap sebesar
                        tagihan. Banyak aplikasi QRIS mengabaikan tag ini, jadi aktifkan hanya bila diperlukan.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.qrisTipTags}
                      className={`giveaway-switch ${settings.qrisTipTags ? 'on' : ''}`}
                      onClick={() => updateSettings({ qrisTipTags: !settings.qrisTipTags })}
                    >
                      <span className="giveaway-knob" />
                      {settings.qrisTipTags ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div className="hint-box">
              Gunakan warna gelap yang kontras dengan latar putih agar QR tetap mudah dipindai. Perubahan
              langsung berlaku pada QR pembayaran, unduhan, dan struk.
            </div>
          </div>
          </div>

          <div className="qris-upload-col">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden-file"
              onChange={(event) => handleFile(event.target.files?.[0])}
            />
            <button
              className="dropzone"
              onClick={() => fileRef.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                handleFile(event.dataTransfer.files?.[0]);
              }}
            >
              <Icon name="qr" size={26} />
              <strong>Klik atau seret gambar QRIS statis</strong>
              <span>PNG, JPG, atau WEBP • QR akan dibaca otomatis</span>
            </button>

            <label className="field">
              <span>Atau tempel payload QRIS</span>
              <textarea
                rows={3}
                value={payloadInput}
                onChange={(event) => setPayloadInput(event.target.value)}
                placeholder="0002010102112661..."
                className="mono"
              />
            </label>
            <button className="btn btn-ghost btn-block" onClick={() => applyPayload(payloadInput)}>
              <Icon name="check" size={16} /> Simpan Payload
            </button>

            {qrisError && (
              <div className="alert alert-danger">
                <Icon name="alert" size={16} /> {qrisError}
              </div>
            )}
            {qrisMessage && (
              <div className="alert alert-success">
                <Icon name="check" size={16} /> {qrisMessage}
              </div>
            )}
          </div>
        </div>

        <div className="qris-steps">
          <div className="step">
            <span className="step-no">1</span>
            <div>
              <strong>Baca QR statis</strong>
              <p>Payload EMVCo diambil dari gambar QRIS merchant Anda.</p>
            </div>
          </div>
          <div className="step">
            <span className="step-no">2</span>
            <div>
              <strong>Sisipkan nominal</strong>
              <p>Tag 01 diubah ke mode dinamis dan tag 54 diisi total tagihan.</p>
            </div>
          </div>
          <div className="step">
            <span className="step-no">3</span>
            <div>
              <strong>Hitung ulang CRC16</strong>
              <p>Checksum CCITT-FALSE dihitung ulang agar QR tetap valid.</p>
            </div>
          </div>
          <div className="step">
            <span className="step-no">4</span>
            <div>
              <strong>Bagikan struk</strong>
              <p>QR dinamis tampil di layar bayar dan pada struk yang bisa dibagikan.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Pembayaran Transfer Bank</div>
            <div className="page-sub">
              Opsional — tampilkan rekening tujuan di kasir dan layar pelanggan supaya pembayaran transfer
              bank bisa dikonfirmasi manual oleh kasir.
            </div>
          </div>
          <span
            className={`badge ${
              settings.transferEnabled ? (transferReady ? 'badge-green' : 'badge-amber') : 'badge-gray'
            }`}
          >
            {settings.transferEnabled ? (transferReady ? 'Aktif' : 'Belum lengkap') : 'Nonaktif'}
          </span>
        </div>
        <div className="card-body">
          <div className="giveaway-settings">
            <div className="giveaway-settings-head">
              <div>
                <strong>Tawarkan metode transfer di pembayaran</strong>
                <span>
                  Switch ini menampilkan tab Transfer pada layar kasir dan info rekening di mirror pelanggan.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.transferEnabled}
                className={`giveaway-switch ${settings.transferEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ transferEnabled: !settings.transferEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.transferEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="form-grid">
              <label className="field">
                <span>Nama penerima</span>
                <input
                  value={settings.transferName}
                  maxLength={60}
                  placeholder="Contoh: Rina Kartika"
                  onChange={(event) => updateSettings({ transferName: event.target.value })}
                />
              </label>
              <label className="field">
                <span>Nama bank</span>
                <input
                  value={settings.transferBank}
                  maxLength={30}
                  placeholder="Contoh: BCA / SeaBank"
                  onChange={(event) => updateSettings({ transferBank: event.target.value })}
                />
              </label>
              <label className="field span-2">
                <span>Nomor rekening</span>
                <input
                  value={settings.transferNumber}
                  inputMode="numeric"
                  maxLength={30}
                  className="mono"
                  placeholder="Contoh: 1234567890"
                  onChange={(event) =>
                    updateSettings({ transferNumber: event.target.value.replace(/[^\d\s-]/g, '') })
                  }
                />
              </label>
            </div>

            <div className="hint-box">
              Data rekening tampil apa adanya di layar pelanggan. Konfirmasi pembayaran tetap dilakukan kasir
              setelah dana masuk; kembalian tidak berlaku untuk transfer.
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Giveaway Pelanggan Setia 🎊🎁</div>
            <div className="page-sub">
              Opsional — tautan hadiah tampil di layar pembayaran, struk, dan layar pelanggan saat kasir
              menyertakannya pada transaksi.
            </div>
          </div>
          <span className={`badge ${giveawayActive ? 'badge-green' : 'badge-gray'}`}>
            {giveawayActive ? 'Aktif' : 'Nonaktif'}
          </span>
        </div>
        <div className="card-body">
          <div className="giveaway-settings">
            <div className="giveaway-settings-head">
              <div>
                <strong>Izinkan giveaway pada pembayaran</strong>
                <span>Tautan hanya dicetak jika kasir mengaktifkannya saat pembayaran.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={giveaway.enabled}
                className={`giveaway-switch ${giveaway.enabled ? 'on' : ''}`}
                onClick={() => setGiveaway({ ...giveaway, enabled: !giveaway.enabled })}
              >
                <span className="giveaway-knob" />
                {giveaway.enabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="giveaway-settings-head">
              <div>
                <strong>Buka giveaway langsung di halaman mirror</strong>
                <span>
                  Ampao giveaway tampil di layar pelanggan di kasir. Klik ampao untuk melihat tautan + QR
                  code hadiah dalam bingkai kartu giveaway.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={giveaway.mirrorOpen}
                className={`giveaway-switch ${giveaway.mirrorOpen ? 'on' : ''}`}
                onClick={() => setGiveaway({ ...giveaway, mirrorOpen: !giveaway.mirrorOpen })}
              >
                <span className="giveaway-knob" />
                {giveaway.mirrorOpen ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <label className="field">
              <span>Tautan klaim hadiah (e-wallet)</span>
              <input
                value={giveaway.url}
                placeholder="https://app.ewallet.com/claim/hadiah"
                onChange={(event) => setGiveaway({ ...giveaway, url: event.target.value })}
              />
              {giveaway.url ? (
                isGiveawayUrl(giveaway.url) ? (
                  <span className="field-note text-green">Tautan valid — akan tampil apa adanya di struk.</span>
                ) : (
                  <span className="field-note text-amber">
                    Gunakan tautan http/https yang valid, contoh https://app.ewallet.com/claim/abc123
                  </span>
                )
              ) : (
                <span className="field-note">Kosongkan bila giveaway belum tersedia.</span>
              )}
            </label>

            <label className="field">
              <span>Pesan untuk pelanggan</span>
              <textarea
                rows={3}
                value={giveaway.message}
                onChange={(event) => setGiveaway({ ...giveaway, message: event.target.value })}
                placeholder={DEFAULT_GIVEAWAY_MESSAGE}
              />
              <span className="field-note">
                Pesan ini tercetak bersama tautan di struk dan layar pelanggan.
              </span>
            </label>
          </div>

          <div className="form-actions">
            <button className="btn btn-primary" onClick={saveGiveaway}>
              <Icon name="check" size={16} /> Simpan Giveaway
            </button>
            {giveawaySaved && <span className="badge badge-green">{giveawaySaved}</span>}
          </div>

          <div className="hint-box" style={{ marginTop: 12 }}>
            Gunakan hanya tautan resmi toko (mis. link claim e-wallet). Struk pelanggan akan memuat pesan
            “URL ini bersifat resmi dari kami…” agar pelanggan yakin tautan tersebut aman.
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Tampilan &amp; Warna</div>
            <div className="page-sub">
              Kustom warna aksen dan nuansa permukaan. Berlaku langsung di seluruh aplikasi, termasuk
              halaman awal dan layar pelanggan.
            </div>
          </div>
          <span className="accent-preview" aria-hidden="true">
            <span style={{ background: normalizeAccent(settings.accentColor) }} />
          </span>
        </div>
        <div className="card-body">
          <div className="field">
            <span>Warna aksen</span>
            <div className="accent-swatches">
              {ACCENT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  className={`accent-swatch ${normalizeAccent(settings.accentColor) === preset.value ? 'active' : ''}`}
                  style={{ background: preset.value }}
                  onClick={() => updateSettings({ accentColor: preset.value })}
                  aria-label={`Warna aksen ${preset.name}`}
                  title={preset.name}
                />
              ))}
              <label className="accent-custom">
                <input
                  type="color"
                  value={normalizeAccent(settings.accentColor)}
                  onChange={(event) => updateSettings({ accentColor: event.target.value })}
                  aria-label="Warna aksen kustom"
                />
                <span>Kustom</span>
              </label>
            </div>
            <span className="field-note">
              Dipakai untuk tombol utama, badge, tautan, dan sorotan. Warna QRIS tetap diatur terpisah di
              bagian Pembayaran QRIS.
            </span>
          </div>

          <div className="field tone-field">
            <span>Nuansa permukaan</span>
            <div className="top-toolbar">
              {SURFACE_TONES.map((tone) => (
                <button
                  key={tone.value}
                  type="button"
                  className={`chip ${settings.surfaceTone === tone.value ? 'active' : ''}`}
                  onClick={() => updateSettings({ surfaceTone: tone.value })}
                >
                  {tone.label}
                </button>
              ))}
            </div>
            <span className="field-note">
              Hangat seperti kertas (default), netral kelabu, atau dingin kebiruan. Mode terang/gelap diatur
              dari tombol tema di kanan atas.
            </span>
          </div>

          <div className="field">
            <span>Warna kaca (glass)</span>
            <div className="glass-controls">
              <label className="glass-color">
                <input
                  type="color"
                  value={normalizeHex(settings.glassColor1, GLASS_DEFAULT_1)}
                  onChange={(event) => updateSettings({ glassColor1: event.target.value })}
                  aria-label="Warna gradien kaca pertama"
                />
                <span>Warna 1</span>
              </label>
              <label className="glass-color">
                <input
                  type="color"
                  value={normalizeHex(settings.glassColor2, GLASS_DEFAULT_2)}
                  onChange={(event) => updateSettings({ glassColor2: event.target.value })}
                  aria-label="Warna gradien kaca kedua"
                />
                <span>Warna 2</span>
              </label>
              <div
                className="glass-preview"
                style={{
                  backgroundImage: glassGradient(
                    settings.glassColor1,
                    settings.glassColor2,
                    settings.glassGradient,
                  ),
                }}
                aria-hidden="true"
              />
            </div>
            <div className="top-toolbar">
              {GLASS_GRADIENTS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`chip ${settings.glassGradient === option.value ? 'active' : ''}`}
                  onClick={() => updateSettings({ glassGradient: option.value })}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="field glass-image-field">
              <span>Gambar latar kaca (opsional)</span>
              <div className="glass-image-row">
                <div
                  className="glass-image-preview"
                  style={
                    settings.glassImage
                      ? { backgroundImage: glassImageLayer(settings.glassImage) ?? undefined }
                      : {
                          backgroundImage: glassGradient(
                            settings.glassColor1,
                            settings.glassColor2,
                            settings.glassGradient,
                          ),
                        }
                  }
                  aria-hidden="true"
                />
                <div className="glass-image-actions">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => glassImageRef.current?.click()}
                    disabled={glassImageBusy}
                  >
                    <Icon name="upload" size={16} />{' '}
                    {glassImageBusy ? 'Mengolah…' : settings.glassImage ? 'Ganti gambar' : 'Unggah gambar'}
                  </button>
                  {settings.glassImage && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        updateSettings({ glassImage: '' });
                        setGlassImageNote('Gambar latar dihapus, gradien kaca dipakai lagi.');
                        setGlassImageError('');
                      }}
                    >
                      <Icon name="trash" size={16} /> Hapus
                    </button>
                  )}
                  <input
                    ref={glassImageRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(event) => void uploadGlassImage(event.target.files?.[0])}
                  />
                </div>
              </div>
              {glassImageNote && <span className="field-note">{glassImageNote}</span>}
              {glassImageError && (
                <div className="alert alert-danger">
                  <Icon name="alert" size={16} /> {glassImageError}
                </div>
              )}
              <span className="field-note">
                Foto disimpan di perangkat ini (maks. 8 MB, otomatis diperkecil) dan dipakai sebagai latar
                kaca penuh menggantikan gradien. Gambar ditampilkan utuh mengikuti ukuran layar — tidak
                terpotong di ponsel maupun desktop. Tidak diunggah ke server.
              </span>
            </div>
            <div className="glass-blur">
              <span>Kekuatan blur: {settings.glassBlur}px</span>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={settings.glassBlur}
                onChange={(event) => updateSettings({ glassBlur: Number(event.target.value) })}
                aria-label="Kekuatan blur kaca"
              />
            </div>
            <div className="giveaway-settings-head">
              <div>
                <strong>Efek kaca (glassmorphism)</strong>
                <span>
                  Latar gradien kustom dengan kartu, topbar, dan sidebar tembus pandang yang ber-blur.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.glassEnabled}
                className={`giveaway-switch ${settings.glassEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ glassEnabled: !settings.glassEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.glassEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
            <span className="field-note">
              Gradien dari dua warna di atas dipakai saat belum ada gambar unggahan. Mode gelap otomatis
              meredupkan latar supaya teks tetap terbaca.
            </span>
          </div>

          <div className="giveaway-settings-head" style={{ marginTop: 16 }}>
            <div>
              <strong>Layar penuh (full screen)</strong>
              <span>
                Menyembunyikan bilah URL peramban secara menyeluruh, jadi bilah itu tidak muncul lagi saat
                halaman digulir ke atas. Indikator baterai dan jaringan tampil di pojok kanan atas saat layar
                penuh aktif. Membuka mirror di tab/jendela lain tidak mematikan mode ini; ketuk layar untuk
                masuk layar penuh lagi. Di iPhone, pasang aplikasi ke Layar Utama untuk hasil yang sama.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.fullscreenEnabled}
              aria-label="Layar penuh sembunyikan bilah URL"
              className={`giveaway-switch ${settings.fullscreenEnabled ? 'on' : ''}`}
              onClick={() => void toggleFullscreen()}
            >
              <span className="giveaway-knob" />
              {settings.fullscreenEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
          {fullscreenNote && (
            <div className="hint-box" style={{ marginTop: 10 }}>
              {fullscreenNote}
            </div>
          )}

          <div className="giveaway-settings-head" style={{ marginTop: 16 }}>
            <div>
              <strong>Tampilkan kecepatan koneksi</strong>
              <span>
                Menampilkan perkiraan kecepatan internet (Mbps) di sebelah nama jaringan pada indikator pojok
                kanan atas saat layar penuh aktif. Angka diperbarui berkala; bila peramban tidak menyediakan
                data kecepatan, aplikasi mengukur unduhan singkat.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.networkSpeedEnabled}
              aria-label="Tampilkan kecepatan koneksi di indikator jaringan"
              className={`giveaway-switch ${settings.networkSpeedEnabled ? 'on' : ''}`}
              onClick={() => updateSettings({ networkSpeedEnabled: !settings.networkSpeedEnabled })}
            >
              <span className="giveaway-knob" />
              {settings.networkSpeedEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Banner Promosi &amp; Mirror Menu</div>
            <div className="page-sub">
              Banner tampil di live mirror menu pelanggan (tautan #menu) — bisa dibuka dari halaman Kasir atau
              Produk.
            </div>
          </div>
          <span className={`badge ${banners.length ? 'badge-green' : 'badge-gray'}`}>
            {banners.length ? `${banners.length} banner aktif` : 'Tanpa banner'}
          </span>
        </div>
        <div className="card-body">
          <div className="banner-settings">
            <div className={`banner-preview ${banners.length ? 'has-image' : ''}`}>
              {banners.length ? (
                <img src={banners[0]} alt="Banner promosi" />
              ) : (
                <span>Belum ada banner promosi</span>
              )}
            </div>
            <div className="banner-side">
              <div className="form-actions">
                <button className="btn btn-ghost" type="button" onClick={() => bannerRef.current?.click()}>
                  <Icon name="upload" size={16} /> {banners.length ? 'Tambah banner' : 'Unggah banner'}
                </button>
                {banners.length > 0 && (
                  <button className="btn btn-ghost" type="button" onClick={clearBanners}>
                    <Icon name="trash" size={16} /> Hapus semua
                  </button>
                )}
                <button
                  className="btn btn-soft"
                  type="button"
                  onClick={() => openChildWindow(menuMirrorUrl(), 'kasir-menu')}
                >
                  <Icon name="share" size={16} /> Buka mirror menu
                </button>
              </div>
              <input
                ref={bannerRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                hidden
                onChange={(event) => void handleBanner(event.target.files)}
              />

              {banners.length > 0 && (
                <div className="banner-thumbs">
                  {banners.map((src, index) => (
                    <div className="banner-thumb" key={`${index}-${src.slice(-16)}`}>
                      <img src={src} alt={`Banner ${index + 1}`} />
                      <button
                        type="button"
                        className="banner-thumb-remove"
                        onClick={() => removeBanner(index)}
                        aria-label={`Hapus banner ${index + 1}`}
                        title="Hapus banner ini"
                      >
                        <Icon name="trash" size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <label className="field">
                <span>Jeda putar banner (detik)</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={settings.menuBannerInterval ?? 6}
                  aria-label="Jeda putar banner dalam detik"
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    updateSettings({
                      menuBannerInterval: Math.min(30, Math.max(2, Number.isFinite(value) ? value : 6)),
                    });
                  }}
                />
                <span className="field-note">
                  Lebih dari satu banner akan bergeser halus otomatis sesuai jeda ini. Pelanggan juga bisa
                  menggeser (swipe) banner di live mirror menu.
                </span>
              </label>

              <label className="field">
                <span>Keterangan banner</span>
                <input
                  value={settings.menuBannerCaption}
                  onChange={(event) => updateSettings({ menuBannerCaption: event.target.value })}
                  placeholder="Promo spesial hari ini — tanyakan ke kasir untuk paket hemat."
                  maxLength={120}
                />
                <span className="field-note">
                  Tampil di bawah banner. Tanpa gambar, keterangan ini menjadi banner teks.
                </span>
              </label>

              {bannerNote && <div className="hint-box">{bannerNote}</div>}
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">AssistiveTouch</div>
            <div className="page-sub">
              Tombol melayang di pojok kanan bawah untuk akses cepat ke layar dapur, mirror menu, dan chat.
            </div>
          </div>
          <span className={`badge ${settings.assistiveTouchEnabled ? 'badge-green' : 'badge-gray'}`}>
            {settings.assistiveTouchEnabled ? 'Aktif' : 'Nonaktif'}
          </span>
        </div>
        <div className="card-body">
          <div className="giveaway-settings-head">
            <div>
              <strong>Tampilkan AssistiveTouch</strong>
              <span>Matikan bila tombol melayang mengganggu area kasir.</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.assistiveTouchEnabled}
              className={`giveaway-switch ${settings.assistiveTouchEnabled ? 'on' : ''}`}
              onClick={() => updateSettings({ assistiveTouchEnabled: !settings.assistiveTouchEnabled })}
            >
              <span className="giveaway-knob" />
              {settings.assistiveTouchEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
          <div className="assistive-preview" aria-hidden="true">
            <div className="assistive-preview-flower">
              <span className="assistive-preview-petal p1">
                <span className="assistive-preview-label">Chat perangkat</span>
                <Icon name="mic" size={14} />
              </span>
              <span className="assistive-preview-petal p2">
                <span className="assistive-preview-label">AI Chatbot</span>
                <Icon name="chart" size={14} />
              </span>
              <span className="assistive-preview-petal p3">
                <span className="assistive-preview-label">Mirror menu</span>
                <Icon name="book" size={14} />
              </span>
              <span className="assistive-preview-btn">
                <Icon name="plus" size={18} />
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Alur Pembayaran Pesanan</div>
            <div className="page-sub">
              Berlaku untuk pesanan katalog online dan antrean POS. Atur kapan pelanggan membayar pesanan.
            </div>
          </div>
          <span className={`badge ${settings.payBeforeProcess ? 'badge-green' : 'badge-blue'}`}>
            {settings.payBeforeProcess ? 'Bayar sebelum diproses' : 'Bayar setelah diterima'}
          </span>
        </div>
        <div className="card-body">
          <div className="pay-flow-options">
            <div className={`pay-flow-option ${!settings.payBeforeProcess ? 'active' : ''}`}>
              <div>
                <strong>Bayar setelah diterima</strong>
                <span>
                  Proses pesanan dulu, bayar menyusul. Pesanan masuk antrean dan pembayaran dicatat nanti lewat
                  fitur Bayar Nanti / halaman Piutang.
                </span>
              </div>
              <span className={`badge ${!settings.payBeforeProcess ? 'badge-green' : 'badge-gray'}`}>
                {!settings.payBeforeProcess ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>

            <div className={`pay-flow-option ${settings.payBeforeProcess ? 'active' : ''}`}>
              <div>
                <strong>Bayar sebelum diproses</strong>
                <span>
                  Bayar lunas dulu sebelum pesanan diproses (switch). Pesanan belum bisa masuk antrean atau
                  diproses dapur sebelum pembayaran lunas.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.payBeforeProcess}
                aria-label="Bayar sebelum diproses"
                className={`giveaway-switch ${settings.payBeforeProcess ? 'on' : ''}`}
                onClick={() => updateSettings({ payBeforeProcess: !settings.payBeforeProcess })}
              >
                <span className="giveaway-knob" />
                {settings.payBeforeProcess ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
          </div>

          <div className="hint-box" style={{ marginTop: 12 }}>
            Saat “Bayar sebelum diproses” aktif, tombol Bayar Nanti di kasir dinonaktifkan dan pesanan yang belum
            lunas tidak bisa diproses dapur sampai dilunasi di halaman Piutang. Pesanan online juga wajib
            dibayar lunas sebelum diproses.
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Mode Laundry</div>
            <div className="page-sub">
              Opsional — ubah antrean pemrosesan menjadi alur cucian dan tampilkan menu Laundry di navbar
              bagian Fitur Tambahan. Alur laundry berjalan terpisah dari antrean penyiapan biasa.
            </div>
          </div>
          <span className={`badge ${settings.laundryEnabled ? 'badge-green' : 'badge-gray'}`}>
            {settings.laundryEnabled ? 'Aktif' : 'Nonaktif'}
          </span>
        </div>
        <div className="card-body">
          <div className="giveaway-settings">
            <div className="giveaway-settings-head">
              <div>
                <strong>Mode Laundry (switch)</strong>
                <span>
                  Saat aktif, menu Laundry muncul di navbar bagian Fitur Tambahan. Pesanan baru masuk ke alur laundry: Diterima →
                  Dicuci → Dikeringkan → Disetrika → Siap diambil → Sudah diambil. Antrean penyiapan biasa di
                  menu Pesanan tetap untuk pesanan non-laundry.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.laundryEnabled}
                aria-label="Mode laundry"
                className={`giveaway-switch ${settings.laundryEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ laundryEnabled: !settings.laundryEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.laundryEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <label className="field">
              <span>Template pesan WhatsApp saat cucian siap diambil</span>
              <textarea
                rows={5}
                value={settings.laundryWaTemplate}
                onChange={(event) => updateSettings({ laundryWaTemplate: event.target.value })}
                aria-label="Template pesan WhatsApp laundry"
                placeholder={DEFAULT_LAUNDRY_WA_TEMPLATE}
              />
              <span className="field-note">
                Variabel: {'{nama}'} nama pelanggan, {'{nomor}'} nomor antrean/invoice, {'{toko}'} nama toko,
                {' {total}'} total tagihan, {' {status}'} status cucian. Template tampil di kartu “Siap
                diambil” pada halaman Laundry, lengkap dengan tombol salin dan kirim via WhatsApp.
              </span>
            </label>

            <div className="field">
              <span>Pratinjau pesan</span>
              <pre className="laundry-wa-text">{laundryPreview}</pre>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => updateSettings({ laundryWaTemplate: DEFAULT_LAUNDRY_WA_TEMPLATE })}
              >
                <Icon name="refresh" size={14} /> Kembalikan template default
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Fitur Tambahan</div>
            <div className="page-sub">
              Fitur opsional yang bisa dinyalakan atau dimatikan kapan saja. Saat nonaktif, data yang sudah
              tersimpan tetap aman.
            </div>
          </div>
          <span className={`badge ${hasExtraFeature ? 'badge-green' : 'badge-gray'}`}>
            {activeUsahaCount > 0
              ? `${activeUsahaCount} mode aktif`
              : hasExtraFeature
                ? 'Sebagian aktif'
                : 'Nonaktif'}
          </span>
        </div>
        <div className="card-body">
          <div className="giveaway-settings">
            <div className="giveaway-settings-head">
              <div>
                <strong>Grosir</strong>
                <span>
                  Harga grosir bertingkat per produk. Saat aktif, isi minimal jumlah item dan harga per unit
                  di form produk; kasir memakai harga grosir otomatis.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.wholesaleEnabled}
                aria-label="Fitur grosir"
                className={`giveaway-switch ${settings.wholesaleEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ wholesaleEnabled: !settings.wholesaleEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.wholesaleEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="mode-switch-title">
              <strong>Mode Usaha — Barang &amp; Stok Otomatis</strong>
              <span>
                Semua fitur switch mode ada di sini: Mode Rental &amp; Penginapan, F&amp;B ke tagihan sesi/kamar,
                serta mode usaha barang &amp; stok. Saat switch mode diaktifkan, daftar produk dan stok langsung
                berganti mengikuti katalog mode usaha tersebut, dan menunya tampil di navbar bagian Fitur
                Tambahan. Katalog toko biasa disimpan dan dikembalikan otomatis saat semua mode usaha
                dimatikan.
              </span>
            </div>

            <div className="giveaway-settings-head">
              <div>
                <strong>Mode Rental &amp; Penginapan</strong>
                <span>
                  Papan rental untuk sesi berdurasi (PS / billiard per jam) atau penginapan per malam (hotel /
                  homestay). Saat aktif, menu Rental muncul di navbar bagian Fitur Tambahan dan bagian atur
                  tarif, waktu, serta aturan pembayaran tampil di halaman Rental.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.rentalEnabled}
                aria-label="Mode rental"
                className={`giveaway-switch ${settings.rentalEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ rentalEnabled: !settings.rentalEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.rentalEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="giveaway-settings-head">
              <div>
                <strong>F&amp;B ke tagihan sesi/kamar</strong>
                <span>
                  Pesanan F&amp;B dari kasir atau halaman Rental dapat ditambahkan ke tagihan sesi PS/billiard
                  atau kamar hotel/homestay, lalu dibayar bersama saat selesai/check-out. Saat aktif, menu F&amp;B
                  Sesi/Kamar ikut tampil di navbar bagian Fitur Tambahan.
                  {!settings.rentalEnabled && ' Nyalakan Mode Rental & Penginapan dulu untuk memakai switch ini.'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={rentalFnbActive}
                aria-label="F&B ke tagihan rental"
                disabled={!settings.rentalEnabled}
                title={!settings.rentalEnabled ? 'Nyalakan Mode Rental & Penginapan dulu' : undefined}
                className={`giveaway-switch ${rentalFnbActive ? 'on' : ''}`}
                onClick={() => {
                  if (!settings.rentalEnabled) return;
                  updateSettings({ rentalFnBEnabled: !settings.rentalFnBEnabled });
                }}
              >
                <span className="giveaway-knob" />
                {rentalFnbActive ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            {BUSINESS_MODES.map((mode) => {
              const key = MODE_SETTING_KEYS[mode.id];
              const enabled = settings[key];
              return (
                <div className="giveaway-settings-head" key={mode.id}>
                  <div>
                    <strong>
                      {mode.emoji} {mode.label}
                    </strong>
                    <span>{mode.description}</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={mode.label}
                    className={`giveaway-switch ${enabled ? 'on' : ''}`}
                    onClick={() =>
                      updateSettings({ [key]: !enabled } as Partial<StoreSettings>)
                    }
                  >
                    <span className="giveaway-knob" />
                    {enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>
              );
            })}

            <div className="giveaway-settings-head">
              <div>
                <strong>Mode Mix (opsional)</strong>
                <span>
                  Saat aktif, beberapa mode usaha dapat dinyalakan bersamaan dan katalog produknya digabung
                  menjadi satu daftar barang &amp; stok. Saat nonaktif, hanya satu mode usaha yang bisa
                  aktif — menyalakan mode baru otomatis mematikan mode lain.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.mixModeEnabled}
                aria-label="Mode mix"
                className={`giveaway-switch ${settings.mixModeEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ mixModeEnabled: !settings.mixModeEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.mixModeEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
          </div>
          <div className="hint-box" style={{ marginTop: 12 }}>
            Mode usaha aktif:{' '}
            <strong>
              {activeUsahaCount ? activeUsahaModes.join(' + ') : 'katalog toko biasa'}
            </strong>{' '}
            • {products.length} produk tampil saat ini.{' '}
            {activeBusinessModeCount > 1
              ? 'Katalog beberapa mode digabung karena Mode Mix aktif.'
              : settings.mixModeEnabled
                ? 'Mode Mix siap menggabungkan katalog saat mode lain dinyalakan.'
                : activeBusinessModeCount === 1
                  ? 'Tanpa Mode Mix, hanya satu mode usaha katalog yang dapat aktif.'
                  : 'Mode usaha barang & stok belum aktif; katalog toko biasa dipakai.'}{' '}
            Bila fitur grosir dimatikan, harga di keranjang kembali ke harga jual normal. Data harga grosir,
            unit rental, dan riwayat sesi yang tersimpan tidak dihapus saat switch dimatikan. Fitur supplier
            dikelola lewat menu Supplier di navigasi. Menu fitur tambahan yang aktif (Laundry, Rental &amp;
            Penginapan, F&amp;B Sesi/Kamar, Voucher, Kartu Stempel, Supplier) tampil di navbar bagian Fitur
            Tambahan.
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Tampilan Struk</div>
            <div className="page-sub">
              Opsional — pilih template dan warna aksen struk thermal. Tanpa perubahan, struk tetap memakai
              tampilan klasik hitam-putih.
            </div>
          </div>
          <span className="badge badge-blue">{receiptTemplateMeta.label}</span>
        </div>
        <div className="card-body receipt-style">
          <div className="giveaway-settings-head">
            <div>
              <strong>Cetak struk otomatis</strong>
              <span>
                Setiap pembayaran berhasil (termasuk check-out rental) langsung menyiapkan struk thermal 58 mm
                lewat koneksi {printerConnectionLabel(settings.printerConnection)} dan membuka dialog cetak tanpa
                perlu menekan tombol cetak.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoPrintReceipt}
              className={`giveaway-switch ${settings.autoPrintReceipt ? 'on' : ''}`}
              onClick={() => updateSettings({ autoPrintReceipt: !settings.autoPrintReceipt })}
            >
              <span className="giveaway-knob" />
              {settings.autoPrintReceipt ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
          <div className="hint-box" style={{ marginBottom: 12 }}>
            <strong>Koneksi cetak otomatis: {printerConnectionLabel(settings.printerConnection)}.</strong>{' '}
            {printerGuidance(settings.printerConnection, '58 mm').message}
          </div>
          <div className="receipt-style-grid">
            <div className="receipt-style-controls">
              <div className="field">
                <span>Template struk</span>
                <div className="top-toolbar">
                  {RECEIPT_TEMPLATES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`chip ${receiptTemplate === option.value ? 'active' : ''}`}
                      onClick={() => updateSettings({ receiptTemplate: option.value })}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <span className="field-note">{receiptTemplateMeta.note}</span>
              </div>

              <div className="field">
                <span>Warna aksen struk</span>
                <div className="accent-swatches">
                  {RECEIPT_ACCENTS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`accent-swatch ${receiptAccent === color ? 'active' : ''}`}
                      style={{ background: color }}
                      onClick={() => updateSettings({ receiptAccent: color })}
                      aria-label={`Pakai warna struk ${color}`}
                      title={color}
                    />
                  ))}
                  <label className="accent-custom">
                    <input
                      type="color"
                      value={receiptAccent}
                      onChange={(event) => updateSettings({ receiptAccent: event.target.value })}
                      aria-label="Warna aksen struk kustom"
                    />
                    <span>Kustom</span>
                  </label>
                </div>
                <span className="field-note">
                  Dipakai untuk nama toko, garis pemisah, dan baris total. Pilih warna gelap agar hasil cetak
                  tetap jelas di printer thermal.
                </span>
              </div>

              <div className="form-actions">
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() =>
                    updateSettings({ receiptTemplate: 'classic', receiptAccent: DEFAULT_RECEIPT_ACCENT })
                  }
                >
                  <Icon name="refresh" size={16} /> Kembalikan default
                </button>
              </div>
            </div>

            <div
              className={`receipt-preview template-${receiptTemplate}`}
              style={{ '--receipt-accent': receiptAccent } as CSSProperties}
            >
              <div className="receipt-preview-head">
                <strong>{settings.name || 'Nama toko'}</strong>
                {settings.tagline && <span>{settings.tagline}</span>}
              </div>
              <div className="receipt-preview-rule" />
              <div className="receipt-preview-title">STRUK PEMBAYARAN</div>
              <div className="receipt-preview-rule" />
              <div className="receipt-preview-row">
                <span>No. Pesanan</span>
                <span>INV-261202-001</span>
              </div>
              <div className="receipt-preview-row">
                <span>Kasir</span>
                <span>{settings.cashier || 'Kasir'}</span>
              </div>
              <div className="receipt-preview-rule" />
              <div className="receipt-preview-row">
                <span>2x Kopi Susu Senja</span>
                <span>Rp 50.000</span>
              </div>
              <div className="receipt-preview-row">
                <span>1x Croissant Butter</span>
                <span>Rp 26.000</span>
              </div>
              <div className="receipt-preview-rule" />
              <div className="receipt-preview-row receipt-preview-total">
                <span>TOTAL</span>
                <span>Rp 76.000</span>
              </div>
            </div>
          </div>
          <PrinterPanel />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">WiFi &amp; Sosial Media di Struk</div>
            <div className="page-sub">
              Opsional — tampilkan info WiFi dan akun sosial media toko di struk thermal dan gambar struk
              yang dibagikan.
            </div>
          </div>
        </div>
        <div className="card-body receipt-style">
          <div className="giveaway-settings-head">
            <div>
              <strong>Tampilkan WiFi di struk</strong>
              <span>
                SSID, username, dan password WiFi dicetak di bagian bawah struk. Username dan password boleh
                dikosongkan bila tidak diperlukan.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.wifiEnabled}
              aria-label="Tampilkan WiFi di struk"
              className={`giveaway-switch ${settings.wifiEnabled ? 'on' : ''}`}
              onClick={() => updateSettings({ wifiEnabled: !settings.wifiEnabled })}
            >
              <span className="giveaway-knob" />
              {settings.wifiEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
          <div className="form-grid" style={{ marginTop: 10 }}>
            <label className="field">
              <span>SSID WiFi</span>
              <input
                value={settings.wifiSsid}
                onChange={(event) => updateSettings({ wifiSsid: event.target.value })}
                placeholder="Contoh: KopiSenja_Guest"
              />
            </label>
            <label className="field">
              <span>Username WiFi (opsional)</span>
              <input
                value={settings.wifiUsername}
                onChange={(event) => updateSettings({ wifiUsername: event.target.value })}
                placeholder="Kosongkan bila tanpa username"
                autoComplete="off"
              />
            </label>
            <label className="field span-2">
              <span>Password WiFi (opsional)</span>
              <input
                type="text"
                value={settings.wifiPassword}
                onChange={(event) => updateSettings({ wifiPassword: event.target.value })}
                placeholder="Kosongkan bila tanpa password"
                autoComplete="off"
                spellCheck={false}
              />
              <span className="field-note">
                Password tercetak apa adanya di struk, jadi hanya aktifkan WiFi bila aman untuk pelanggan.
              </span>
            </label>
          </div>

          <div className="divider" />

          <div className="giveaway-settings-head">
            <div>
              <strong>Tampilkan sosial media kustom di struk</strong>
              <span>
                Tulis akun sosial media toko satu baris satu akun, misalnya “Instagram: @kopisenja”. Maksimal
                8 baris ditampilkan di struk.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.socialEnabled}
              aria-label="Tampilkan sosial media di struk"
              className={`giveaway-switch ${settings.socialEnabled ? 'on' : ''}`}
              onClick={() => updateSettings({ socialEnabled: !settings.socialEnabled })}
            >
              <span className="giveaway-knob" />
              {settings.socialEnabled ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
          <label className="field" style={{ marginTop: 10 }}>
            <span>Sosial media kustom</span>
            <textarea
              rows={4}
              value={settings.socialText}
              onChange={(event) => updateSettings({ socialText: event.target.value })}
              placeholder={'Instagram: @kopisenja\nTikTok: @kopisenja\nWhatsApp: 0812-3456-7890'}
            />
          </label>
          <div className="hint-box">
            Info WiFi dan sosial media hanya tercetak bila switch aktif dan isinya tidak kosong. Struk yang
            sudah tersimpan tidak berubah; aturan ini berlaku untuk cetak dan bagikan struk berikutnya.
          </div>
        </div>
      </section>

      <DetectionPanel />

      <AccountPanel />

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Suara &amp; Animasi</div>
            <div className="page-sub">
              Notifikasi push &amp; toast maskot, suara tanpa API key (Sound of Text API atau browser), dan kontrol
              animasi.
            </div>
          </div>
          <span className={`badge ${settings.voiceEnabled ? 'badge-green' : 'badge-gray'}`}>
            {settings.voiceEnabled ? 'Suara aktif' : 'Suara nonaktif'}
          </span>
        </div>
        <div className="card-body">
          <div className="giveaway-settings">
            <div className="giveaway-settings-head">
              <div>
                <strong>Notifikasi push &amp; toast</strong>
                <span>Setiap notifikasi penting tampil dengan animasi maskot 3D dan ikon push yang sama.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.notificationsEnabled}
                className={`giveaway-switch ${settings.notificationsEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ notificationsEnabled: !settings.notificationsEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.notificationsEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <label className="field">
              <span>Hapus notifikasi yang sudah dibaca setelah (bulan)</span>
              <input
                type="number"
                min={1}
                max={24}
                step={1}
                value={settings.notificationRetentionMonths ?? 1}
                aria-label="Lama notifikasi yang sudah dibaca disimpan dalam bulan"
                onChange={(event) => {
                  const value = Math.round(Number(event.target.value));
                  updateSettings({
                    notificationRetentionMonths: Math.min(24, Math.max(1, Number.isFinite(value) ? value : 1)),
                  });
                }}
              />
              <span className="field-note">
                Notifikasi yang sudah dibaca tetap tampil di lonceng selama {settings.notificationRetentionMonths ?? 1}{' '}
                bulan, lalu dihapus otomatis. Bawaan 1 bulan; isi 1–24 bulan.
              </span>
            </label>

            <div className="giveaway-settings-head">
              <div>
                <strong>Notifikasi push PWA</strong>
                <span>
                  Pesanan baru dan pesanan siap diambil dikirim ke sistem operasi, jadi tetap terlihat walau tab
                  sedang di belakang layar atau aplikasi sudah dipasang ke layar utama.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.pushEnabled}
                className={`giveaway-switch ${settings.pushEnabled ? 'on' : ''}`}
                onClick={() => void togglePush()}
              >
                <span className="giveaway-knob" />
                {settings.pushEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="push-row">
              <span
                className={`badge ${
                  pushPerm === 'granted'
                    ? 'badge-green'
                    : pushPerm === 'denied'
                      ? 'badge-red'
                      : 'badge-gray'
                }`}
              >
                Izin: {pushStatus}
              </span>
              <span className={`badge ${pushSub.subscribed ? 'badge-green' : 'badge-gray'}`}>
                Web Push: {pushSub.subscribed ? 'berlangganan' : pushSub.supported ? 'belum berlangganan' : 'tidak didukung'}
              </span>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => void testPush()}>
                <Icon name="alert" size={14} /> Kirim notifikasi uji
              </button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={testSweetAlert}>
                <Icon name="info" size={14} /> Tes SweetAlert2
              </button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={testNotyf}>
                <Icon name="check" size={14} /> Tes Notyf
              </button>
            </div>

            <label className="field">
              <span>Kunci publik VAPID (opsional untuk Web Push dari server)</span>
              <input
                value={settings.pushVapidPublicKey}
                onChange={(event) => updateSettings({ pushVapidPublicKey: event.target.value.trim() })}
                placeholder="BEl62iUYgUivxIkv69yViEuiBIa-…"
                spellCheck={false}
                autoCapitalize="off"
              />
              <span className="hint-box">
                Isi kunci publik VAPID dari server pengirim push Anda (atau atur lewat env{' '}
                <code>VITE_VAPID_PUBLIC_KEY</code>) agar perangkat membuat langganan Web Push. Tanpa kunci ini,
                notifikasi service worker lokal tetap berfungsi saat tab diminimize atau layar dikunci selama
                aplikasi masih terbuka. Push saat aplikasi ditutup total membutuhkan server pengirim dengan kunci
                privat VAPID.
              </span>
            </label>

            {pushNote && <div className="hint-box">{pushNote}</div>}
            <div className="hint-box">
              Pita peringatan lengket di atas halaman menampilkan status offline/online, popup penting memakai
              SweetAlert2, dan pesan singkat memakai Notyf. Notifikasi HP dikirim lewat Service Worker +
              Notifications API (izin wajib diberikan, situs dibuka lewat HTTPS). Di iPhone, pasang dulu lewat
              “Tambahkan ke Layar Utama” (iOS 16.4+). Notifikasi layar kunci tetap muncul saat tab diminimize
              atau layar dikunci; untuk aplikasi ditutup total diperlukan langganan Web Push + server pengirim.
            </div>

            <div className="giveaway-settings-head">
              <div>
                <strong>Notifikasi suara</strong>
                <span>
                  Semua notifikasi dibacakan: pembayaran tunai, QRIS, dan split bill berhasil, pesanan baru,
                  perubahan status pesanan, piutang, penutupan kasir, serta ringkasan tiap halaman saat dibuka.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.voiceEnabled}
                className={`giveaway-switch ${settings.voiceEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ voiceEnabled: !settings.voiceEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.voiceEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="giveaway-settings-head">
              <div>
                <strong>Bunyi bip keranjang</strong>
                <span>
                  Bunyi bip pendek setiap produk ditambahkan ke keranjang, baik lewat klik produk, scan barcode, maupun
                  add-on, serta saat scan stok dan scan barcode dari gambar berhasil.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.addToCartBeepEnabled}
                aria-label="Bunyi bip saat produk ditambahkan ke keranjang"
                className={`giveaway-switch ${settings.addToCartBeepEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ addToCartBeepEnabled: !settings.addToCartBeepEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.addToCartBeepEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <label className="field">
              <span>Sumber suara</span>
              <select
                value={settings.voiceEngine}
                onChange={(event) =>
                  updateSettings({ voiceEngine: event.target.value as 'soundoftext' | 'browser' })
                }
              >
                <option value="soundoftext">Sound of Text API (gratis, tanpa API key)</option>
                <option value="browser">Suara browser (offline)</option>
              </select>
              <span className="field-note">
                Sound of Text butuh internet. Bila gagal atau offline, suara browser dipakai otomatis.
              </span>
            </label>

            <div className="giveaway-settings-head">
              <div>
                <strong>Putar voice note chat otomatis</strong>
                <span>Voice note dari perangkat lain diputar saat memungkinkan; tetap ada tombol putar manual.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.chatAutoplayVoice}
                className={`giveaway-switch ${settings.chatAutoplayVoice ? 'on' : ''}`}
                onClick={() => updateSettings({ chatAutoplayVoice: !settings.chatAutoplayVoice })}
              >
                <span className="giveaway-knob" />
                {settings.chatAutoplayVoice ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="giveaway-settings-head">
              <div>
                <strong>Bubble Screen (pintasan logo)</strong>
                <span>
                  Tombol gelembung melayang berisi logo toko sebagai pintasan cepat ke Kasir, Pesanan, Produk,
                  Transaksi, Laporan, dan Pengaturan. Seret untuk memindahkan; ketuk untuk membuka pintasan.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Bubble Screen"
                aria-checked={settings.bubbleScreenEnabled}
                className={`giveaway-switch ${settings.bubbleScreenEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ bubbleScreenEnabled: !settings.bubbleScreenEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.bubbleScreenEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="giveaway-settings-head">
              <div>
                <strong>Animasi maskot &amp; antarmuka</strong>
                <span>Matikan bila perangkat lambat atau Anda lebih nyaman tanpa gerak.</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.animationsEnabled}
                className={`giveaway-switch ${settings.animationsEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ animationsEnabled: !settings.animationsEnabled })}
              >
                <span className="giveaway-knob" />
                {settings.animationsEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
          </div>

          <div className="form-actions">
            <button className="btn btn-ghost" onClick={testVoice}>
              <Icon name="mic" size={16} /> Coba suara
            </button>
            <button
              className="btn btn-ghost"
              onClick={() =>
                notifyEvent({
                  title: 'Maskot siap memberitahu',
                  message: 'Notifikasi dalam aplikasi dan push memakai animasi maskot 3D dari image_to_motion.png.',
                  tone: 'success',
                  motion: 'happy',
                  push: true,
                  tag: 'kasir-test-notify',
                })
              }
            >
              <Icon name="alert" size={16} /> Coba notifikasi
            </button>
            {voiceNote && <span className="badge badge-green">{voiceNote}</span>}
          </div>

          <div className="hint-box" style={{ marginTop: 12 }}>
            Suara diputar hanya setelah Anda menekan tombol (kebijakan autoplay browser). Sound of Text API
            bersifat gratis dan tidak memerlukan API key; kredit tetap ke soundoftext.com.
          </div>
        </div>
      </section>

      <div className="hint-box">
        Catatan: data disimpan di perangkat ini (localStorage). QRIS contoh bersifat demo — unggah QRIS merchant
        Anda sendiri agar pembayaran benar-benar diterima.
      </div>
    </div>
  );
}
