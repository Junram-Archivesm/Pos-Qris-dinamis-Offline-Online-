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
  stampCardUrl,
  stampGoal,
  stampProgress,
  todayStampKey,
} from '../lib/stamp';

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
  const [tokenInput, setTokenInput] = useState('');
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
    };
  }, []);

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

  function handleStamp(raw: string) {
    const result = addStamp(raw);
    setTokenInput('');
    if (!result.ok) {
      flashNotice(result.message, 'warn');
      notifyEvent({ title: 'Stempel gagal', message: result.message, tone: 'warning', motion: 'alert', tag: 'stamp' });
      return;
    }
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

  async function downloadQr(card: StampCard) {
    try {
      const image = await renderQrDataUrl(stampCardUrl(card.token), 512, { margin: 2, color1: '#111827' });
      await downloadDataUrl(image, `kartu-stempel-${card.token}.png`);
      flashNotice('Gambar QR kartu diunduh.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function shareCard(card: StampCard) {
    const url = stampCardUrl(card.token);
    const text = `${settings.stampTitle || 'Kartu Stempel'} ${settings.name} • ${card.name} • ${card.stamps}/${goal} stempel`;
    if (navigator.share) {
      try {
        await navigator.share({ title: settings.stampTitle || 'Kartu Stempel', text, url });
        flashNotice('Kartu dibagikan.');
        return;
      } catch {
        /* pengguna membatalkan atau berbagi tidak didukung */
      }
    }
    const copied = await copyText(`${text}\n${url}`);
    flashNotice(copied ? 'Tautan kartu disalin untuk dibagikan.' : 'Gagal menyalin. Salin tautan di bawah secara manual.');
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
                        onClick={() => fileRef.current?.click()}
                        disabled={busy || expired}
                        title="Pindai QR kartu dari kamera atau unggah gambar"
                      >
                        <Icon name="scan" size={15} /> {busy ? 'Membaca QR…' : 'Scan / unggah QR kartu'}
                      </button>
                      <button
                        className="btn btn-soft"
                        onClick={() => void printCard(activeCard)}
                      >
                        <Icon name="receipt" size={15} /> Cetak kartu
                      </button>
                      <button className="btn btn-ghost" onClick={() => void downloadQr(activeCard)}>
                        <Icon name="download" size={15} /> Unduh QR
                      </button>
                      <button className="btn btn-ghost" onClick={() => void shareCard(activeCard)}>
                        <Icon name="share" size={15} /> Bagikan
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
