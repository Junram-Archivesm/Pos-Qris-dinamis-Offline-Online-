import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AddOnGroup, Product, Supplier } from '../types';
import { CATEGORIES, useStore } from '../state/store';
import { parseNumber, rupiah, uid } from '../lib/format';
import { Icon } from '../components/Icons';
import { ScanModal, type ScanOutcome } from '../components/ScanModal';
import { ProductThumb } from '../components/ProductThumb';
import { fileToProductImage } from '../lib/productImage';
import { barcodeFormatLabel, detectBarcodeFromImage } from '../lib/imageScan';
import { recognizeProductsByPoints } from '../lib/productPoints';
import { loadImageFile } from '../lib/teachableModel';
import { playAddBeep } from '../lib/beep';
import {
  productDiscount,
  productDiscountLabel,
  productPrice,
  wholesaleMinPrice,
  wholesaleSummary,
  wholesaleTiersOf,
} from '../lib/productPricing';
import { availableStock, bundleStock, productCost } from '../lib/catalog';
import { printableLabelProducts } from '../lib/labelPrint';
import type { FocusRequest } from '../lib/focusTarget';
import { UNIT_OPTIONS } from '../lib/units';
import { menuMirrorUrl } from '../lib/mirror';
import { openChildWindow } from '../lib/fullscreen';
import { LabelDialog } from '../components/LabelDialog';
import { HppModal } from '../components/HppModal';
import { SupplierModal } from '../components/SupplierModal';
import { useNow } from '../lib/storage';
import { ingredientForecast, shortDate } from '../lib/ideaInsights';

function ProductDialog({
  product,
  products,
  initialBarcode,
  categories,
  suppliers,
  supplierEnabled,
  wholesaleEnabled,
  onClose,
  onSave,
}: {
  product: Product | null;
  products: Product[];
  initialBarcode?: string;
  categories: string[];
  suppliers: Supplier[];
  supplierEnabled: boolean;
  wholesaleEnabled: boolean;
  onClose: () => void;
  onSave: (product: Product) => void;
}) {
  const { settings } = useStore();
  const [form, setForm] = useState({
    name: product?.name ?? '',
    sku: product?.sku ?? '',
    barcode: product?.barcode ?? initialBarcode ?? '',
    price: product ? String(product.price) : '',
    cost: product ? String(product.cost) : '',
    stock: product ? String(product.stock) : '',
    category: product?.category ?? categories[0] ?? 'Kopi',
    emoji: product?.emoji ?? '🛒',
    image: product?.image ?? '',
    description: product?.description ?? '',
    discountType: product?.discountType ?? ('percent' as 'percent' | 'amount'),
    discountValue: product?.discountValue ? String(product.discountValue) : '',
    active: product?.active ?? true,
    digital: product?.digital ?? false,
    expiryDate: product?.expiryDate ?? '',
    unit: product?.unit ?? '',
    soldByWeight: product?.soldByWeight ?? false,
    supplierId: product?.supplierId ?? '',
  });
  const [wholesale, setWholesale] = useState<{ minQty: string; price: string }[]>(
    wholesaleTiersOf(product).map((tier) => ({ minQty: String(tier.minQty), price: String(tier.price) })),
  );
  const [bundleOn, setBundleOn] = useState(Boolean(product?.bundleItems?.length));
  const [bundle, setBundle] = useState<{ productId: string; qty: string }[]>(
    (product?.bundleItems ?? []).map((item) => ({ productId: item.productId, qty: String(item.qty) })),
  );
  const [addOnGroups, setAddOnGroups] = useState<AddOnGroup[]>(product?.addOns ?? []);
  const [detectLabelsText, setDetectLabelsText] = useState((product?.detectLabels ?? []).join(', '));
  const bundleChoices = useMemo(
    () => products.filter((item) => item.id !== product?.id && !item.bundleItems?.length),
    [products, product?.id],
  );
  const bundleStockPreview = useMemo(() => {
    if (!bundle.length) return 0;
    const draft: Product = {
      ...(product ?? {
        id: 'draft',
        name: form.name || 'Paket',
        sku: '',
        price: 0,
        cost: 0,
        stock: 0,
        category: 'Kopi',
        emoji: '',
        active: true,
      }),
      bundleItems: bundle
        .filter((row) => row.productId)
        .map((row) => ({ productId: row.productId, qty: Math.max(1, parseNumber(row.qty)) })),
    };
    return bundleStock(draft, products);
  }, [bundle, product, products, form.name]);
  const bundleCostPreview = useMemo(() => {
    const draft: Product = {
      ...(product ?? {
        id: 'draft',
        name: form.name || 'Paket',
        sku: '',
        price: 0,
        cost: 0,
        stock: 0,
        category: 'Kopi',
        emoji: '',
        active: true,
      }),
      bundleItems: bundle
        .filter((row) => row.productId)
        .map((row) => ({ productId: row.productId, qty: Math.max(1, parseNumber(row.qty)) })),
    };
    return productCost(draft, products);
  }, [bundle, product, products, form.name]);
  const [error, setError] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanNote, setScanNote] = useState<{ tone: 'success' | 'warn'; text: string } | null>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  const priceNum = parseNumber(form.price);
  const discountNum = Math.min(
    priceNum,
    Math.round(
      form.discountType === 'percent'
        ? (priceNum * parseNumber(form.discountValue)) / 100
        : parseNumber(form.discountValue),
    ),
  );

  function update<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleImage(file: File | undefined) {
    if (!file) return;
    setImageBusy(true);
    setError('');
    try {
      const dataUrl = await fileToProductImage(file);
      update('image', dataUrl);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImageBusy(false);
      if (imageRef.current) imageRef.current.value = '';
    }
  }

  /** Foto produk sekaligus sumber barcode: nomor terbaca otomatis, foto jadi gambar produk. */
  async function handleScanPhoto(file: File | undefined) {
    if (!file) return;
    setScanBusy(true);
    setError('');
    setScanNote(null);
    try {
      const [detected, dataUrl] = await Promise.all([
        detectBarcodeFromImage(file),
        fileToProductImage(file),
      ]);
      update('image', dataUrl);
      if (detected) {
        if (settings.addToCartBeepEnabled) playAddBeep();
        update('barcode', detected.code);
        setScanNote({
          tone: 'success',
          text: `Barcode ${detected.code} terbaca (${barcodeFormatLabel(detected.format)}). Foto dipakai sebagai gambar produk — klik Simpan Produk.`,
        });
      } else {
        // Tanpa barcode: cocokkan titik-titik warna foto dengan produk yang ada.
        let pointText = 'Barcode/QR tidak terbaca dari foto ini. Foto tetap dipakai sebagai gambar produk; isi barcode manual bila perlu.';
        try {
          const image = await loadImageFile(file);
          const result = await recognizeProductsByPoints(image, products, {
            threshold: Math.min(0.62, Math.max(0.38, settings.detectThreshold || 0.55)),
          });
          const hit = result.detections[0];
          const matched = hit ? products.find((item) => item.active && item.name === hit.label) : null;
          if (matched) {
            if (!form.name.trim()) update('name', matched.name);
            update('barcode', matched.barcode ?? '');
            if (matched.sku) update('sku', matched.sku);
            pointText = `Titik produk cocok dengan ${matched.name} (${Math.round(hit!.score * 100)}%). Nama, SKU, dan barcode diisi dari produk itu — periksa lalu klik Simpan Produk.`;
            setScanNote({ tone: 'success', text: pointText });
            return;
          }
        } catch {
          /* titik produk tidak tersedia: tetap pakai foto */
        }
        setScanNote({ tone: 'warn', text: pointText });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanBusy(false);
      if (scanRef.current) scanRef.current.value = '';
    }
  }

  function addWholesaleRow() {
    setWholesale((prev) => [...prev, { minQty: '', price: '' }]);
  }

  function addBundleRow() {
    const used = new Set(bundle.map((row) => row.productId));
    const next = bundleChoices.find((item) => !used.has(item.id)) ?? bundleChoices[0];
    if (!next) return;
    setBundle((prev) => [...prev, { productId: next.id, qty: '1' }]);
  }

  function addAddOnGroup() {
    setAddOnGroups((prev) => [
      ...prev,
      { id: uid('ao'), name: 'Level pedas', options: [{ id: uid('op'), name: 'Level 1', price: 0 }] },
    ]);
  }

  function updateAddOnGroup(id: string, name: string) {
    setAddOnGroups((prev) => prev.map((group) => (group.id === id ? { ...group, name } : group)));
  }

  function removeAddOnGroup(id: string) {
    setAddOnGroups((prev) => prev.filter((group) => group.id !== id));
  }

  function addAddOnOption(groupId: string) {
    setAddOnGroups((prev) =>
      prev.map((group) =>
        group.id === groupId
          ? {
              ...group,
              options: [
                ...group.options,
                { id: uid('op'), name: `Opsi ${group.options.length + 1}`, price: 0 },
              ],
            }
          : group,
      ),
    );
  }

  function updateAddOnOption(groupId: string, optionId: string, patch: Partial<{ name: string; price: number }>) {
    setAddOnGroups((prev) =>
      prev.map((group) =>
        group.id === groupId
          ? {
              ...group,
              options: group.options.map((option) =>
                option.id === optionId ? { ...option, ...patch } : option,
              ),
            }
          : group,
      ),
    );
  }

  function removeAddOnOption(groupId: string, optionId: string) {
    setAddOnGroups((prev) =>
      prev.map((group) =>
        group.id === groupId
          ? { ...group, options: group.options.filter((option) => option.id !== optionId) }
          : group,
      ),
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) {
      setError('Nama produk wajib diisi.');
      return;
    }
    const price = parseNumber(form.price);
    if (price <= 0) {
      setError('Harga jual harus lebih besar dari 0.');
      return;
    }
    const bundleItems = bundle
      .filter((row) => row.productId && parseNumber(row.qty) > 0)
      .map((row) => ({ productId: row.productId, qty: parseNumber(row.qty) }));
    if (bundleOn && bundleItems.length === 0) {
      setError('Paket bundling butuh minimal satu produk komponen.');
      return;
    }
    const addOns = addOnGroups
      .map((group) => ({
        id: group.id,
        name: group.name.trim(),
        options: group.options
          .map((option) => ({
            ...option,
            name: option.name.trim(),
            price: Math.max(0, Math.round(option.price)),
          }))
          .filter((option) => option.name),
      }))
      .filter((group) => group.name && group.options.length > 0);
    const detectLabels = detectLabelsText
      .split(',')
      .map((label) => label.trim())
      .filter(Boolean);
    const tiers = wholesale
      .map((row) => ({ minQty: parseNumber(row.minQty), price: parseNumber(row.price) }))
      .filter((tier) => tier.minQty > 0 && tier.price > 0)
      .sort((a, b) => a.minQty - b.minQty)
      .filter((tier, index, list) => index === 0 || tier.minQty !== list[index - 1].minQty);
    onSave({
      id: product?.id ?? uid('p'),
      name: form.name.trim(),
      sku: form.sku.trim() || `SKU-${Date.now().toString().slice(-6)}`,
      barcode: form.barcode.trim() || `899${Date.now().toString().slice(-10)}`,
      price,
      cost: bundleOn ? bundleCostPreview : parseNumber(form.cost),
      stock: bundleOn
        ? bundleStockPreview
        : form.digital
          ? 0
          : Math.max(0, parseNumber(form.stock)),
      category: form.category,
      emoji: form.emoji.trim() || '🛒',
      image: form.image || undefined,
      description: form.description.trim() || undefined,
      discountType: form.discountType,
      discountValue: Math.max(0, parseNumber(form.discountValue)),
      active: form.active,
      digital: form.digital || undefined,
      expiryDate: form.expiryDate || undefined,
      unit: form.unit.trim() || undefined,
      soldByWeight: form.soldByWeight || undefined,
      bundleItems: bundleOn ? bundleItems : undefined,
      addOns: addOns.length ? addOns : undefined,
      detectLabels: detectLabels.length ? detectLabels : undefined,
      supplierId: supplierEnabled ? form.supplierId || undefined : product?.supplierId,
      wholesaleTiers: wholesaleEnabled ? (tiers.length ? tiers : undefined) : product?.wholesaleTiers,
    });
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form className="modal" onClick={(event) => event.stopPropagation()} onSubmit={submit}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{product ? 'Ubah Produk' : 'Produk Baru'}</div>
            <div className="modal-sub">Lengkapi detail produk, barcode, modal, dan stok awal.</div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="field span-2">
              <span>Gambar produk (opsional)</span>
              <div className="product-image-row">
                <ProductThumb image={form.image} emoji={form.emoji} size={74} />
                <div className="product-image-actions">
                  <div className="product-image-buttons">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost motion-action motion-upload"
                      onClick={() => imageRef.current?.click()}
                      disabled={imageBusy}
                    >
                      <Icon name="upload" size={14} />
                      {imageBusy ? 'Memproses…' : form.image ? 'Ganti gambar' : 'Unggah gambar'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => scanRef.current?.click()}
                      disabled={scanBusy || imageBusy}
                      title="Pilih foto produk, lalu barcode dibaca otomatis dari foto"
                    >
                      <Icon name="scan" size={14} />
                      {scanBusy ? 'Memindai…' : 'Scan dari gambar'}
                    </button>
                    {form.image && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost danger-text"
                        onClick={() => update('image', '')}
                      >
                        <Icon name="trash" size={14} /> Hapus gambar
                      </button>
                    )}
                  </div>
                  <span className="field-note">
                    JPG, PNG, atau WEBP. “Scan dari gambar” membaca nomor barcode/QR dari foto sekaligus
                    memakai foto itu sebagai gambar produk — tanpa unggah terpisah.
                  </span>
                  {scanNote && (
                    <div className={`alert ${scanNote.tone === 'success' ? 'alert-success' : 'alert-warn'}`}>
                      <Icon name={scanNote.tone === 'success' ? 'check' : 'alert'} size={16} />
                      {scanNote.text}
                    </div>
                  )}
                </div>
                <input
                  ref={imageRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden-file"
                  onChange={(event) => handleImage(event.target.files?.[0])}
                />
                <input
                  ref={scanRef}
                  type="file"
                  accept="image/*"
                  className="hidden-file"
                  onChange={(event) => handleScanPhoto(event.target.files?.[0])}
                />
              </div>
            </div>
            <label className="field span-2">
              <span>Nama produk</span>
              <input value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Contoh: Kopi Susu Senja" />
            </label>
            <label className="field span-2">
              <span>Deskripsi produk (opsional)</span>
              <textarea
                rows={3}
                value={form.description}
                onChange={(event) => update('description', event.target.value)}
                placeholder="Contoh: Espresso pekat dengan susu segar dan gula aren."
                maxLength={600}
              />
              <small className="field-note">
                Tampil bersama gambar saat produk diketuk di mirror menu pelanggan. Maks. 600 karakter.
              </small>
            </label>
            <label className="field">
              <span>SKU</span>
              <input value={form.sku} onChange={(event) => update('sku', event.target.value)} placeholder="KOP-003" />
            </label>
            <label className="field">
              <span>Barcode</span>
              <input
                value={form.barcode}
                onChange={(event) => update('barcode', event.target.value)}
                placeholder="Scan atau ketik barcode"
                className="mono"
              />
            </label>
            <label className="field">
              <span>Kategori</span>
              <select value={form.category} onChange={(event) => update('category', event.target.value)}>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Kadaluarsa (opsional)</span>
              <input
                type="date"
                value={form.expiryDate}
                onChange={(event) => update('expiryDate', event.target.value)}
              />
              <small className="field-note">Diingatkan otomatis H-7 dan tercatat saat tutup toko.</small>
            </label>
            <label className="field">
              <span>Satuan berat (opsional)</span>
              <input
                value={form.unit}
                onChange={(event) => update('unit', event.target.value)}
                placeholder="pcs, kg, gram, liter"
                list="unit-options"
                maxLength={12}
              />
              <datalist id="unit-options">
                {UNIT_OPTIONS.map((unit) => (
                  <option key={unit} value={unit} />
                ))}
              </datalist>
              <small className="field-note">Harga jual dihitung per satuan ini.</small>
            </label>
            <label className="field field-check">
              <span>Dijual berdasarkan berat</span>
              <label className="switch-line">
                <input
                  type="checkbox"
                  checked={form.soldByWeight}
                  onChange={(event) => update('soldByWeight', event.target.checked)}
                />
                <span>Jumlah boleh pecahan, mis. 0,25 kg</span>
              </label>
            </label>
            <label className="field">
              <span>Harga jual</span>
              <input
                inputMode="numeric"
                value={form.price}
                onChange={(event) => update('price', event.target.value.replace(/\D/g, ''))}
                placeholder="25000"
              />
            </label>
            <label className="field">
              <span>Diskon produk (opsional)</span>
              <div className="discount-inline">
                <select
                  value={form.discountType}
                  onChange={(event) => update('discountType', event.target.value as 'percent' | 'amount')}
                >
                  <option value="percent">Persen (%)</option>
                  <option value="amount">Nominal (Rp)</option>
                </select>
                <input
                  inputMode="numeric"
                  value={form.discountValue}
                  onChange={(event) => update('discountValue', event.target.value.replace(/\D/g, ''))}
                  placeholder="0"
                />
              </div>
              <span className="field-note">
                {discountNum > 0
                  ? `Harga setelah diskon ${rupiah(Math.max(0, priceNum - discountNum))} — dipakai di kasir & struk.`
                  : 'Kosongkan atau isi 0 bila produk tanpa diskon.'}
              </span>
            </label>
            <label className="field">
              <span>Harga modal (HPP)</span>
              <input
                inputMode="numeric"
                value={form.cost}
                onChange={(event) => update('cost', event.target.value.replace(/\D/g, ''))}
                placeholder="9500"
              />
            </label>
            <label className="field">
              <span>Stok {bundleOn ? '(dari komponen)' : form.digital ? '(digital)' : ''}</span>
              <input
                inputMode="numeric"
                value={bundleOn ? String(bundleStockPreview) : form.digital ? '' : form.stock}
                onChange={(event) => update('stock', event.target.value.replace(/\D/g, ''))}
                placeholder={bundleOn ? 'otomatis' : form.digital ? 'tanpa stok' : '20'}
                disabled={bundleOn || form.digital}
              />
            </label>
            <label className="field">
              <span>Ikon</span>
              <input value={form.emoji} onChange={(event) => update('emoji', event.target.value)} placeholder="☕" />
            </label>
            <label className="field checkbox-field">
              <input
                type="checkbox"
                checked={form.digital}
                onChange={(event) => update('digital', event.target.checked)}
              />
              <span>Produk digital (stok tanpa batas)</span>
            </label>
            <label className="field checkbox-field">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(event) => update('active', event.target.checked)}
              />
              <span>Tampilkan di kasir</span>
            </label>

            {supplierEnabled && (
              <label className="field span-2">
                <span>Supplier (opsional)</span>
                <select
                  value={form.supplierId}
                  onChange={(event) => update('supplierId', event.target.value)}
                >
                  <option value="">— Tanpa supplier —</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </select>
                <span className="field-note">
                  Tambah atau ubah daftar supplier lewat tombol Supplier di halaman Produk.
                </span>
              </label>
            )}

            {wholesaleEnabled && (
              <div className={`field span-2 bundle-block ${wholesale.length ? 'on' : ''}`}>
                <div className="bundle-head">
                  <span>
                    Harga grosir <em>(opsional)</em>
                  </span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={addWholesaleRow}>
                    <Icon name="plus" size={13} /> Tambah grosir
                  </button>
                </div>
                {wholesale.length === 0 ? (
                  <span className="field-note">
                    Belum ada harga grosir. Tekan Tambah grosir, isi minimal jumlah item dan harga per unit.
                  </span>
                ) : (
                  <div className="bundle-rows">
                    {wholesale.map((row, index) => (
                      <div className="bundle-row" key={index}>
                        <span className="bundle-unit">Min.</span>
                        <input
                          inputMode="numeric"
                          value={row.minQty}
                          onChange={(event) =>
                            setWholesale((prev) =>
                              prev.map((item, itemIndex) =>
                                itemIndex === index
                                  ? { ...item, minQty: event.target.value.replace(/\D/g, '').slice(0, 5) }
                                  : item,
                              ),
                            )
                          }
                          placeholder="5"
                          aria-label={`Minimal qty grosir ${index + 1}`}
                        />
                        <span className="bundle-unit">unit, harga / unit Rp</span>
                        <input
                          inputMode="numeric"
                          value={row.price}
                          onChange={(event) =>
                            setWholesale((prev) =>
                              prev.map((item, itemIndex) =>
                                itemIndex === index
                                  ? { ...item, price: event.target.value.replace(/\D/g, '').slice(0, 9) }
                                  : item,
                              ),
                            )
                          }
                          placeholder="20000"
                          aria-label={`Harga grosir ${index + 1}`}
                        />
                        <button
                          type="button"
                          className="remove-line"
                          onClick={() =>
                            setWholesale((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
                          }
                          aria-label={`Hapus grosir ${index + 1}`}
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <span className="field-note">
                  Saat fitur grosir aktif, kasir otomatis memakai harga grosir begitu jumlah item mencapai minimal
                  qty. Harga grosir hanya dipakai bila lebih murah dari harga jual setelah diskon produk.
                </span>
              </div>
            )}

            <div className={`field span-2 bundle-block ${bundleOn ? 'on' : ''}`}>
              <div className="bundle-head">
                <span>
                  Bundling paket <em>(opsional)</em>
                </span>
                <button
                  type="button"
                  className={`giveaway-switch ${bundleOn ? 'on' : ''}`}
                  onClick={() => {
                    const next = !bundleOn;
                    setBundleOn(next);
                    if (next && bundle.length === 0 && bundleChoices[0]) {
                      setBundle([{ productId: bundleChoices[0].id, qty: '1' }]);
                    }
                    setError('');
                  }}
                  aria-pressed={bundleOn}
                >
                  <span className="giveaway-knob" />
                  {bundleOn ? 'Paket' : 'Produk tunggal'}
                </button>
              </div>

              {bundleOn && (
                <>
                  <div className="bundle-rows">
                    {bundle.map((row, index) => (
                      <div className="bundle-row" key={`${row.productId}-${index}`}>
                        <select
                          value={row.productId}
                          onChange={(event) =>
                            setBundle((prev) =>
                              prev.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, productId: event.target.value } : item,
                              ),
                            )
                          }
                          aria-label={`Produk komponen ${index + 1}`}
                        >
                          {bundleChoices.map((choice) => (
                            <option key={choice.id} value={choice.id}>
                              {choice.name}
                              {choice.digital ? ' (digital)' : ` • stok ${choice.stock}`}
                            </option>
                          ))}
                        </select>
                        <input
                          inputMode="numeric"
                          value={row.qty}
                          onChange={(event) =>
                            setBundle((prev) =>
                              prev.map((item, itemIndex) =>
                                itemIndex === index
                                  ? { ...item, qty: event.target.value.replace(/\D/g, '').slice(0, 3) }
                                  : item,
                              ),
                            )
                          }
                          aria-label={`Jumlah komponen ${index + 1}`}
                        />
                        <span className="bundle-unit">unit / paket</span>
                        <button
                          type="button"
                          className="remove-line"
                          onClick={() =>
                            setBundle((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
                          }
                          aria-label={`Hapus komponen ${index + 1}`}
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="bundle-actions">
                    <button type="button" className="btn btn-sm btn-ghost" onClick={addBundleRow}>
                      <Icon name="plus" size={13} /> Tambah komponen
                    </button>
                    <span className="field-note">
                      Stok paket {bundleStockPreview} unit • modal paket {rupiah(bundleCostPreview)}. Stok
                      komponen otomatis berkurang saat paket terjual.
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className={`field span-2 addon-block ${addOnGroups.length ? 'on' : ''}`}>
              <div className="addon-block-head">
                <span>
                  Add-on produk <em>(opsional)</em>
                </span>
                <button type="button" className="btn btn-sm btn-ghost" onClick={addAddOnGroup}>
                  <Icon name="plus" size={13} /> Grup add-on
                </button>
              </div>

              {addOnGroups.map((group, groupIndex) => (
                <div className="addon-editor" key={group.id}>
                  <div className="addon-editor-head">
                    <input
                      value={group.name}
                      onChange={(event) => updateAddOnGroup(group.id, event.target.value)}
                      placeholder="Nama grup, mis. Less Ice"
                      aria-label={`Nama grup add-on ${groupIndex + 1}`}
                      maxLength={40}
                    />
                    <button
                      type="button"
                      className="remove-line"
                      onClick={() => removeAddOnGroup(group.id)}
                      aria-label={`Hapus grup ${groupIndex + 1}`}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                  <div className="addon-editor-options">
                    {group.options.map((option, optionIndex) => (
                      <div className="addon-editor-row" key={option.id}>
                        <input
                          value={option.name}
                          onChange={(event) =>
                            updateAddOnOption(group.id, option.id, { name: event.target.value })
                          }
                          placeholder={`Opsi ${optionIndex + 1}`}
                          aria-label={`Nama opsi ${optionIndex + 1}`}
                          maxLength={40}
                        />
                        <div className="cash-input compact">
                          <span className="cash-prefix">Rp</span>
                          <input
                            inputMode="numeric"
                            value={option.price ? String(option.price) : ''}
                            onChange={(event) =>
                              updateAddOnOption(group.id, option.id, {
                                price: parseNumber(event.target.value),
                              })
                            }
                            placeholder="0"
                            aria-label={`Harga tambahan opsi ${optionIndex + 1}`}
                          />
                        </div>
                        <button
                          type="button"
                          className="remove-line"
                          onClick={() => removeAddOnOption(group.id, option.id)}
                          aria-label={`Hapus opsi ${optionIndex + 1}`}
                          disabled={group.options.length <= 1}
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    ))}
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => addAddOnOption(group.id)}>
                      <Icon name="plus" size={12} /> Opsi
                    </button>
                  </div>
                </div>
              ))}

              <span className="field-note">
                Add-on dipilih kasir saat produk masuk pesanan (mis. level pedas 1–10, less ice / less sugar).
                Harga tambahan ikut terhitung di total dan struk.
              </span>
            </div>

            <div className="field span-2">
              <span>Label deteksi objek <em>(opsional)</em></span>
              <input
                value={detectLabelsText}
                onChange={(event) => setDetectLabelsText(event.target.value)}
                placeholder="kopi susu, cup coffee"
                maxLength={160}
              />
              <span className="field-note">
                Nama kelas model Teachable Machine untuk produk ini, pisahkan dengan koma. Dipakai saat scan
                kamera mencocokkan objek ke produk — kosongkan bila nama produk sudah sama dengan label model.
              </span>
            </div>
          </div>
          <div className="hint-box" style={{ marginTop: 14 }}>
            Harga modal dipakai untuk menghitung laba/rugi pada laporan.
          </div>
          {error && (
            <div className="alert alert-danger" style={{ marginTop: 12 }}>
              <Icon name="alert" size={16} /> {error}
            </div>
          )}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Batal
          </button>
          <button type="submit" className="btn btn-primary">
            <Icon name="check" size={16} /> Simpan Produk
          </button>
        </div>
      </form>
    </div>
  );
}

export function ProductsPage({
  onGoSettings,
  focus,
}: {
  onGoSettings?: () => void;
  focus?: FocusRequest | null;
}) {
  const {
    products,
    transactions,
    settings,
    suppliers,
    saveProduct,
    deleteProduct,
    addStock,
    reduceStock,
  } = useStore();
  const now = useNow(60000);
  const forecast = useMemo(() => ingredientForecast(transactions, products, now), [transactions, products, now]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Semua');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [initialBarcode, setInitialBarcode] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [scanNote, setScanNote] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [removeQty, setRemoveQty] = useState('');
  const [selectOpen, setSelectOpen] = useState(false);
  const [labelOpen, setLabelOpen] = useState(false);
  const [hppOpen, setHppOpen] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const feedbackTimer = useRef<number | null>(null);

  const categories = useMemo(
    () => [...new Set([...CATEGORIES, ...products.map((product) => product.category)])],
    [products],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchCategory = category === 'Semua' || product.category === category;
      const matchTerm =
        !term ||
        product.name.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term) ||
        (product.barcode ?? '').includes(term);
      return matchCategory && matchTerm;
    });
  }, [products, query, category]);

  const stockValue = products.reduce((sum, product) => sum + product.stock * product.cost, 0);
  const lowStock = products.filter(
    (product) => !product.digital && availableStock(product, products) <= 10,
  );
  const avgMargin = useMemo(() => {
    const valid = products.filter((product) => product.price > 0);
    if (!valid.length) return 0;
    return Math.round(
      valid.reduce((sum, product) => sum + ((product.price - product.cost) / product.price) * 100, 0) /
        valid.length,
    );
  }, [products]);

  function openNew() {
    setEditing(null);
    setInitialBarcode('');
    setDialogOpen(true);
  }

  function openEdit(product: Product) {
    setEditing(product);
    setInitialBarcode('');
    setDialogOpen(true);
  }

  // Dibuka dari notifikasi stok/kadaluarsa: langsung buka detail produk yang diklik.
  useEffect(() => {
    if (focus?.kind !== 'product') return;
    const product = products.find((item) => item.id === focus.id);
    if (!product) return;
    setQuery('');
    setCategory('Semua');
    openEdit(product);
    // Hanya bereaksi saat tautan notifikasi baru masuk, bukan saat produk disimpan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  function notify(message: string) {
    setScanNote(message);
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => setScanNote(''), 4000);
  }

  function toggleSelect(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    const ids = filtered.map((product) => product.id);
    const allSelected = ids.length > 0 && ids.every((id) => selected.includes(id));
    setSelected(allSelected ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
  }

  function removeSelectedStock() {
    if (!selected.length) return;
    const amount = parseNumber(removeQty);
    if (amount <= 0 && !window.confirm(`Hapus SELURUH stok ${selected.length} produk terpilih? Stok menjadi 0.`)) {
      return;
    }
    reduceStock(selected, amount);
    notify(
      amount > 0
        ? `Stok ${selected.length} produk dikurangi ${amount} unit.`
        : `Seluruh stok ${selected.length} produk dihapus (stok 0).`,
    );
    setSelected([]);
    setRemoveQty('');
    setSelectOpen(false);
  }

  function handleSave(product: Product) {
    saveProduct(product);
    setDialogOpen(false);
    notify(`Produk "${product.name}" tersimpan.`);
  }

  function handleScan(code: string): ScanOutcome {
    if (code.trim() && settings.addToCartBeepEnabled) playAddBeep();
    const term = code.trim().toLowerCase();
    const product = products.find(
      (item) => (item.barcode ?? '').toLowerCase() === term || item.sku.toLowerCase() === term,
    );
    if (product) {
      addStock(product.id, 1);
      const stock = product.stock + 1;
      notify(`+1 stok ${product.name} → total ${stock} unit.`);
      return {
        message: `+1 stok ${product.name} — total ${stock} unit.`,
        product: {
          name: product.name,
          sku: product.sku,
          barcode: product.barcode,
          emoji: product.emoji,
          image: product.image,
          stock,
        },
      };
    }
    setEditing(null);
    setInitialBarcode(code.trim());
    setDialogOpen(true);
    notify(`Barcode ${code.trim()} belum terdaftar — lengkapi data produk baru.`);
    return null;
  }

  return (
    <div className="page-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Total produk</div>
            <div className="stat-value">{products.length}</div>
            <div className="stat-foot">{products.filter((p) => p.active).length} aktif dijual</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Nilai stok (modal)</div>
            <div className="stat-value">{rupiah(stockValue)}</div>
            <div className="stat-foot">{products.reduce((sum, p) => sum + p.stock, 0)} unit tersedia</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Margin rata-rata</div>
            <div className="stat-value">{avgMargin}%</div>
            <div className="stat-foot">Selisih harga jual vs modal</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Stok menipis</div>
            <div className="stat-value">{lowStock.length}</div>
            <div className="stat-foot">Ambang batas ≤ 10 unit</div>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Prediksi Bahan Besok</div>
            <div className="page-sub">
              Perkiraan bahan yang perlu disiapkan untuk besok, dari rata-rata pemakaian resep 14 hari terakhir
              ditambah cadangan 15%.
            </div>
          </div>
          <span className="badge badge-blue">Perkiraan {shortDate(now + 86_400_000)}</span>
        </div>
        <div className="card-body">
          <p className="field-note" style={{ marginTop: 0 }}>
            Cara pakai: lihat daftar di bawah, bahan paling atas paling banyak dibutuhkan. Isi resep lewat tombol
            Kalkulator HPP di katalog agar prediksi makin tepat.
          </p>
          <div className="idea-grid-2">
            <div>
              <div className="idea-subtitle">Bahan yang perlu disiapkan</div>
              {forecast.ingredients.length === 0 ? (
                <div className="empty small">
                  Belum ada bahan resep yang terjual. Simpan resep di produk (tombol Kalkulator HPP), lalu lakukan
                  transaksi.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Bahan</th>
                        <th>Rata-rata/hari</th>
                        <th>Siapkan besok</th>
                      </tr>
                    </thead>
                    <tbody>
                      {forecast.ingredients.map((item) => (
                        <tr key={`${item.name}-${item.unit}`}>
                          <td>{item.name}</td>
                          <td className="mono">
                            {item.average} {item.unit}
                          </td>
                          <td className="mono">
                            <strong>
                              {item.forecast} {item.unit}
                            </strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div>
              <div className="idea-subtitle">Produk yang cepat habis</div>
              {forecast.products.length === 0 ? (
                <div className="empty small">Belum ada penjualan dalam 14 hari terakhir.</div>
              ) : (
                <div className="idea-list">
                  {forecast.products.map((item) => (
                    <div className="idea-row" key={item.id}>
                      <span className="idea-emoji">{item.emoji}</span>
                      <div className="idea-row-main">
                        <strong>{item.name}</strong>
                        <span className="muted">
                          Sisa {item.stock} • terjual {item.average.toFixed(1)}/hari
                        </span>
                      </div>
                      <span
                        className={`badge ${item.daysLeft <= 1 ? 'badge-red' : item.daysLeft <= 3 ? 'badge-amber' : 'badge-gray'}`}
                      >
                        {item.daysLeft <= 1 ? 'Habis besok' : `± ${Math.floor(item.daysLeft)} hari lagi`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div className="card-title">Katalog Produk</div>
          <div className="head-actions">
            <div className="search compact">
              <Icon name="search" size={15} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari nama / SKU / barcode…"
                aria-label="Cari produk"
              />
            </div>
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="select-sm">
              <option value="Semua">Semua kategori</option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <button className="btn btn-ghost btn-sm" onClick={() => setScanOpen(true)}>
              <Icon name="scan" size={15} /> Scan Stok
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setLabelOpen(true)}
              title="Cetak label harga & barcode produk"
            >
              <Icon name="receipt" size={15} /> Label Harga
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setHppOpen(true)}
              title="Hitung HPP dari resep bahan"
            >
              <Icon name="calculator" size={15} /> Kalkulator HPP
            </button>
            {settings.supplierEnabled && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setSupplierOpen(true)}
                title="Kelola data supplier / pemasok barang"
              >
                <Icon name="box" size={15} /> Supplier
              </button>
            )}
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => openChildWindow(menuMirrorUrl(), 'kasir-menu')}
              title="Buka live mirror menu untuk pelanggan"
            >
              <Icon name="box" size={15} /> Mirror Menu
            </button>
            <button
              className={`btn btn-sm ${selectOpen ? 'btn-soft' : 'btn-ghost'}`}
              onClick={() => {
                setSelectOpen((value) => !value);
                setSelected([]);
              }}
              title="Pilih produk untuk menghapus stok"
            >
              <Icon name="trash" size={15} /> Hapus Stok
            </button>
            <button className="btn btn-primary btn-sm" onClick={openNew}>
              <Icon name="plus" size={15} /> Produk Baru
            </button>
          </div>
        </div>

        {scanNote && (
          <div className="scan-feedback">
            <Icon name="check" size={15} /> {scanNote}
          </div>
        )}

        {selectOpen && (
          <div className="bulk-bar">
            <span className="bulk-count">{selected.length} produk dipilih</span>
            <label className="bulk-qty">
              <span>Kurangi stok</span>
              <input
                inputMode="numeric"
                value={removeQty}
                onChange={(event) => setRemoveQty(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="semua"
                aria-label="Jumlah stok yang dihapus"
              />
              <span>unit</span>
            </label>
            <span className="bulk-note">Kosongkan untuk menghapus seluruh stok terpilih.</span>
            <div className="bulk-actions">
              <button className="btn btn-sm btn-danger" onClick={removeSelectedStock} disabled={!selected.length}>
                <Icon name="trash" size={14} /> Hapus stok terpilih
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setSelected([]);
                  setRemoveQty('');
                  setSelectOpen(false);
                }}
              >
                Batal
              </button>
            </div>
          </div>
        )}

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="check-col">
                  {selectOpen && (
                    <input
                      type="checkbox"
                      aria-label="Pilih semua produk"
                      checked={filtered.length > 0 && filtered.every((product) => selected.includes(product.id))}
                      onChange={toggleSelectAll}
                    />
                  )}
                </th>
                <th>Produk</th>
                <th>Barcode</th>
                <th>Kategori</th>
                <th className="num">Harga Jual</th>
                <th className="num">Modal</th>
                <th className="num">Margin / Unit</th>
                <th className="num">Stok</th>
                <th>Status</th>
                <th className="right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((product) => {
                const netPrice = productPrice(product);
                const productDisc = productDiscount(product);
                const unitProfit = netPrice - product.cost;
                const margin = netPrice > 0 ? Math.round((unitProfit / netPrice) * 100) : 0;
                return (
                  <tr key={product.id} className={selected.includes(product.id) ? 'selected' : ''}>
                    <td className="check-col">
                      {selectOpen && (
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${product.name}`}
                          checked={selected.includes(product.id)}
                          onChange={() => toggleSelect(product.id)}
                        />
                      )}
                    </td>
                    <td>
                      <div className="product-cell">
                        <ProductThumb image={product.image} emoji={product.emoji} size={40} />
                        <div className="product-cell-main">
                          <span>{product.name}</span>
                          <small className="mono muted">{product.sku}</small>
                          {settings.supplierEnabled && product.supplierId && (
                            <small className="muted">
                              Supplier:{
                                ' ' +
                                (suppliers.find((supplier) => supplier.id === product.supplierId)?.name ??
                                  'tidak ditemukan')
                              }
                            </small>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="mono muted">{product.barcode || '-'}</td>
                    <td>
                      <span className="badge badge-gray">{product.category}</span>
                      {product.bundleItems?.length ? (
                        <span className="badge badge-blue product-tag">Bundle</span>
                      ) : null}
                      {product.digital ? (
                        <span className="badge badge-green product-tag">Digital</span>
                      ) : null}
                      {settings.wholesaleEnabled && wholesaleMinPrice(product) !== null && (
                        <span
                          className="badge badge-amber product-tag"
                          title={`Harga grosir: ${wholesaleSummary(product)}`}
                        >
                          Grosir
                        </span>
                      )}
                    </td>
                    <td className="num mono">
                      {productDisc > 0 ? (
                        <div className="price-discount">
                          <s className="price-old">{rupiah(product.price)}</s>
                          <strong className="text-green">{rupiah(netPrice)}</strong>
                          <span className="margin-pill">{productDiscountLabel(product)}</span>
                        </div>
                      ) : (
                        rupiah(product.price)
                      )}
                    </td>
                    <td className="num mono muted">{rupiah(product.cost)}</td>
                    <td className="num">
                      <span className={unitProfit < 0 ? 'text-amber mono' : 'text-green mono'}>
                        {rupiah(unitProfit)}
                      </span>
                      <span className="margin-pill">{margin}%</span>
                    </td>
                    <td className="num">
                      {product.digital ? (
                        <span className="badge badge-green">∞ digital</span>
                      ) : (
                        <span
                          className={
                            availableStock(product, products) <= 10 ? 'text-amber mono' : 'mono'
                          }
                        >
                          {availableStock(product, products)}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${product.active ? 'badge-green' : 'badge-gray'}`}>
                        {product.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="right">
                      <div className="row-actions">
                        <button className="icon-btn sm" onClick={() => addStock(product.id, 10)} title="Tambah 10 stok">
                          <Icon name="plus" size={14} />
                        </button>
                        <button className="icon-btn sm" onClick={() => openEdit(product)} title="Ubah produk">
                          <Icon name="edit" size={14} />
                        </button>
                        <button
                          className="icon-btn sm danger"
                          title="Hapus produk"
                          onClick={() => {
                            if (window.confirm(`Hapus produk "${product.name}"?`)) deleteProduct(product.id);
                          }}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10}>
                    <div className="empty">
                      <div className="empty-icon">
                        <Icon name="box" size={26} />
                      </div>
                      <strong>Tidak ada produk</strong>
                      <p>Ubah filter atau tambahkan produk baru.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <LabelDialog
        open={labelOpen}
        onClose={() => setLabelOpen(false)}
        products={printableLabelProducts(filtered)}
      />

      <HppModal open={hppOpen} onClose={() => setHppOpen(false)} />

      <SupplierModal open={supplierOpen} onClose={() => setSupplierOpen(false)} />

      {dialogOpen && (
        <ProductDialog
          product={editing}
          products={products}
          initialBarcode={initialBarcode}
          categories={categories}
          suppliers={suppliers}
          supplierEnabled={settings.supplierEnabled}
          wholesaleEnabled={settings.wholesaleEnabled}
          onClose={() => setDialogOpen(false)}
          onSave={handleSave}
        />
      )}

      <ScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        title="Scan Stok Masuk"
        subtitle="Scan barcode produk untuk menambah 1 unit stok — gambar, SKU, dan barcode produk ikut tampil."
        hint="Bila barcode belum terdaftar, form produk baru akan terbuka dengan kode tersebut sudah terisi. Gambar produk bersifat opsional."
        onDetected={handleScan}
        onOpenSettings={onGoSettings}
      />
    </div>
  );
}
