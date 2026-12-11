import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import type { DiscountType } from '../types';
import { Icon } from './Icons';
import { rupiah, todayKey } from '../lib/format';
import { downloadDataUrl } from '../lib/download';
import { renderQrDataUrl } from '../lib/qrRender';
import { addDaysKey } from '../lib/stamp';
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
                    {voucherLabel(activeVoucher)}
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
                      <div className="voucher-qr-card">
                        {qr ? (
                          <img src={qr} alt={`QR voucher ${selected.code}`} />
                        ) : (
                          <div className="spinner" />
                        )}
                        <strong className="mono">{selected.code}</strong>
                        <span>
                          {voucherLabel(selected)} • {voucherStatusLabel(selected)}
                        </span>
                      </div>
                      <button
                        className="btn btn-ghost btn-block"
                        type="button"
                        onClick={() => void downloadQr()}
                        disabled={!qr}
                      >
                        <Icon name="download" size={15} /> Unduh QR
                      </button>
                      <span className="field-note">
                        Cetak atau kirim QR ini ke pelanggan. Scan QR-nya lewat tombol Scan di kasir
                        untuk memotong tagihan.
                      </span>
                    </>
                  ) : (
                    <span className="field-note">Pilih voucher untuk melihat QR-nya.</span>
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
