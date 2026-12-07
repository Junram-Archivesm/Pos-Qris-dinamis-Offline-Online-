import { plainNumber, rupiah } from '../../lib/format';
import { Icon } from '../Icons';
import { QrImage } from '../QrImage';

/** Panel pembayaran tunai: keypad, uang cepat, kembalian, dan QRIS bagian split. */
export function CashPanel({
  paid,
  paidNum,
  cashDue,
  diff,
  splitOn,
  splitCashTotal,
  splitQrisTotal,
  qrisPayload,
  quickAmounts,
  error,
  notice,
  onKey,
  onPaid,
  onQuick,
}: {
  paid: string;
  paidNum: number;
  cashDue: number;
  diff: number;
  splitOn: boolean;
  splitCashTotal: number;
  splitQrisTotal: number;
  qrisPayload?: string;
  quickAmounts: number[];
  error: string;
  notice: string;
  onKey: (key: string) => void;
  onPaid: (raw: string) => void;
  onQuick: (amount: number) => void;
}) {
  return (
    <div className="pay-panel">
      <label className="field">
        <span>
          Uang diterima
          {splitOn ? ` (bagian tunai ${rupiah(splitCashTotal)})` : ''}
        </span>
        <div className="cash-input">
          <span className="cash-prefix">Rp</span>
          <input
            inputMode="numeric"
            placeholder="0"
            value={paid ? plainNumber(paidNum) : ''}
            onChange={(event) => onPaid(event.target.value.replace(/\D/g, '').slice(0, 9))}
          />
        </div>
      </label>

      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'back'].map((key) => (
          <button key={key} className="key" onClick={() => onKey(key)} aria-label={key === 'back' ? 'Hapus' : key}>
            {key === 'back' ? '⌫' : key}
          </button>
        ))}
      </div>

      <div className="quick-cash">
        {quickAmounts.map((amount, index) => (
          <button key={amount} className="quick-chip" onClick={() => onQuick(amount)}>
            {index === 0 ? 'Uang pas' : plainNumber(amount)}
          </button>
        ))}
      </div>

      <div className={`change-box ${diff >= 0 ? 'ok' : 'warn'}`}>
        <div>
          <span>{diff >= 0 ? 'Kembalian' : 'Kurang bayar'}</span>
          <strong>{rupiah(Math.abs(diff))}</strong>
        </div>
        <span className="change-note">
          {diff >= 0
            ? splitOn
              ? 'Bagian tunai tercukupi'
              : 'Uang diterima mencukupi'
            : cashDue <= 0
              ? 'Tidak ada bagian tunai'
              : 'Nominal belum mencukupi'}
        </span>
      </div>

      {splitOn && splitQrisTotal > 0 && qrisPayload && (
        <div className="split-qris-panel">
          <QrImage value={qrisPayload} size={164} />
          <div>
            <strong>QRIS {rupiah(splitQrisTotal)}</strong>
            <span>Pindai QR ini untuk bagian QRIS, lalu konfirmasi setelah dana masuk.</span>
          </div>
        </div>
      )}

      {notice && <div className="hint-box">{notice}</div>}
      {error && (
        <div className="alert alert-danger">
          <Icon name="alert" size={16} /> {error}
        </div>
      )}
    </div>
  );
}
