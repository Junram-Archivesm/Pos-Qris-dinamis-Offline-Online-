import { useEffect, useReducer, useState } from 'react';
import { formatCalcValue, initialCalc, reduceCalc, type Operator } from '../lib/calc';
import { Icon } from './Icons';
import { FastQrisCalc } from './FastQrisCalc';

const KEYS: { label: string; action: 'clear' | 'backspace' | 'percent' | 'operator' | 'digit' | 'dot' | 'sign' | 'equals'; value?: string; variant?: string }[] = [
  { label: 'C', action: 'clear', variant: 'danger' },
  { label: '⌫', action: 'backspace' },
  { label: '%', action: 'percent' },
  { label: '÷', action: 'operator', value: '÷', variant: 'op' },
  { label: '7', action: 'digit', value: '7' },
  { label: '8', action: 'digit', value: '8' },
  { label: '9', action: 'digit', value: '9' },
  { label: '×', action: 'operator', value: '×', variant: 'op' },
  { label: '4', action: 'digit', value: '4' },
  { label: '5', action: 'digit', value: '5' },
  { label: '6', action: 'digit', value: '6' },
  { label: '−', action: 'operator', value: '-', variant: 'op' },
  { label: '1', action: 'digit', value: '1' },
  { label: '2', action: 'digit', value: '2' },
  { label: '3', action: 'digit', value: '3' },
  { label: '+', action: 'operator', value: '+', variant: 'op' },
  { label: '±', action: 'sign' },
  { label: '0', action: 'digit', value: '0' },
  { label: '.', action: 'dot' },
  { label: '=', action: 'equals', variant: 'equals' },
];

export function CalculatorModal({
  open,
  onClose,
  onGoSettings,
  initialTab = 'calc',
}: {
  open: boolean;
  onClose: () => void;
  onGoSettings?: () => void;
  /** Tab yang dipilih saat modal dibuka: kalkulator biasa atau kalkulator fast QRIS. */
  initialTab?: 'calc' | 'fast';
}) {
  const [state, dispatch] = useReducer(reduceCalc, undefined, initialCalc);
  const [selected, setSelected] = useState<string[]>([]);
  const [tab, setTab] = useState<'calc' | 'fast'>('calc');

  const allSelected = state.history.length > 0 && selected.length === state.history.length;

  function toggleOne(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function toggleAll() {
    setSelected(allSelected ? [] : state.history.map((item) => item.id));
  }

  function removeSelected() {
    if (!selected.length) return;
    dispatch({ type: 'deleteHistory', ids: selected });
    setSelected([]);
  }

  function removeAll() {
    if (!state.history.length) return;
    if (!window.confirm('Hapus semua riwayat kalkulator?')) return;
    dispatch({ type: 'clearHistory' });
    setSelected([]);
  }

  useEffect(() => {
    setSelected([]);
    if (open) setTab(initialTab === 'fast' ? 'fast' : 'calc');
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || tab !== 'calc') return;
    function onKeyDown(event: KeyboardEvent) {
      const key = event.key;
      if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        dispatch({ type: 'digit', value: key });
      } else if (key === '.') {
        event.preventDefault();
        dispatch({ type: 'dot' });
      } else if (key === '+' || key === '-' || key === '*' || key === '/') {
        event.preventDefault();
        const op: Operator = key === '*' ? '×' : key === '/' ? '÷' : (key as Operator);
        dispatch({ type: 'operator', value: op });
      } else if (key === 'Enter' || key === '=') {
        event.preventDefault();
        dispatch({ type: 'equals' });
      } else if (key === 'Backspace') {
        event.preventDefault();
        dispatch({ type: 'backspace' });
      } else if (key === '%') {
        event.preventDefault();
        dispatch({ type: 'percent' });
      } else if (key === 'Escape') {
        dispatch({ type: 'clear' });
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, tab]);

  if (!open) return null;

  const visibleSelected = selected.filter((id) => state.history.some((item) => item.id === id));

  const expression = state.operator && state.accumulator !== null
    ? `${formatCalcValue(state.accumulator)} ${state.operator}`
    : '';

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-calc" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Kalkulator</div>
            <div className="modal-sub">Hitung cepat tanpa meninggalkan kasir</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup kalkulator">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body calc-body">
          <div className="calc-tabs" role="tablist" aria-label="Pilih kalkulator">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'calc'}
              className={tab === 'calc' ? 'active' : ''}
              onClick={() => setTab('calc')}
            >
              <Icon name="calculator" size={14} /> Kalkulator biasa
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'fast'}
              className={tab === 'fast' ? 'active' : ''}
              onClick={() => setTab('fast')}
            >
              <Icon name="qr" size={14} /> Kalkulator fast
            </button>
          </div>

          {tab === 'fast' ? (
            <FastQrisCalc onGoSettings={onGoSettings} />
          ) : (
            <>
          <div className="calc-display">
            <span className="calc-expression">{expression || '\u00A0'}</span>
            <strong>{formatCalcValue(state.display)}</strong>
          </div>

          <div className="calc-keys">
            {KEYS.map((key) => (
              <button
                key={key.label}
                className={`calc-key ${key.variant ?? ''}`}
                onClick={() => {
                  if (key.action === 'operator') dispatch({ type: 'operator', value: key.value as Operator });
                  else if (key.action === 'digit') dispatch({ type: 'digit', value: key.value ?? '0' });
                  else dispatch({ type: key.action });
                }}
              >
                {key.label}
              </button>
            ))}
          </div>

          {state.history.length > 0 && (
            <div className="calc-history">
              <div className="calc-history-head">
                <span>Riwayat</span>
                <div className="calc-history-actions">
                  <label className="calc-check">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Pilih semua riwayat"
                    />
                    Pilih semua
                  </label>
                  <button className="link-btn" onClick={removeSelected} disabled={!visibleSelected.length}>
                    Hapus ({visibleSelected.length})
                  </button>
                  <button className="link-btn danger" onClick={removeAll}>
                    Hapus semua
                  </button>
                </div>
              </div>
              {state.history.map((item) => (
                <label
                  className={`calc-history-row mono ${selected.includes(item.id) ? 'selected' : ''}`}
                  key={item.id}
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(item.id)}
                    onChange={() => toggleOne(item.id)}
                    aria-label={`Pilih riwayat ${item.text}`}
                  />
                  <span>{item.text}</span>
                </label>
              ))}
            </div>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
