import { useState, type FormEvent } from 'react';
import { useStore } from '../state/store';
import { useThemeColors } from '../lib/theme';
import { openShift } from '../lib/shift';
import { plainNumber, rupiah } from '../lib/format';
import { recordActivity } from '../lib/activityLog';
import { announce } from '../lib/voice';
import { Icon } from './Icons';
import { MotionSprite } from './MotionSprite';

const QUICK_CASH = [100_000, 200_000, 300_000, 500_000];

/**
 * Layar Buka Kasir setelah PIN berhasil: kasir memasukkan modal kembalian di
 * laci. Saldo ini menjadi acuan rekonsiliasi saat Tutup Kasir.
 */
export function OpenShiftScreen({ onOpened }: { onOpened: () => void }) {
  const { settings } = useStore();
  useThemeColors(settings);
  const [cash, setCash] = useState('');
  const [error, setError] = useState('');
  const value = Math.max(0, Number(cash || 0));

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!cash.trim()) {
      setError('Masukkan modal kembalian di laci. Isi 0 bila laci memang kosong.');
      return;
    }
    if (!Number.isFinite(value)) {
      setError('Nominal modal kembalian tidak valid.');
      return;
    }
    const shift = openShift({
      cashier: settings.cashier || 'Kasir',
      openingCash: value,
    });
    recordActivity({
      action: 'Buka kasir',
      detail: `Modal kembalian di laci ${rupiah(shift.openingCash)}`,
      tone: 'success',
      actor: shift.cashier,
    });
    announce(`Kasir dibuka. Modal kembalian ${rupiah(shift.openingCash)}.`, { force: true });
    onOpened();
  }

  return (
    <div className="auth-page">
      <form className="auth-card open-shift-card" onSubmit={submit}>
        <div className="auth-brand">
          <MotionSprite motion="happy" size={54} animated={settings.animationsEnabled} />
          <div>
            <div className="auth-title">Buka Kasir</div>
            <div className="auth-sub">
              {settings.name} • {settings.cashier || 'Kasir'}
            </div>
          </div>
        </div>

        <div className="hint-box">
          PIN berhasil. Masukkan jumlah <strong>uang modal kembalian di laci kasir</strong> sebelum mulai
          melayani pelanggan.
        </div>

        <label className="field">
          <span>Modal kembalian di laci</span>
          <div className="cash-input">
            <span className="cash-prefix">Rp</span>
            <input
              inputMode="numeric"
              value={cash ? plainNumber(value) : ''}
              onChange={(event) => {
                setCash(event.target.value.replace(/\D/g, '').slice(0, 12));
                setError('');
              }}
              placeholder="0"
              aria-label="Modal kembalian di laci"
              autoFocus
            />
          </div>
          <span className="field-note">
            Saldo ini menjadi acuan rekonsiliasi saat Tutup Kasir (modal awal + transaksi tunai).
          </span>
        </label>

        <div className="top-toolbar open-shift-quick" role="group" aria-label="Pilihan cepat modal kembalian">
          {QUICK_CASH.map((amount) => (
            <button
              key={amount}
              type="button"
              className={`chip ${value === amount ? 'active' : ''}`}
              onClick={() => {
                setCash(String(amount));
                setError('');
              }}
            >
              {rupiah(amount)}
            </button>
          ))}
        </div>

        {error && (
          <div className="alert alert-danger" role="alert">
            <Icon name="alert" size={15} /> {error}
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-block btn-lg">
          <Icon name="check" size={18} /> Buka Kasir
        </button>

        <div className="pin-foot">
          <span>Modal awal tersimpan di perangkat ini dan tampil di Rekap Shift.</span>
        </div>
      </form>
    </div>
  );
}
