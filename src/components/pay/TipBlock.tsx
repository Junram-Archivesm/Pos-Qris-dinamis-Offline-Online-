import { formatPercent, plainNumber, rupiah } from '../../lib/format';

export type TipType = 'none' | 'fixed' | 'percent';

/** Pilihan tip kasir: tanpa tip, nominal tetap, atau persen dari tagihan. */
export function TipBlock({
  tipType,
  tipFixed,
  tipPercent,
  tip,
  percentValue,
  total,
  onTipType,
  onTipFixed,
  onTipPercent,
  onChange,
}: {
  tipType: TipType;
  tipFixed: string;
  tipPercent: string;
  tip: number;
  percentValue: number;
  total: number;
  onTipType: (next: TipType) => void;
  onTipFixed: (value: string) => void;
  onTipPercent: (value: string) => void;
  onChange: () => void;
}) {
  return (
    <div className="tip-block">
      <div className="tip-head">
        <span>
          Tip untuk kasir <em>(opsional)</em>
        </span>
        <strong>{tip > 0 ? `+${rupiah(tip)}` : 'Tanpa tip'}</strong>
      </div>
      <div className="pay-tabs tip-tabs">
        {(
          [
            ['none', 'Tanpa tip'],
            ['fixed', 'Tetap (Rp)'],
            ['percent', 'Persen (%)'],
          ] as [TipType, string][]
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            className={tipType === mode ? 'active' : ''}
            onClick={() => {
              onTipType(mode);
              onChange();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tipType === 'fixed' && (
        <div className="tip-panel">
          <div className="cash-input compact">
            <span className="cash-prefix">Rp</span>
            <input
              inputMode="numeric"
              autoFocus
              placeholder="0"
              value={tipFixed ? plainNumber(Number(tipFixed)) : ''}
              onChange={(event) => {
                onTipFixed(event.target.value.replace(/\D/g, '').slice(0, 7));
                onChange();
              }}
            />
          </div>
          <div className="tip-chips">
            {[2000, 5000, 10000, 20000].map((value) => (
              <button
                key={value}
                type="button"
                className={`tip-chip ${tipFixed === String(value) ? 'active' : ''}`}
                onClick={() => {
                  onTipFixed(String(value));
                  onChange();
                }}
              >
                {plainNumber(value)}
              </button>
            ))}
          </div>
        </div>
      )}

      {tipType === 'percent' && (
        <div className="tip-panel">
          <div className="cash-input compact">
            <input
              inputMode="decimal"
              autoFocus
              value={tipPercent}
              placeholder="0,7"
              onChange={(event) => {
                const next = event.target.value.replace(/\./g, ',').replace(/[^\d,]/g, '');
                const [whole, ...rest] = next.split(',');
                const decimals = rest.join('').slice(0, 2);
                onTipPercent(rest.length ? `${whole.slice(0, 3)},${decimals}` : whole.slice(0, 3));
                onChange();
              }}
            />
            <span className="cash-prefix">%</span>
          </div>
          <div className="tip-chips">
            {[0.1, 0.3, 0.7, 1, 5, 10].map((value) => (
              <button
                key={value}
                type="button"
                className={`tip-chip ${percentValue === value ? 'active' : ''}`}
                onClick={() => {
                  onTipPercent(formatPercent(value));
                  onChange();
                }}
              >
                {formatPercent(value)}%
              </button>
            ))}
          </div>
          <div className="tip-computed">
            = {rupiah(tip)} dari {rupiah(total)} • {formatPercent(percentValue)}%
          </div>
          <div className="field-note">
            Tip di bawah 1% (0,1%–0,7%) bisa dipakai sebagai biaya admin merchant.
          </div>
        </div>
      )}
    </div>
  );
}
