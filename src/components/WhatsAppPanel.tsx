/**
 * Panel WhatsApp (fitur AssistiveTouch): satu jendela medium berisi tiga fitur —
 * 1) chat WhatsApp resmi (wa.me / WhatsApp Web), 2) penjadwal pesan, 3) bulk
 * sender satu-per-satu. Semua tautan memakai kanal resmi WhatsApp; pesan tetap
 * dikirim dari tab WhatsApp yang dibuka (browser tidak bisa mengirim diam-diam).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { usePersisted } from '../lib/storage';
import { formatDateTime, uid } from '../lib/format';
import { notifyEvent } from '../lib/notify';
import {
  WA_DELAY_DEFAULT,
  WA_DELAY_MAX,
  WA_STATUS_LABEL,
  WA_TEMPLATES,
  csvToContactLines,
  displayPhone,
  fillTemplate,
  isValidPhone,
  parseContacts,
  toLocalInput,
  waLink,
  webWaLink,
  type WaBulkContact,
  type WaDraft,
  type WaSchedule,
  type WaScheduleStatus,
} from '../lib/whatsapp';
import { Icon } from './Icons';
import { WhatsAppIcon } from './WhatsAppIcon';

type Tab = 'chat' | 'schedule' | 'bulk';

/** Status sesi WhatsApp Web: belum login, menunggu scan QR, atau sudah terhubung. */
type WaWebSession = 'out' | 'pending' | 'in';

/** Jeda antara klik tombol 1 (buka chat) dan tombol 2 (lanjut WhatsApp Web). */
const AUTO_STEP_MS = 1600;

const TABS: { value: Tab; label: string; icon: 'pos' | 'clock' | 'share' }[] = [
  { value: 'chat', label: 'WhatsApp', icon: 'pos' },
  { value: 'schedule', label: 'Scheduler', icon: 'clock' },
  { value: 'bulk', label: 'Bulk', icon: 'share' },
];

const STATUS_TONE: Record<WaScheduleStatus, string> = {
  pending: 'wa-badge-wait',
  due: 'wa-badge-due',
  opened: 'wa-badge-open',
  sent: 'wa-badge-sent',
  cancelled: 'wa-badge-cancel',
};

/**
 * Buka tautan di tab baru dan kembalikan tabnya. Handle tab dipakai langkah 2
 * auto send: tab chat yang sama dilanjutkan ke WhatsApp Web, jadi tidak perlu
 * pop-up kedua yang biasanya diblokir browser.
 */
function openLink(url: string): Window | null {
  try {
    const tab = window.open('', '_blank');
    if (!tab) return null;
    try {
      tab.opener = null;
    } catch {
      /* abaikan: sebagian browser melarang set opener */
    }
    tab.location.href = url;
    return tab;
  } catch {
    return null;
  }
}


export function WhatsAppPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, stampCards } = useStore();
  const [tab, setTab] = useState<Tab>('chat');
  const [schedules, setSchedules] = usePersisted<WaSchedule[]>('kasir.waSchedules.v1', []);
  const [draft, setDraft] = usePersisted<WaDraft>('kasir.waBulkDraft.v1', {
    raw: '',
    template: WA_TEMPLATES[0].body,
    delaySec: WA_DELAY_DEFAULT,
  });

  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState(WA_TEMPLATES[0].body);
  const [chatError, setChatError] = useState('');
  const [notice, setNotice] = useState('');

  const [schedPhone, setSchedPhone] = useState('');
  const [schedName, setSchedName] = useState('');
  const [schedAt, setSchedAt] = useState(() =>
    toLocalInput(new Date(Date.now() + 5 * 60_000).toISOString()),
  );
  const [schedMessage, setSchedMessage] = useState(WA_TEMPLATES[1].body);

  const [queue, setQueue] = useState<WaBulkContact[]>([]);
  const [cursor, setCursor] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const [session, setSession] = usePersisted<WaWebSession>('kasir.waWebSession.v1', 'out');
  const [autoRunning, setAutoRunning] = useState(false);
  const csvRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Auto send berjalan berantai: satu daftar timer supaya bisa dihentikan total
  // (tombol Hentikan, Reset, logout, atau saat komponen dilepas).
  const autoTimers = useRef<number[]>([]);
  const autoRunningRef = useRef(false);
  const loginWarnAt = useRef(0);
  const queueRef = useRef<WaBulkContact[]>(queue);
  queueRef.current = queue;
  const runBulkRef = useRef<(index: number, chain: boolean) => void>(() => {});
  const laterAuto = useCallback((run: () => void, ms = AUTO_STEP_MS) => {
    const id = window.setTimeout(run, ms);
    autoTimers.current.push(id);
  }, []);

  useEffect(
    () => () => {
      autoTimers.current.forEach((id) => window.clearTimeout(id));
      autoTimers.current = [];
    },
    [],
  );

  /** Jeda antar pesan bulk: 0–120 detik, bawaan 8 detik. */
  const delaySec = Math.max(0, Math.min(WA_DELAY_MAX, Math.round(draft.delaySec ?? WA_DELAY_DEFAULT)));

  // Hitung mundur jeda supaya tombol kirim berikutnya tidak bisa ditekan cepat.
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  // Peringatan sebelum login WhatsApp Web (scan QR): web.whatsapp.com resmi,
  // tetapi tiga fitur panel ini buatan komunitas. Toast + push browser diberi
  // jeda 60 detik supaya tidak menumpuk saat tombol ditekan berkali-kali.
  const warnedAt = useRef(0);
  const warnBeforeLogin = useCallback(() => {
    if (Date.now() - warnedAt.current < 60_000) return;
    warnedAt.current = Date.now();
    notifyEvent({
      title: 'WhatsApp Web resmi — fitur 1, 2, 3 buatan komunitas',
      message:
        'web.whatsapp.com ini resmi. Fitur 1 (Chat WA), 2 (Scheduler), dan 3 (Bulk) buatan komunitas, bukan dari WhatsApp. Sebaiknya gunakan nomor yang jarang digunakan 😊',
      tone: 'warning',
      motion: 'due',
      push: true,
      tag: 'wa-login-warning',
      voiceText:
        'WhatsApp Web resmi, tetapi fitur satu, dua, dan tiga buatan komunitas. Sebaiknya gunakan nomor yang jarang digunakan.',
    });
  }, []);

  // Pindah tab selalu mulai dari atas dan tanpa pesan lama dari tab sebelumnya.
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    setNotice('');
  }, [tab]);

  // Peringatan resmi/komunitas muncul saat panel dibuka, sebelum pengguna
  // menekan tombol login WhatsApp Web (scan QR).
  useEffect(() => {
    if (open) warnBeforeLogin();
  }, [open, warnBeforeLogin]);

  const pendingCount = schedules.filter((item) => item.status === 'pending').length;

  /** Toast penanda auto send berhasil (maskot motion) dan saat tab diblokir. */
  function toastSent(label: string) {
    notifyEvent({
      title: 'Auto send berhasil terkirim',
      message: `${label} • chat WhatsApp Web terbuka dengan pesan yang sudah terisi.`,
      tone: 'success',
      motion: 'happy',
      tag: `wa-auto-sent-${label}`,
      voice: false,
    });
  }

  function toastBlocked(label: string) {
    notifyEvent({
      title: 'Auto send tertahan browser',
      message: `Tab WhatsApp Web untuk ${label} diblokir. Izinkan pop-up untuk situs ini, lalu lanjutkan manual.`,
      tone: 'warning',
      motion: 'due',
      tag: 'wa-auto-blocked',
      voice: false,
    });
  }

  /** Scheduler & bulk hanya jalan setelah WhatsApp Web login di perangkat ini. */
  function requireLogin(action: string) {
    if (session === 'in') return true;
    setNotice(`Login WhatsApp Web dulu sebelum memakai ${action}.`);
    notifyEvent({
      title: 'Login WhatsApp Web dulu',
      message: `Fitur ${action} mengirim lewat WhatsApp Web. Scan QR sekali di bar login atas panel ini, lalu auto send bisa berjalan.`,
      tone: 'warning',
      motion: 'due',
      tag: 'wa-login-required',
      voice: false,
    });
    return false;
  }

  function startWaLogin(url = 'https://web.whatsapp.com') {
    const opened = openLink(url);
    setSession('pending');
    setNotice(
      opened
        ? 'Tab WhatsApp Web dibuka. Scan QR, lalu tekan "Saya sudah login".'
        : 'Browser memblokir tab WhatsApp Web. Izinkan pop-up lalu coba lagi.',
    );
  }

  /**
   * Auto send membuka chat WhatsApp Web berisi pesan dalam satu tab. Tombol 1
   * ("Buka sekarang") dan tombol 2 ("Lanjutkan ke WhatsApp Web") tetap dipakai
   * untuk alur manual; saat otomatis keduanya digabung karena browser
   * memblokir pop-up kedua yang dibuka berurutan.
   */
  function autoSendTo(
    target: { phone: string; name: string; message: string },
    onStep: (step: 'opened' | 'sent' | 'blocked') => void,
  ) {
    const text = fillTemplate(target.message, { name: target.name, store: settings.name });
    const label = target.name || displayPhone(target.phone);
    const opened = openLink(webWaLink(target.phone, text));
    if (!opened) {
      toastBlocked(label);
      onStep('blocked');
      return;
    }
    toastSent(label);
    onStep('sent');
  }

  function runScheduleSend(item: WaSchedule, auto: boolean) {
    if (!requireLogin('scheduler')) return;
    const label = item.name || displayPhone(item.phone);
    const text = fillTemplate(item.message, { name: item.name, store: settings.name });
    if (!auto) {
      // Manual: langkah 1 buka chat, langkah 2 lewat tombol di kartu jadwal.
      const opened = openLink(waLink(item.phone, text));
      if (!opened) {
        toastBlocked(label);
        setNotice('Browser memblokir tab baru. Izinkan pop-up lalu coba lagi.');
        return;
      }
      updateSchedule(item.id, { status: 'opened', openedAt: new Date().toISOString() });
      setNotice(`Chat ${label} dibuka. Tekan "Lanjutkan ke WhatsApp Web" untuk melanjutkan.`);
      return;
    }
    setNotice(`Auto send ${label} berjalan — chat WhatsApp Web dibuka otomatis.`);
    autoSendTo(item, (step) => {
      if (step === 'sent') {
        updateSchedule(item.id, { status: 'sent', openedAt: new Date().toISOString() });
      } else if (step === 'blocked') {
        // Jangan ulang tiap 15 detik: tandai perlu dibuka, kasir menekan tombolnya.
        updateSchedule(item.id, { status: 'due' });
        setNotice(`Tab WhatsApp diblokir browser untuk ${label}. Izinkan pop-up lalu tekan tombolnya lagi.`);
      }
    });
  }

  function fireDue() {
    const now = Date.now();
    const due = schedules.filter(
      (item) => item.status === 'pending' && new Date(item.sendAt).getTime() <= now,
    );
    if (!due.length) return;
    if (session !== 'in') {
      // Tahan sampai login: jadwal ditandai "Perlu dibuka" lalu dikembalikan ke
      // antrean otomatis begitu kasir menekan "Saya sudah login".
      setSchedules((prev) =>
        prev.map((item) =>
          due.some((entry) => entry.id === item.id) ? { ...item, status: 'due' } : item,
        ),
      );
      // Toast peringatan login cukup sekali per menit agar tidak menumpuk.
      if (now - loginWarnAt.current > 60_000) {
        loginWarnAt.current = now;
        notifyEvent({
          title: 'Login WhatsApp Web dulu',
          message: `${due.length} jadwal jatuh tempo ditahan sampai WhatsApp Web login. Auto send jalan otomatis setelah login.`,
          tone: 'warning',
          motion: 'due',
          tag: 'wa-login-required',
          voice: false,
        });
      }
      return;
    }
    due.forEach((item) => runScheduleSend(item, true));
  }

  // Cek jadwal tiap 15 detik — termasuk saat panel tertutup, selama
  // AssistiveTouch aktif (komponen ini tetap terpasang). Callback disimpan di
  // ref agar interval tidak di-reset setiap komponen re-render.
  const fireRef = useRef(fireDue);
  fireRef.current = fireDue;
  const firstCheck = useRef(false);
  useEffect(() => {
    if (!firstCheck.current) {
      firstCheck.current = true;
      fireRef.current();
    }
    const timer = window.setInterval(() => fireRef.current(), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const parsed = useMemo(() => parseContacts(draft.raw), [draft.raw]);
  const current = queue[cursor];
  const doneCount = queue.filter((item) => item.status !== 'pending').length;

  function fillChat(target: { name: string; phone: string }) {
    setName(target.name);
    setPhone(target.phone);
    setChatError('');
  }

  function sendChat(kind: 'web' | 'wa') {
    if (!isValidPhone(phone)) {
      setChatError('Nomor belum valid. Contoh: 0812-3456-7890 atau 6281234567890.');
      return;
    }
    const text = fillTemplate(message, { name, store: settings.name });
    if (kind === 'web') {
      warnBeforeLogin();
      startWaLogin(webWaLink(phone, text));
      setChatError('');
      return;
    }
    const opened = openLink(waLink(phone, text));
    setChatError(
      opened ? '' : 'Browser memblokir tab baru. Izinkan pop-up untuk situs ini lalu coba lagi.',
    );
    if (opened) setNotice(`Chat ${name || displayPhone(phone)} dibuka di WhatsApp.`);
  }

  function addSchedule() {
    if (!requireLogin('scheduler')) return;
    if (!isValidPhone(schedPhone)) {
      setNotice('Nomor jadwal belum valid. Contoh: 0812-3456-7890.');
      return;
    }
    if (!schedMessage.trim()) {
      setNotice('Isi pesan jadwal tidak boleh kosong.');
      return;
    }
    const at = new Date(schedAt);
    if (Number.isNaN(at.getTime())) {
      setNotice('Waktu kirim belum diisi.');
      return;
    }
    const entry: WaSchedule = {
      id: uid('wa'),
      phone: schedPhone,
      name: schedName.trim(),
      message: schedMessage.trim(),
      sendAt: at.toISOString(),
      createdAt: new Date().toISOString(),
      status: 'pending',
    };
    setSchedules((prev) => [...prev, entry].sort((a, b) => a.sendAt.localeCompare(b.sendAt)));
    setSchedName('');
    setSchedPhone('');
    setNotice(`Jadwal untuk ${entry.name || displayPhone(entry.phone)} disimpan.`);
  }

  function updateSchedule(id: string, patch: Partial<WaSchedule>) {
    setSchedules((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function removeSchedule(id: string) {
    setSchedules((prev) => prev.filter((item) => item.id !== id));
  }

  /** Tombol 2 scheduler: lanjut ke WhatsApp Web untuk jadwal yang chat-nya sudah terbuka. */
  function continueScheduleWeb(item: WaSchedule) {
    if (!requireLogin('scheduler')) return;
    const label = item.name || displayPhone(item.phone);
    const text = fillTemplate(item.message, { name: item.name, store: settings.name });
    const opened = openLink(webWaLink(item.phone, text));
    if (!opened) {
      toastBlocked(label);
      setNotice('Browser memblokir tab WhatsApp Web. Izinkan pop-up lalu coba lagi.');
      return;
    }
    updateSchedule(item.id, { status: 'sent', openedAt: new Date().toISOString() });
    toastSent(label);
  }

  /** Impor berkas CSV berisi nomor & nama; hasilnya ditempel ke daftar kontak. */
  async function importCsv(file: File | undefined) {
    if (!file) return;
    try {
      const { lines, skipped } = csvToContactLines(await file.text());
      if (!lines.length) {
        setNotice('Tidak ada nomor valid di file CSV. Pastikan ada kolom nomor WhatsApp.');
        return;
      }
      setDraft({
        ...draft,
        raw: [draft.raw.trim(), lines.join('\n')].filter(Boolean).join('\n'),
      });
      setNotice(
        `${lines.length} kontak diimpor dari ${file.name}${skipped > 0 ? ` • ${skipped} baris dilewati` : ''}.`,
      );
    } catch {
      setNotice('File CSV gagal dibaca. Coba simpan ulang sebagai CSV lalu impor lagi.');
    }
  }

  /** Hentikan auto send berantai dan bersihkan timer yang belum jalan. */
  function stopAuto(notice?: string) {
    autoRunningRef.current = false;
    setAutoRunning(false);
    autoTimers.current.forEach((id) => window.clearTimeout(id));
    autoTimers.current = [];
    if (notice) setNotice(notice);
  }

  /**
   * Satu putaran bulk: "Buka chat & lanjut" membuka chat WhatsApp Web berisi
   * pesan (langkah 2 otomatis). chain=true melanjutkan ke kontak berikutnya
   * setelah jeda, chain=false hanya kontak ini (tombol manual).
   */
  function runBulkSequence(index: number, chain: boolean) {
    const items = queueRef.current;
    const item = items[index];
    if (!item) {
      if (chain) stopAuto('Semua kontak di antrean sudah diproses.');
      return;
    }
    const text = fillTemplate(draft.template, { name: item.name, store: settings.name });
    const label = item.name || displayPhone(item.phone);
    const opened = openLink(webWaLink(item.phone, text));
    if (!opened) {
      toastBlocked(label);
      if (chain) {
        stopAuto(
          'Auto send berhenti: tab WhatsApp diblokir browser. Izinkan pop-up lalu tekan "Lanjutkan auto".',
        );
      } else {
        setNotice('Browser memblokir tab baru. Izinkan pop-up lalu coba lagi.');
      }
      return;
    }
    setQueue((prev) =>
      prev.map((entry, position) => (position === index ? { ...entry, status: 'sent' } : entry)),
    );
    setCursor(index + 1);
    setCooldown(delaySec);
    toastSent(label);
    if (!chain) return;
    if (index + 1 >= items.length) {
      stopAuto(`${items.length} kontak selesai dikirim otomatis.`);
      return;
    }
    laterAuto(() => {
      setCooldown(0);
      runBulkRef.current(index + 1, true);
    }, Math.max(1200, delaySec * 1000));
  }
  runBulkRef.current = runBulkSequence;

  function startBulk() {
    if (!requireLogin('bulk')) return;
    const { contacts } = parseContacts(draft.raw, Date.now() % 10000);
    if (!contacts.length) {
      setNotice('Belum ada nomor valid di daftar kontak.');
      return;
    }
    queueRef.current = contacts;
    setQueue(contacts);
    setCursor(0);
    setCooldown(0);
    autoRunningRef.current = true;
    setAutoRunning(true);
    setNotice(
      `${contacts.length} kontak masuk antrean auto send — chat WhatsApp Web dibuka otomatis, jeda ${delaySec} detik.`,
    );
    runBulkSequence(0, true);
  }

  function resumeAuto() {
    if (!queue.length) return;
    if (!requireLogin('bulk')) return;
    autoRunningRef.current = true;
    setAutoRunning(true);
    setCooldown(0);
    runBulkSequence(cursor, true);
  }

  function resetQueue() {
    stopAuto();
    setQueue([]);
    setCursor(0);
    setCooldown(0);
  }

  function sendBulkCurrent() {
    if (!current) return;
    if (!requireLogin('bulk')) return;
    runBulkSequence(cursor, false);
  }

  function skipBulkCurrent() {
    setQueue((prev) =>
      prev.map((item, index) => (index === cursor ? { ...item, status: 'skipped' } : item)),
    );
    setCursor((value) => value + 1);
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="wa-panel" role="dialog" aria-label="WhatsApp — chat, penjadwal, dan bulk">
      <header className="wa-head">
        <span className="wa-logo">
          <WhatsAppIcon size={20} />
        </span>
        <div className="wa-title">
          <strong>WhatsApp</strong>
          <small>{settings.name} • chat, scheduler &amp; bulk</small>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Tutup WhatsApp" type="button">
          <Icon name="close" size={16} />
        </button>
      </header>

      <div className="wa-tabs" role="tablist" aria-label="Fitur WhatsApp">
        {TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={tab === item.value}
            className={`wa-tab ${tab === item.value ? 'active' : ''}`}
            onClick={() => setTab(item.value)}
          >
            {item.value === 'schedule' && pendingCount > 0 && (
              <span className="wa-tab-count">{pendingCount}</span>
            )}
            {item.label}
          </button>
        ))}
      </div>

      <div className={`wa-login ${session === 'in' ? 'is-in' : session === 'pending' ? 'is-pending' : ''}`}>
        <span className="wa-login-state" aria-hidden="true" />
        <div className="wa-login-text">
          <strong>
            {session === 'in'
              ? 'WhatsApp Web terhubung'
              : session === 'pending'
                ? 'Menunggu scan QR WhatsApp Web'
                : 'Belum login WhatsApp Web'}
          </strong>
          <small>
            {session === 'in'
              ? 'Auto send scheduler & bulk siap berjalan otomatis.'
              : session === 'pending'
                ? 'Scan QR di tab WhatsApp Web, lalu tekan "Saya sudah login".'
                : 'Scheduler & bulk wajib login WhatsApp Web sekali di perangkat ini.'}
          </small>
        </div>
        {session === 'in' ? (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setSession('out');
              stopAuto('Login WhatsApp Web dilepas. Auto send dihentikan.');
              setNotice('Login WhatsApp Web dilepas. Scheduler & bulk butuh login ulang.');
            }}
          >
            Keluar
          </button>
        ) : session === 'pending' ? (
          <>
            <button type="button" className="btn btn-sm btn-soft" onClick={() => startWaLogin()}>
              Buka ulang
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                setSession('in');
                setSchedules((prev) =>
                  prev.map((item) =>
                    item.status === 'due' ? { ...item, status: 'pending' } : item,
                  ),
                );
                setNotice('WhatsApp Web ditandai terhubung. Auto send siap dipakai.');
              }}
            >
              <Icon name="check" size={12} /> Saya sudah login
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-sm btn-primary" onClick={() => startWaLogin()}>
            <WhatsAppIcon size={12} /> Login WhatsApp Web
          </button>
        )}
      </div>

      <div className="wa-body" ref={bodyRef}>
        {tab === 'chat' && (
          <div className="wa-form">
            <div className="wa-hint">
              Pesan dibuka lewat kanal resmi WhatsApp (wa.me / web.whatsapp.com). WhatsApp tidak
              mengizinkan situs lain menyematkan tampilannya, jadi chat tampil di tab WhatsApp Anda.
            </div>
            <div className="wa-hint wa-hint-warn">
              <strong>web.whatsapp.com ini resmi</strong> — tetapi fitur <strong>1</strong> (Chat WA),{' '}
              <strong>2</strong> (Scheduler), dan <strong>3</strong> (Bulk) di panel ini{' '}
              <strong>buatan komunitas</strong>, bukan dari WhatsApp. Sebaiknya gunakan nomor yang
              jarang digunakan 😊
            </div>

            <label className="wa-field">
              <span>Nomor WhatsApp</span>
              <input
                value={phone}
                inputMode="tel"
                placeholder="0812-3456-7890"
                onChange={(event) => {
                  setPhone(event.target.value);
                  setChatError('');
                }}
              />
            </label>
            <label className="wa-field">
              <span>Nama pelanggan (opsional)</span>
              <input
                value={name}
                placeholder="Budi"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="wa-field">
              <span>Pesan</span>
              <textarea
                rows={4}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Halo {nama}, …"
              />
              <small className="wa-note">
                Placeholder: <code>{'{nama}'}</code> dan <code>{'{toko}'}</code> diganti otomatis.
              </small>
            </label>

            <div className="wa-chip-row">
              {WA_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className="chip"
                  onClick={() => setMessage(template.body)}
                >
                  {template.label}
                </button>
              ))}
            </div>

            {stampCards.length > 0 && (
              <div className="wa-quick">
                <span>Pelanggan kartu stempel</span>
                <div className="wa-chip-row">
                  {stampCards.slice(0, 6).map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      className="chip"
                      onClick={() => fillChat({ name: card.name, phone: card.phone })}
                    >
                      {card.name || displayPhone(card.phone)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chatError && <div className="wa-error">{chatError}</div>}

            <div className="wa-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => sendChat('wa')}>
                <WhatsAppIcon size={14} /> Buka di WhatsApp
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => sendChat('web')}>
                <Icon name="share" size={14} /> Login WhatsApp Web (QR)
              </button>
            </div>
            <div className="wa-preview">
              <strong>Pratinjau</strong>
              <p>{fillTemplate(message, { name, store: settings.name })}</p>
            </div>
          </div>
        )}

        {tab === 'schedule' && (
          <div className="wa-form">
            <div className="wa-hint">
              Jadwal memakai jam perangkat ini. Saat waktunya tiba, jadwal dikirim otomatis lewat{' '}
              WhatsApp Web dengan pesan yang sudah terisi — Anda tinggal menekan kirim. Tombol{' '}
              <strong>Buka sekarang</strong> dan <strong>Lanjutkan ke WhatsApp Web</strong> tersedia
              untuk mengirim manual. Izinkan pop-up agar tidak diblokir browser.
            </div>

            <div className="wa-grid-2">
              <label className="wa-field">
                <span>Nomor</span>
                <input
                  value={schedPhone}
                  inputMode="tel"
                  placeholder="0812…"
                  onChange={(event) => setSchedPhone(event.target.value)}
                />
              </label>
              <label className="wa-field">
                <span>Nama</span>
                <input
                  value={schedName}
                  placeholder="Opsional"
                  onChange={(event) => setSchedName(event.target.value)}
                />
              </label>
            </div>
            <label className="wa-field">
              <span>Waktu kirim</span>
              <input type="datetime-local" value={schedAt} onChange={(event) => setSchedAt(event.target.value)} />
            </label>
            <label className="wa-field">
              <span>Pesan</span>
              <textarea
                rows={3}
                value={schedMessage}
                onChange={(event) => setSchedMessage(event.target.value)}
              />
            </label>
            <div className="wa-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={addSchedule}>
                <Icon name="plus" size={14} /> Simpan jadwal
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSchedMessage(WA_TEMPLATES[1].body)}
              >
                Template pesanan siap
              </button>
            </div>

            <div className="wa-list">
              {schedules.length === 0 && (
                <div className="wa-empty">Belum ada jadwal. Simpan pesan pertama di atas.</div>
              )}
              {schedules.map((item) => (
                <div className="wa-schedule" key={item.id}>
                  <div className="wa-schedule-head">
                    <strong>{item.name || displayPhone(item.phone)}</strong>
                    <span className={`wa-badge ${STATUS_TONE[item.status]}`}>
                      {WA_STATUS_LABEL[item.status]}
                    </span>
                  </div>
                  <div className="wa-schedule-meta">
                    <Icon name="clock" size={12} /> {formatDateTime(item.sendAt)}
                  </div>
                  <p className="wa-schedule-text">
                    {fillTemplate(item.message, { name: item.name, store: settings.name })}
                  </p>
                  <div className="wa-schedule-actions">
                    {(item.status === 'pending' || item.status === 'due') && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => runScheduleSend(item, false)}
                      >
                        <WhatsAppIcon size={12} /> Buka sekarang
                      </button>
                    )}
                    {item.status === 'opened' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-soft"
                          onClick={() => continueScheduleWeb(item)}
                        >
                          <WhatsAppIcon size={12} /> Lanjutkan ke WhatsApp Web
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => updateSchedule(item.id, { status: 'sent' })}
                        >
                          <Icon name="check" size={12} /> Tandai terkirim
                        </button>
                      </>
                    )}
                    {(item.status === 'pending' || item.status === 'due') && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => updateSchedule(item.id, { status: 'cancelled' })}
                      >
                        Batalkan
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => removeSchedule(item.id)}
                      aria-label={`Hapus jadwal ${item.name || displayPhone(item.phone)}`}
                    >
                      <Icon name="trash" size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'bulk' && (
          <div className="wa-form">
            <div className="wa-hint">
              Tempel satu kontak per baris (<code>0812…, Budi</code>) atau impor berkas CSV. Tekan{' '}
              <strong>Mulai antrean</strong> sekali: aplikasi otomatis membuka chat WhatsApp Web berisi
              pesan untuk tiap kontak, satu per satu dengan jeda custom.
            </div>

            <label className="wa-field">
              <span>Daftar kontak</span>
              <textarea
                rows={5}
                value={draft.raw}
                onChange={(event) => setDraft({ ...draft, raw: event.target.value })}
                placeholder={'0812-3456-7890, Budi\n0813-1111-2222, Sari'}
              />
              <small className="wa-note">
                {parsed.contacts.length} nomor valid
                {parsed.invalid > 0 ? ` • ${parsed.invalid} baris dilewati` : ''}
              </small>
            </label>
            <div className="wa-actions">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() =>
                  setDraft({
                    ...draft,
                    raw: stampCards
                      .filter((card) => card.phone)
                      .map((card) => `${card.phone}, ${card.name}`)
                      .join('\n'),
                  })
                }
              >
                <Icon name="user" size={14} /> Muat pelanggan stempel
              </button>
              <label className="btn btn-sm btn-ghost wa-file motion-action motion-upload">
                <Icon name="upload" size={14} /> Impor CSV
                <input
                  ref={csvRef}
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  aria-label="Impor kontak dari file CSV"
                  onChange={(event) => {
                    void importCsv(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </label>
            </div>

            <label className="wa-field">
              <span>Jeda antar pesan (detik)</span>
              <input
                inputMode="numeric"
                value={String(delaySec)}
                aria-label="Jeda antar pesan bulk dalam detik"
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, '');
                  setDraft({
                    ...draft,
                    delaySec: digits ? Math.min(WA_DELAY_MAX, Number(digits)) : 0,
                  });
                }}
              />
              <small className="wa-note">
                Delay custom 0–{WA_DELAY_MAX} detik. Semakin longgar jedanya, semakin kecil risiko
                nomor ditandai spam oleh Meta.
              </small>
            </label>

            <label className="wa-field">
              <span>Pesan bulk</span>
              <textarea
                rows={3}
                value={draft.template}
                onChange={(event) => setDraft({ ...draft, template: event.target.value })}
              />
            </label>

            {queue.length === 0 ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={startBulk}>
                <Icon name="share" size={14} /> Mulai antrean ({parsed.contacts.length})
              </button>
            ) : (
              <div className="wa-queue">
                <div className="wa-queue-head">
                  <strong>
                    {Math.min(cursor + 1, queue.length)} / {queue.length} • {doneCount} diproses •{' '}
                    {autoRunning ? 'auto send' : 'manual'} • jeda {delaySec}s
                  </strong>
                  <div className="wa-queue-tools">
                    {autoRunning ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() =>
                          stopAuto('Auto send dihentikan. Tekan "Lanjutkan auto" kapan saja.')
                        }
                      >
                        <Icon name="close" size={12} /> Hentikan
                      </button>
                    ) : (
                      cursor < queue.length && (
                        <button type="button" className="btn btn-sm btn-soft" onClick={resumeAuto}>
                          Lanjutkan auto
                        </button>
                      )
                    )}
                    <button type="button" className="btn btn-sm btn-ghost" onClick={resetQueue}>
                      Reset
                    </button>
                  </div>
                </div>
                <div className="wa-progress">
                  <div style={{ width: `${(doneCount / Math.max(1, queue.length)) * 100}%` }} />
                </div>
                {current ? (
                  <>
                    <div className="wa-current">
                      <strong>{current.name || displayPhone(current.phone)}</strong>
                      <small>{displayPhone(current.phone)}</small>
                      <p>
                        {fillTemplate(draft.template, { name: current.name, store: settings.name })}
                      </p>
                    </div>
                    <div className="wa-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={sendBulkCurrent}
                        disabled={cooldown > 0 || autoRunning}
                      >
                        <WhatsAppIcon size={14} />{' '}
                        {autoRunning
                          ? 'Auto send berjalan…'
                          : cooldown > 0
                            ? `Tunggu ${cooldown} detik`
                            : 'Buka chat & lanjut'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={skipBulkCurrent}
                        disabled={autoRunning}
                      >
                        Lewati
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="wa-empty">
                    Semua kontak sudah diproses. Tekan Reset untuk memulai daftar baru.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {notice && <div className="wa-notice">{notice}</div>}
      </div>

      <footer className="wa-foot">
        <span>
          <span className="live-dot" /> {pendingCount} jadwal menunggu
        </span>
        <span>Chat tetap dikirim dari WhatsApp resmi</span>
      </footer>
    </div>
  );
}
