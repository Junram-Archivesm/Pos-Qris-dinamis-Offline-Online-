import { plainNumber } from '../../lib/format';
import { MARKETPLACE_OPTIONS } from '../../lib/marketplace';
import type { MarketplaceFeeState } from './useMarketplaceFee';

/** Pilihan marketplace + biaya platform (deteksi AI real-time, bisa diisi manual). */
export function MarketplaceFeeFields({ fee }: { fee: MarketplaceFeeState }) {
  const showFee = Boolean(fee.platform);
  const statusTone =
    fee.status === 'found'
      ? 'found'
      : fee.status === 'not-found'
        ? 'warn'
        : fee.status === 'manual'
          ? 'manual'
          : 'loading';
  return (
    <div className="marketplace-block">
      <div className="field">
        <span>
          Marketplace <em>(opsional)</em>
        </span>
        <div className="top-toolbar" role="group" aria-label="Pilih marketplace pesanan online">
          <button
            type="button"
            className={`chip ${fee.platform === '' ? 'active' : ''}`}
            onClick={() => fee.setPlatform('')}
          >
            Tanpa marketplace
          </button>
          {MARKETPLACE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`chip ${fee.platform === option.value ? 'active' : ''}`}
              onClick={() => fee.setPlatform(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {fee.platform === 'other' && (
          <input
            value={fee.customName}
            onChange={(event) => fee.setCustomName(event.target.value)}
            placeholder="Nama platform, mis. Tiktok Shop / Lazada"
            maxLength={40}
            style={{ marginTop: 8 }}
          />
        )}
      </div>

      {showFee && (
        <label className="field">
          <span>
            Biaya platform <em>(opsional)</em>
          </span>
          <div className="cash-input compact">
            <span className="cash-prefix">Rp</span>
            <input
              inputMode="numeric"
              value={fee.feeText ? plainNumber(Number(fee.feeText)) : ''}
              onChange={(event) =>
                fee.setManualFee(event.target.value.replace(/\D/g, '').slice(0, 9))
              }
              placeholder="0"
            />
          </div>
          <span className={`marketplace-status ${statusTone}`} role="status">
            {fee.status === 'loading' ? 'Mendeteksi biaya platform dengan AI…' : fee.message}
          </span>
          <span className="field-note">
            Biaya platform adalah perkiraan AI dari tarif yang diketahui model, bukan data langsung
            dari platform. Angka bisa diubah manual. Biaya ini tidak ditambahkan ke total tagihan
            pelanggan; biaya mengurangi laba transaksi.
          </span>
        </label>
      )}
    </div>
  );
}
