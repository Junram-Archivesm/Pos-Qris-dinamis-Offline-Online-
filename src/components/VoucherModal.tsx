import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import type { DiscountType } from '../types';
import { Icon } from './Icons';
import { formatDateOnly, rupiah, todayKey } from '../lib/format';
import { copyText, downloadDataUrl } from '../lib/download';
import { printVoucherCard, renderVoucherCardDataUrl, voucherShareText } from '../lib/voucherCard';
import { renderQrDataUrl } from '../lib/qrRender';
import { addDaysKey } from '../lib/stamp';
import { playTicketTear } from './TicketTearAnimation';
import {
  newVoucherCode,
  voucherLabel,
  voucherStatus,
  voucherStatusLabel,
  voucherUrl,
} from '../lib/voucher';

/**
 * Panel voucher diskon: tombol switch untuk mengaktifkan fitur, form generate
 * voucher (persen/rupiah), QR untuk dibagikan, dan daftar voucher yang bisa
 * langsung dipakai ke keranjang kasir.
 */
export function VoucherModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    settings,
    vouchers,
    activeVoucher,
    createVoucher,
    deleteVoucher,
    applyVoucher,
    clearVoucher,
    updateSettings,
  } = useStore();

  const [code, setCode] = useState('');
  const [type, setType] = useState<DiscountType>('percent');
  const [value, setValue] = useState('');
  const [minSpend, setMinSpend] = useState('');
  const [expiresAt, setExpiresAt] = useState(addDaysKey(30));
  const [maxUses, setMaxUses] = useState('1');
  const [selectedId, setSelectedId] = useState('');
  const [qr, setQr] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [cardBusy, setCardBusy] = useState(false);
  const [sharing, setSharing] = useState(false);

  const selected = vouchers.find((voucher) => voucher.id === selectedId) ?? null;

  useEffect(() => {
    if (!open) return;
    setCode(newVoucherCode());
    setType('percent');
    setValue('');
    setMinSpend('');
    setExpiresAt(addDaysKey(30));
    setMaxUses('1');
    setSelectedId(vouchers[0]?.id ?? '');
    setNotice('');
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    setQr('');
    if (!open || !selected) return;
    void (async () => {
      try {
        const image = await renderQrDataUrl(voucherUrl(selected.code), 360, {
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
  }, [open, selected?.code]);

  if (!open) return null;

  function generate() {
    setError('');
    setNotice('');
    const amount = Math.max(0, Math.round(Number(value.replace(/\D/g, '')) || 0));
    if (type === 'percent' && (amount < 1 || amount > 100)) {
      setError('Diskon persen harus 1–100.');
      return;
    }
    if (type === 'amount' && amount < 1) {
      setError('Isi nominal diskon minimal Rp 1.');
      return;
    }
    if (!expiresAt || expiresAt < todayKey()) {
      setError('Tanggal berlaku harus hari ini atau setelahnya.');
      return;
    }
    const voucher = createVoucher({
      code,
      discountType: type,
      value: amount,
      minSpend: Number(minSpend.replace(/\D/g, '')) || 0,
      expiresAt,
      maxUses: Number(maxUses.replace(/\D/g, '')) || 0,
    });
    setSelectedId(voucher.id);
    setCode(voucher.code);
    setValue('');
    setNotice(`Voucher ${voucher.code} dibuat. Bagikan QR-nya ke pelanggan.`);
  }

  function useVoucher(voucherCode: string) {
    const result = applyVoucher(voucherCode);
    if (result.ok) {
      const claimed = vouchers.find((item) => item.code === voucherCode);
      playTicketTear({ code: voucherCode, label: claimed ? voucherLabel(claimed) : undefined });
      setError('');
      setNotice(result.message);
    } else {
      setNotice('');
      setError(result.message);
    }
  }

  async function downloadQr() {
    if (!selected || !qr) return;
    try {
      await downloadDataUrl(qr, `voucher-${selected.code}.png`);
      setError('');
      setNotice(`QR voucher ${selected.code} diunduh.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function printCard() {
    if (!selected) return;
    try {
      await printVoucherCard(settings, selected);
      setError('');
      setNotice(`Kartu voucher ${selected.code} disiapkan untuk printer.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function downloadCard() {
    if (!selected) return;
    setCardBusy(true);
    try {
      const image = await renderVoucherCardDataUrl(settings, selected);
      await downloadDataUrl(image, `voucher-${selected.code}.png`);
      setError('');
      setNotice(`Kartu voucher ${selected.code} diunduh.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCardBusy(false);
    }
  }

  /** Bagikan kartu sebagai gambar, lalu tautan, lalu salin teks. */
  async function shareCard() {
    if (!selected || sharing) return;
    setSharing(true);
    try {
      const url = voucherUrl(selected.code);
      const title = `Voucher ${selected.code}`;
      const text = voucherShareText(settings, selected);
      if (navigator.share) {
        if (typeof navigator.canShare === 'function') {
          try {
            const image = await renderVoucherCardDataUrl(settings, selected);
            const blob = await (await fetch(image)).blob();
            const file = new File([blob], `voucher-${selected.code}.png`, { type: 'image/png' });
            if (navigator.canShare({ files: [file] })) {
              try {
                await navigator.share({ files: [file], title, text });
                setError('');
                setNotice('Kartu voucher dibagikan sebagai gambar.');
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
          setError('');
          setNotice('Kartu voucher dibagikan.');
          return;
        } catch {
          /* pengguna membatalkan atau berbagi tidak didukung */
        }
      }
      const copied = await copyText(`${text}\n${url}`);
      setError('');
      setNotice(
        copied
          ? 'Tautan voucher disalin untuk dibagikan.'
          : 'Gagal menyalin. Salin tautan di bawah secara manual.',
      );
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg voucher-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Voucher Diskon</div>
            <div className="modal-sub">Buat kode voucher, bagikan QR-nya, lalu pakai di kasir • offline</div>
          </div>
          <div className="voucher-head-actions">
            <label className="voucher-switch">
              <input
                type="checkbox"
                role="switch"
                aria-checked={settings.voucherEnabled}
                checked={settings.voucherEnabled}
                onChange={(event) => updateSettings({ voucherEnabled: event.target.checked })}
              />
              <span className="voucher-switch-track">
                <span className="voucher-switch-knob" />
              </span>
              <span className="voucher-switch-label">
                {settings.voucherEnabled ? 'Aktif' : 'Nonaktif'}
              </span>
            </label>
            <button className="icon-btn" onClick={onClose} aria-label="Tutup voucher">
              <Icon name="close" />
            </button>
          </div>
        </div>

        <div className="modal-body voucher-body">
          {!settings.voucherEnabled ? (
            <div className="stamp-off">
              <Icon name="qr" size={22} />
              <strong>Voucher belum aktif</strong>
              <p>
                Aktifkan untuk membuat kode voucher, menampilkan QR diskon, dan memotong tagihan di kasir.
              </p>
              <button
                className="btn btn-primary"
                onClick={() => updateSettings({ voucherEnabled: true })}
              >
                <Icon name="check" size={15} /> Aktifkan voucher
              </button>
            </div>
          ) : (
            <>
              {activeVoucher && (
                <div className="voucher-active-bar">
                  <Icon name="check" size={16} />
                  <span>
                    Voucher aktif <strong className="mono">{activeVoucher.code}</strong> •{' '}
                    {voucherLabel(activeVoucher)} • {voucherStatusLabel(activeVoucher)}
                  </span>
                  <button className="btn btn-sm btn-ghost" type="button" onClick={clearVoucher}>
                    Lepas
                  </button>
                </div>
              )}

              <div className="voucher-grid">
                <section className="voucher-main">
                  <div className="voucher-form">
                    <strong>Buat voucher</strong>
                    <label className="field">
                      <span>Kode voucher</span>
                      <div className="voucher-code-row">
                        <input
                          className="mono"
                          value={code}
                          onChange={(event) => setCode(event.target.value.toUpperCase())}
                          maxLength={10}
                          aria-label="Kode voucher"
                        />
                        <button
                          className="btn btn-sm btn-soft"
                          type="button"
                          onClick={() => setCode(newVoucherCode())}
                        >
                          <Icon name="refresh" size={14} /> Acak
                        </button>
                      </div>
                    </label>
                    <div className="stamp-two">
                      <label className="field">
                        <span>Jenis diskon</span>
                        <select
                          value={type}
                          onChange={(event) => setType(event.target.value as DiscountType)}
                        >
                          <option value="percent">Persen (%)</option>
                          <option value="amount">Rupiah (Rp)</option>
                        </select>
                      </label>
                      <label className="field">
                        <span>{type === 'percent' ? 'Diskon (%)' : 'Diskon (Rp)'}</span>
                        <input
                          inputMode="numeric"
                          value={value}
                          onChange={(event) => setValue(event.target.value.replace(/\D/g, ''))}
                          placeholder={type === 'percent' ? '10' : '10000'}
                        />
                      </label>
                    </div>
                    <div className="stamp-two">
                      <label className="field">
                        <span>Minimal belanja (Rp)</span>
                        <input
                          inputMode="numeric"
                          value={minSpend}
                          onChange={(event) => setMinSpend(event.target.value.replace(/\D/g, ''))}
                          placeholder="0"
                        />
                      </label>
                      <label className="field">
                        <span>Batas pakai</span>
                        <input
                          inputMode="numeric"
                          value={maxUses}
                          onChange={(event) => setMaxUses(event.target.value.replace(/\D/g, ''))}
                          placeholder="1"
                        />
                        <small className="field-note">0 = tanpa batas</small>
                      </label>
                    </div>
                    <label className="field">
                      <span>Berlaku sampai</span>
                      <input
                        type="date"
                        value={expiresAt}
                        onChange={(event) => setExpiresAt(event.target.value)}
                      />
                    </label>
                    <button className="btn btn-primary btn-block" type="button" onClick={generate}>
                      <Icon name="plus" size={15} /> Generate voucher
                    </button>
                    {notice && <div className="alert alert-success">{notice}</div>}
                    {error && <div className="alert alert-danger">{error}</div>}
                  </div>

                  <div className="voucher-list">
                    <div className="stamp-form-head">
                      <strong>Daftar voucher</strong>
                      <span className="badge badge-gray">{vouchers.length}</span>
                    </div>
                    {vouchers.length === 0 ? (
                      <small className="field-note">Belum ada voucher. Buat yang pertama di atas.</small>
                    ) : (
                      vouchers.map((voucher) => (
                        <div
                          className={`voucher-row ${voucher.id === selectedId ? 'active' : ''}`}
                          key={voucher.id}
                        >
                          <button
                            className="voucher-row-main"
                            type="button"
                            onClick={() => setSelectedId(voucher.id)}
                          >
                            <strong className="mono">{voucher.code}</strong>
                            <small>
                              {voucherLabel(voucher)}
                              {voucher.minSpend > 0 ? ` • min ${rupiah(voucher.minSpend)}` : ''} •{' '}
                              {voucherStatusLabel(voucher)}
                            </small>
                          </button>
                          <button
                            className="btn btn-sm btn-primary"
                            type="button"
                            onClick={() => useVoucher(voucher.code)}
                            disabled={voucherStatus(voucher) !== 'active'}
                          >
                            Pakai
                          </button>
                          <button
                            className="icon-btn"
                            type="button"
                            onClick={() => deleteVoucher(voucher.id)}
                            aria-label={`Hapus voucher ${voucher.code}`}
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <aside className="voucher-qr">
                  {selected ? (
                    <>
                      <div className="voucher-card">
                        <div className="voucher-card-head">
                          <strong>VOUCHER DISKON</strong>
                          <span>{settings.name}</span>
                        </div>
                        <div className="voucher-card-body">
                          <div className="voucher-card-main">
                            <strong className="voucher-card-value">{voucherLabel(selected)}</strong>
                            <span>
                              {selected.minSpend > 0
                                ? `Min. belanja ${rupiah(selected.minSpend)}`
                                : 'Tanpa minimal belanja'}
                            </span>
                            <span className="mono voucher-card-code">{selected.code}</span>
                          </div>
                          {qr ? (
                            <img
                              className="voucher-card-qr"
                              src={qr}
                              alt={`QR voucher ${selected.code}`}
                            />
                          ) : (
                            <div className="voucher-card-qr spinner" />
                          )}
                        </div>
                        <div className="voucher-card-foot">
                          <span>Berlaku s/d {formatDateOnly(selected.expiresAt)}</span>
                          <span>{voucherStatusLabel(selected)}</span>
                        </div>
                      </div>

                      <div className="voucher-card-actions">
                        <button className="btn btn-soft" type="button" onClick={() => void printCard()}>
                          <Icon name="receipt" size={15} /> Cetak
                        </button>
                        <button
                          className="btn btn-ghost motion-action motion-download"
                          type="button"
                          onClick={() => void downloadCard()}
                          disabled={cardBusy}
                        >
                          <Icon name="download" size={15} /> {cardBusy ? 'Menyiapkan…' : 'Unduh'}
                        </button>
                        <button
                          className="btn btn-ghost motion-action motion-share"
                          type="button"
                          onClick={() => void shareCard()}
                          disabled={sharing}
                        >
                          <Icon name="share" size={15} /> {sharing ? 'Menyiapkan…' : 'Bagikan'}
                        </button>
                      </div>
                      <button
                        className="btn btn-ghost btn-block motion-action motion-download"
                        type="button"
                        onClick={() => void downloadQr()}
                        disabled={!qr}
                      >
                        <Icon name="download" size={15} /> Unduh QR saja
                      </button>
                      <span className="field-note">
                        Cetak atau kirim kartu ini ke pelanggan. Scan QR-nya lewat tombol Scan di kasir
                        untuk memotong tagihan.
                      </span>
                    </>
                  ) : (
                    <span className="field-note">Pilih voucher untuk melihat kartunya.</span>
                  )}
                </aside>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
