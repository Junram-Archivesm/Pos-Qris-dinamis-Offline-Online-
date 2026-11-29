import { useState } from 'react';
import type { Product } from '../types';
import { productDiscount, productPrice } from '../lib/productPricing';
import { rupiah } from '../lib/format';
import { Icon } from './Icons';

/**
 * Pilih add-on produk saat masuk keranjang, mis. level pedas 1–10 atau
 * less ice / less sugar. Satu pilihan per kelompok, boleh dikosongkan.
 */
export function AddOnDialog({
  product,
  onClose,
  onAdd,
}: {
  product: Product | null;
  onClose: () => void;
  onAdd: (addOns: string[], addOnPrice: number) => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});

  if (!product) return null;

  const groups = product.addOns ?? [];
  const chosen = groups
    .map((group) => {
      const optionId = picked[group.id];
      const option = group.options.find((item) => item.id === optionId);
      return option ? { group, option } : null;
    })
    .filter((entry): entry is { group: (typeof groups)[number]; option: (typeof groups)[number]['options'][number] } => Boolean(entry));
  const addOnPrice = chosen.reduce((sum, entry) => sum + Math.max(0, entry.option.price), 0);
  const addOns = chosen.map((entry) => `${entry.group.name}: ${entry.option.name}`);
  const discount = productDiscount(product);
  const unitPrice = productPrice(product) + addOnPrice;

  function toggle(groupId: string, optionId: string) {
    setPicked((prev) => ({ ...prev, [groupId]: prev[groupId] === optionId ? '' : optionId }));
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-sm" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{product.name}</div>
            <div className="modal-sub">Pilih add-on (opsional)</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body">
          <div className="addon-preview">
            <span className="addon-preview-thumb">{product.image ? <img src={product.image} alt="" /> : product.emoji}</span>
            <div>
              <strong>{rupiah(unitPrice)}</strong>
              <span>
                {addOnPrice > 0 ? `${rupiah(productPrice(product))} + add-on ${rupiah(addOnPrice)}` : 'Harga dasar'}
                {discount > 0 ? ` • diskon ${rupiah(discount)}` : ''}
              </span>
            </div>
          </div>

          {groups.map((group) => (
            <div className="addon-group" key={group.id}>
              <div className="addon-group-head">
                <strong>{group.name}</strong>
                {picked[group.id] ? <span className="badge badge-blue">Dipilih</span> : <span className="muted">Opsional</span>}
              </div>
              <div className="addon-options">
                {group.options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`addon-option ${picked[group.id] === option.id ? 'active' : ''}`}
                    onClick={() => toggle(group.id, option.id)}
                  >
                    <span>{option.name}</span>
                    {option.price > 0 && <em>+{rupiah(option.price)}</em>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="modal-foot">
          <button
            className="btn btn-primary btn-block"
            onClick={() => {
              onAdd(addOns, addOnPrice);
              onClose();
            }}
          >
            <Icon name="plus" size={16} /> Tambah ke pesanan • {rupiah(unitPrice)}
          </button>
        </div>
      </div>
    </div>
  );
}
