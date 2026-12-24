import { useEffect, useState } from 'react';
import type { Product } from '../types';
import { useStore } from '../state/store';
import {
  LABEL_CUT_STYLES,
  LABEL_MODES,
  LABEL_SIZES,
  labelBarcodeValue,
  printPriceLabels,
  type LabelCutStyle,
  type LabelMode,
  type LabelSize,
} from '../lib/labelPrint';
import { barcode39 } from '../lib/barcode';
import { productPrice } from '../lib/productPricing';
import { rupiah } from '../lib/format';
import { notifyEvent } from '../lib/notify';
import { Icon } from './Icons';

/** Dialog cetak label harga + barcode untuk produk terpilih. */
export function LabelDialog({
  open,
  onClose,
  products,
}: {
  open: boolean;
  onClose: () => void;
  products: Product[];
}) {
  const { settings } = useStore();
  const [selected, setSelected] = useState<string[]>([]);
  const [size, setSize] = useState<LabelSize>('40x30');
  const [mode, setMode] = useState<LabelMode>('both');
  const [cutStyle, setCutStyle] = useState<LabelCutStyle>('dashed');
  const [status, setStatus] = useState('');
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected(products.map((product) => product.id));
    setSize('40x30');
    setMode('both');
    setCutStyle('dashed');
    setStatus('');
    setPrinting(false);
    // Pilihan awal mengikuti produk yang sedang tampil di katalog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const chosen = products.filter((product) => selected.includes(product.id));
  const allSelected = products.length > 0 && chosen.length === products.length;

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function handlePrint() {
    if (!chosen.length || printing) return;
    setPrinting(true);
    setStatus('');
    try {
      const modeLabel = LABEL_MODES.find((option) => option.value === mode)?.label ?? '';
      const cutLabel = LABEL_CUT_STYLES.find((option) => option.value === cutStyle)?.label ?? '';
      await printPriceLabels(settings, chosen, size, mode, cutStyle);
      setStatus(
        `${chosen.length} label ${modeLabel.toLowerCase()} disiapkan (${size.replace('x', ' × ')} mm, garis potong ${cutLabel.toLowerCase()}).`,
      );
      notifyEvent({
        title: 'Label siap dicetak',
        message: `${chosen.length} produk • ${modeLabel.toLowerCase()} • ${size.replace('x', ' × ')} mm • garis potong ${cutLabel.toLowerCase()}.`,
        tone: 'success',
        motion: 'happy',
        tag: 'kasir-label',
      });
    } catch (err) {
      setStatus((err as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Label Harga &amp; Barcode</div>
            <div className="modal-sub">Pilih produk yang ingin dicetak, lalu atur isi dan ukuran label</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body label-layout">
          <div className="label-products">
            <div className="label-products-head">
              <label className="select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? [] : products.map((product) => product.id))}
                />
                Pilih semua ({products.length})
              </label>
              <span className="badge badge-blue">{chosen.length} dipilih</span>
            </div>
            <div className="label-product-list">
              {products.map((product) => (
                <label className={`label-product ${selected.includes(product.id) ? 'on' : ''}`} key={product.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(product.id)}
                    onChange={() => toggle(product.id)}
                  />
                  <span className="label-product-emoji">{product.emoji}</span>
                  <span className="label-product-name">{product.name}</span>
                  <span className="label-product-price mono">{rupiah(productPrice(product))}</span>
                </label>
              ))}
              {products.length === 0 && <div className="empty small">Tidak ada produk untuk dicetak.</div>}
            </div>
          </div>

          <div className="label-side">
            <div className="field">
              <span>Isi label</span>
              <div className="top-toolbar" role="group" aria-label="Isi label yang dicetak">
                {LABEL_MODES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`chip ${mode === option.value ? 'active' : ''}`}
                    onClick={() => setMode(option.value)}
                    title={option.note}
                    aria-pressed={mode === option.value}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <span className="field-note">
                {LABEL_MODES.find((option) => option.value === mode)?.note}.
              </span>
            </div>

            <div className="field">
              <span>Ukuran label</span>
              <div className="label-sizes">
                {LABEL_SIZES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`label-size ${size === option.value ? 'active' : ''}`}
                    onClick={() => setSize(option.value)}
                    title={option.note}
                  >
                    <strong>{option.label}</strong>
                    <span>{option.note}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span>Garis potong</span>
              <div className="label-cuts" role="group" aria-label="Gaya garis potong label">
                {LABEL_CUT_STYLES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`label-cut cut-${option.value} ${cutStyle === option.value ? 'active' : ''}`}
                    onClick={() => setCutStyle(option.value)}
                    title={option.note}
                    aria-pressed={cutStyle === option.value}
                  >
                    <i aria-hidden="true" />
                    <strong>{option.label}</strong>
                  </button>
                ))}
              </div>
              <span className="field-note">
                {LABEL_CUT_STYLES.find((option) => option.value === cutStyle)?.note} — cetak garis di sekeliling
                label agar mudah digunting.
              </span>
            </div>

            {chosen.length === 0 ? (
              <div className={`label-preview cut-${cutStyle}`}>
                <span className="label-preview-store">{settings.name}</span>
                <strong>Nama produk</strong>
                {mode !== 'barcode' && <span className="label-preview-price">{rupiah(0)}</span>}
                {mode !== 'price' && (
                  <span className="label-preview-code mono">Pilih produk untuk melihat barcode</span>
                )}
              </div>
            ) : (
              <div className="label-previews">
                {chosen.slice(0, 12).map((product) => {
                  const barcode = barcode39(labelBarcodeValue(product), 26);
                  return (
                    <div className={`label-preview mode-${mode} cut-${cutStyle}`} key={product.id}>
                      <span className="label-preview-store">{settings.name}</span>
                      <strong>{product.name}</strong>
                      {mode !== 'barcode' && (
                        <span className="label-preview-price">{rupiah(productPrice(product))}</span>
                      )}
                      {mode !== 'price' && (
                        <>
                          <div
                            className="label-preview-bars"
                            role="img"
                            aria-label={`Barcode ${product.name}: ${barcode.text}`}
                            dangerouslySetInnerHTML={{ __html: barcode.svg }}
                          />
                          <span className="label-preview-code mono">{barcode.text}</span>
                        </>
                      )}
                    </div>
                  );
                })}
                {chosen.length > 12 && (
                  <span className="field-note">Menampilkan 12 dari {chosen.length} label — semuanya tetap dicetak.</span>
                )}
              </div>
            )}

            <p className="field-note">
              Label dicetak di kertas A4 dengan jarak 6 mm antar label, garis potong di sekeliling tiap label,
              dan ruang kosong di sekitar barcode agar mudah dibaca dan mudah digunting. Atur skala 100% di
              dialog cetak agar ukuran barcode tetap terbaca scanner.
            </p>

            <button
              className="btn btn-primary btn-block"
              onClick={handlePrint}
              disabled={!chosen.length || printing}
            >
              <Icon name="receipt" size={16} /> {printing ? 'Menyiapkan label…' : `Cetak ${chosen.length} label`}
            </button>
            {status && <div className="hint-box">{status}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
