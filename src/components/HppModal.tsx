import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import type { RecipeItem } from '../types';
import { Icon } from './Icons';
import { rupiah } from '../lib/format';
import {
  loadRecipe,
  marginPercent,
  newRecipeItem,
  recipeItemCost,
  recipeTotal,
  recipeUnitCost,
  suggestedPrice,
} from '../lib/hpp';
import { estimateRecipeWithAi, readDeepseekKey, saveDeepseekKey } from '../lib/hppAi';

/**
 * Kalkulator HPP: susun resep bahan, lihat total modal dan HPP per porsi,
 * lalu simpan sebagai modal produk. AI DeepSeek opsional untuk menebak bahan
 * dan harga pasar dari deskripsi bebas.
 */
export function HppModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { products, saveProduct } = useStore();
  const [productId, setProductId] = useState('');
  const [rows, setRows] = useState<RecipeItem[]>([newRecipeItem()]);
  const [portions, setPortions] = useState('1');
  const [targetMargin, setTargetMargin] = useState('60');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiText, setAiText] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setProductId('');
    setRows([newRecipeItem()]);
    setPortions('1');
    setTargetMargin('60');
    setAiOpen(false);
    setAiText('');
    setAiKey(readDeepseekKey());
    setAiBusy(false);
    setAiNote('');
    setNotice('');
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const product = products.find((item) => item.id === productId) ?? null;
  const portionsNum = Math.max(1, Math.round(Number(portions) || 1));
  const total = useMemo(() => recipeTotal(rows), [rows]);
  const perUnit = recipeUnitCost(rows, portionsNum);
  const price = product?.price ?? 0;
  const margin = marginPercent(price, perUnit);
  const suggestion = suggestedPrice(perUnit, Number(targetMargin) || 0);

  if (!open) return null;

  function chooseProduct(id: string) {
    setProductId(id);
    const loaded = loadRecipe(products.find((item) => item.id === id) ?? null);
    setRows(loaded.recipe);
    setPortions(String(loaded.portions));
    setNotice('');
    setError('');
    setAiNote('');
  }

  function updateRow(id: string, patch: Partial<RecipeItem>) {
    setRows((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function save() {
    if (!product) {
      setError('Pilih produk tujuan dulu supaya HPP bisa disimpan.');
      return;
    }
    if (!rows.some((item) => item.name.trim() && item.qty > 0)) {
      setError('Isi minimal satu bahan dengan jumlah lebih dari 0.');
      return;
    }
    saveProduct({
      ...product,
      recipe: rows.filter((item) => item.name.trim()),
      recipeYield: portionsNum,
      cost: perUnit,
    });
    setError('');
    setNotice(`Resep ${product.name} disimpan. HPP ${rupiah(perUnit)} per porsi.`);
  }

  function saveKey() {
    saveDeepseekKey(aiKey);
    setNotice(aiKey.trim() ? 'Kunci API disimpan di perangkat ini.' : 'Kunci API dihapus.');
    setError('');
  }

  async function runAi() {
    if (aiBusy) return;
    setAiBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await estimateRecipeWithAi(aiKey, aiText);
      setRows(result.items);
      setPortions(String(result.portions));
      setAiNote(result.note);
      saveDeepseekKey(aiKey);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAiBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg hpp-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Kalkulator HPP</div>
            <div className="modal-sub">Hitung modal dari resep, lalu simpan ke produk • offline</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup kalkulator HPP">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body hpp-body">
          <div className="hpp-grid">
            <section className="hpp-left">
              <label className="field">
                <span>Simpan ke produk (opsional)</span>
                <select value={productId} onChange={(event) => chooseProduct(event.target.value)}>
                  <option value="">— Pilih produk —</option>
                  {products.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <small className="field-note">
                  Memilih produk memuat resep tersimpan. HPP dihitung per porsi.
                </small>
              </label>

              <div className="hpp-recipe">
                <div className="hpp-recipe-head">
                  <strong>Bahan resep</strong>
                  <button
                    className="btn btn-sm btn-soft"
                    type="button"
                    onClick={() => setRows((prev) => [...prev, newRecipeItem()])}
                  >
                    <Icon name="plus" size={14} /> Bahan
                  </button>
                </div>

                <div className="hpp-row hpp-row-head">
                  <span>Bahan</span>
                  <span>Jumlah</span>
                  <span>Satuan</span>
                  <span>Harga/satuan</span>
                  <span>Susut %</span>
                  <span />
                </div>

                {rows.map((item) => (
                  <div className="hpp-row" key={item.id}>
                    <label className="hpp-cell hpp-cell-name">
                      <span>Bahan</span>
                      <input
                        value={item.name}
                        onChange={(event) => updateRow(item.id, { name: event.target.value })}
                        placeholder="Mis. Kopi bubuk"
                        aria-label="Nama bahan"
                        maxLength={60}
                      />
                      {item.estimated && <small className="hpp-est">≈ perkiraan AI</small>}
                    </label>
                    <label className="hpp-cell">
                      <span>Jumlah</span>
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        value={item.qty || ''}
                        onChange={(event) =>
                          updateRow(item.id, { qty: Math.max(0, Number(event.target.value) || 0) })
                        }
                        placeholder="0"
                        aria-label="Jumlah bahan"
                      />
                    </label>
                    <label className="hpp-cell">
                      <span>Satuan</span>
                      <input
                        value={item.unit}
                        onChange={(event) => updateRow(item.id, { unit: event.target.value })}
                        placeholder="kg"
                        aria-label="Satuan bahan"
                        maxLength={10}
                      />
                    </label>
                    <label className="hpp-cell">
                      <span>Harga/satuan</span>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={item.unitCost || ''}
                        onChange={(event) =>
                          updateRow(item.id, { unitCost: Math.max(0, Number(event.target.value) || 0) })
                        }
                        placeholder="0"
                        aria-label="Harga per satuan"
                      />
                    </label>
                    <label className="hpp-cell">
                      <span>Susut %</span>
                      <input
                        type="number"
                        min={0}
                        max={90}
                        step={1}
                        value={item.wastePercent || ''}
                        onChange={(event) =>
                          updateRow(item.id, { wastePercent: Math.max(0, Number(event.target.value) || 0) })
                        }
                        placeholder="0"
                        aria-label="Susut dalam persen"
                      />
                    </label>
                    <button
                      className="icon-btn hpp-remove"
                      type="button"
                      onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== item.id) : prev))}
                      aria-label={`Hapus bahan ${item.name || 'ini'}`}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                    <small className="hpp-row-cost">{rupiah(recipeItemCost(item))}</small>
                  </div>
                ))}
              </div>

              <label className="field">
                <span>Jumlah porsi dari resep ini</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={portions}
                  onChange={(event) => setPortions(event.target.value.replace(/\D/g, '') || '1')}
                />
                <small className="field-note">Total bahan dibagi jumlah porsi untuk mendapat HPP per porsi.</small>
              </label>
            </section>

            <aside className="hpp-right">
              <div className="hpp-summary">
                <div className="hpp-stat">
                  <span>Total bahan</span>
                  <strong>{rupiah(total)}</strong>
                </div>
                <div className="hpp-stat main">
                  <span>HPP per porsi</span>
                  <strong>{rupiah(perUnit)}</strong>
                </div>
                <div className="hpp-stat">
                  <span>Harga jual</span>
                  <strong>{price > 0 ? rupiah(price) : '—'}</strong>
                </div>
                <div className="hpp-stat">
                  <span>Margin kotor</span>
                  <strong className={margin < 0 ? 'hpp-margin-low' : undefined}>
                    {price > 0 ? `${margin}%` : '—'}
                  </strong>
                </div>
                <div className="hpp-stat">
                  <span>Laba per porsi</span>
                  <strong>{price > 0 ? rupiah(price - perUnit) : '—'}</strong>
                </div>
              </div>

              <div className="hpp-suggest">
                <label className="field">
                  <span>Target margin (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={95}
                    value={targetMargin}
                    onChange={(event) => setTargetMargin(event.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <div className="hpp-suggest-value">
                  <span>Harga jual disarankan</span>
                  <strong>{suggestion > 0 ? rupiah(suggestion) : '—'}</strong>
                </div>
              </div>

              <button className="btn btn-primary btn-block" type="button" onClick={save} disabled={!product}>
                <Icon name="check" size={15} /> Simpan resep &amp; HPP ke produk
              </button>

              {notice && <div className="alert alert-success">{notice}</div>}
              {error && <div className="alert alert-danger">{error}</div>}
            </aside>
          </div>

          <div className="hpp-ai">
            <label className="hpp-ai-toggle">
              <input
                type="checkbox"
                role="switch"
                checked={aiOpen}
                onChange={(event) => setAiOpen(event.target.checked)}
              />
              <span>
                <strong>Hitung dengan AI (DeepSeek)</strong>
                <small>Opsional • perlu internet dan kunci API DeepSeek</small>
              </span>
            </label>

            {aiOpen && (
              <div className="hpp-ai-box">
                <label className="field">
                  <span>Resep atau nama masakan</span>
                  <textarea
                    rows={3}
                    value={aiText}
                    onChange={(event) => setAiText(event.target.value)}
                    placeholder="Contoh: nasi goreng kampung. Bisa juga tulis bahannya sendiri: 200 g nasi, 1 telur, 50 g ayam, 10 g bumbu."
                    maxLength={2000}
                  />
                  <small className="field-note">
                    Cukup sebut nama masakannya, AI menyusun bahan dan perkiraan harga pasar. Bahan dari AI ditandai
                    ≈ perkiraan AI.
                  </small>
                </label>
                <label className="field">
                  <span>Kunci API DeepSeek</span>
                  <div className="hpp-key-row">
                    <input
                      type="password"
                      value={aiKey}
                      onChange={(event) => setAiKey(event.target.value)}
                      placeholder="sk-…"
                      autoComplete="off"
                    />
                    <button className="btn btn-sm btn-soft" type="button" onClick={saveKey}>
                      Simpan kunci
                    </button>
                  </div>
                  <small className="field-note">
                    Kunci disimpan di perangkat ini saja. AI mengisi perkiraan harga pasar — periksa lagi dengan
                    harga beli Anda.
                  </small>
                </label>
                <button
                  className="btn btn-soft btn-block"
                  type="button"
                  onClick={() => void runAi()}
                  disabled={aiBusy || !aiKey.trim() || !aiText.trim()}
                >
                  <Icon name="star" size={15} /> {aiBusy ? 'AI menghitung…' : 'Hitung bahan dengan AI'}
                </button>
                {aiNote && <div className="hint-box">{aiNote}</div>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
