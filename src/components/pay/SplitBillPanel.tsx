import type { PaymentMethod } from '../../types';
import { plainNumber, rupiah } from '../../lib/format';
import { Icon } from '../Icons';

export type SplitRow = { id: string; method: PaymentMethod; amount: string };

/** Panel split bill: bagi rata, atur nominal tiap bagian, dan pilih metodenya. */
export function SplitBillPanel({
  splitOn,
  rows,
  grandTotal,
  splitSum,
  splitCashTotal,
  splitQrisTotal,
  onToggle,
  onEvenSplit,
  onAddRow,
  onAmount,
  onMethod,
  onRemove,
  separateInvoices,
  onToggleSeparate,
}: {
  splitOn: boolean;
  rows: SplitRow[];
  grandTotal: number;
  splitSum: number;
  splitCashTotal: number;
  splitQrisTotal: number;
  onToggle: () => void;
  onEvenSplit: (count: number) => void;
  onAddRow: () => void;
  onAmount: (id: string, raw: string) => void;
  onMethod: (id: string, method: PaymentMethod) => void;
  onRemove: (id: string) => void;
  separateInvoices: boolean;
  onToggleSeparate: () => void;
}) {
  return (
    <div className={`split-block ${splitOn ? 'on' : ''}`}>
      <div className="split-head">
        <span>
          Split bill <em>(opsional)</em>
        </span>
        <button
          type="button"
          className={`giveaway-switch ${splitOn ? 'on' : ''}`}
          onClick={onToggle}
          aria-pressed={splitOn}
        >
          <span className="giveaway-knob" />
          {splitOn ? 'Terbagi' : 'Satu pembayaran'}
        </button>
      </div>

      {splitOn ? (
        <>
          <div className="split-quick">
            <span>Bagi rata</span>
            {[2, 3, 4].map((count) => (
              <button key={count} type="button" className="tip-chip" onClick={() => onEvenSplit(count)}>
                {count} orang
              </button>
            ))}
            <button type="button" className="tip-chip" onClick={onAddRow}>
              <Icon name="plus" size={11} /> Bagian
            </button>
          </div>

          <div className="split-rows">
            {rows.map((row, index) => (
              <div className="split-row" key={row.id}>
                <span className="split-label">Bagian {index + 1}</span>
                <div className="cash-input compact">
                  <span className="cash-prefix">Rp</span>
                  <input
                    inputMode="numeric"
                    value={row.amount ? plainNumber(Number(row.amount)) : ''}
                    onChange={(event) => onAmount(row.id, event.target.value)}
                    aria-label={`Nominal bagian ${index + 1}`}
                  />
                </div>
                <div className="seg">
                  <button
                    type="button"
                    className={row.method === 'cash' ? 'active' : ''}
                    onClick={() => onMethod(row.id, 'cash')}
                  >
                    Tunai
                  </button>
                  <button
                    type="button"
                    className={row.method === 'qris' ? 'active' : ''}
                    onClick={() => onMethod(row.id, 'qris')}
                  >
                    QRIS
                  </button>
                </div>
                {rows.length > 2 && (
                  <button
                    type="button"
                    className="remove-line"
                    onClick={() => onRemove(row.id)}
                    aria-label={`Hapus bagian ${index + 1}`}
                  >
                    <Icon name="close" size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className={`split-sum ${splitSum === grandTotal ? 'ok' : 'warn'}`}>
            <span>
              Terbagi {rupiah(splitSum)} dari {rupiah(grandTotal)}
            </span>
            <strong>
              {splitSum === grandTotal
                ? 'Pas'
                : `${splitSum > grandTotal ? 'Lebih' : 'Kurang'} ${rupiah(Math.abs(grandTotal - splitSum))}`}
            </strong>
          </div>
          <div className="field-note">
            Tunai {rupiah(splitCashTotal)} • QRIS {rupiah(splitQrisTotal)}. Jumlah semua bagian harus sama dengan
            total tagihan sebelum pembayaran dikonfirmasi.
          </div>

          <div className="split-separate">
            <div>
              <strong>Pecah jadi invoice terpisah</strong>
              <span>
                {separateInvoices
                  ? 'Tiap bagian dapat nomor invoice & struk sendiri, ditautkan ke tagihan induk.'
                  : 'Semua bagian tercatat dalam satu invoice dan satu struk.'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={separateInvoices}
              aria-label="Pecah jadi invoice terpisah"
              className={`giveaway-switch ${separateInvoices ? 'on' : ''}`}
              onClick={onToggleSeparate}
            >
              <span className="giveaway-knob" />
              {separateInvoices ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
        </>
      ) : (
        <div className="field-note">
          Aktifkan bila pelanggan membayar bergantian, mis. sebagian tunai dan sebagian QRIS.
        </div>
      )}
    </div>
  );
}
