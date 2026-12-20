import { useEffect, useState, type FormEvent } from 'react';
import { useStore } from '../state/store';
import type { Supplier } from '../types';
import { Icon } from './Icons';

/**
 * Isi fitur Supplier: switch aktif/nonaktif, form tambah/ubah supplier, dan
 * daftar supplier beserta jumlah produk yang tertaut. Dipakai di halaman menu
 * Supplier (navigasi) dan dialog Supplier di halaman Produk.
 */
export function SupplierManager({ onClose, showClose = false }: { onClose?: () => void; showClose?: boolean }) {
  const {
    settings,
    updateSettings,
    suppliers,
    products,
    createSupplier,
    updateSupplier,
    deleteSupplier,
  } = useStore();

  const [editingId, setEditingId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    resetForm();
  }, []);

  function resetForm() {
    setEditingId('');
    setName('');
    setPhone('');
    setAddress('');
    setNote('');
    setError('');
  }

  function startEdit(supplier: Supplier) {
    setEditingId(supplier.id);
    setName(supplier.name);
    setPhone(supplier.phone);
    setAddress(supplier.address ?? '');
    setNote(supplier.note ?? '');
    setError('');
    setNotice('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Nama supplier wajib diisi.');
      return;
    }
    if (editingId) {
      updateSupplier(editingId, { name: cleanName, phone, address, note });
      setNotice(`Supplier "${cleanName}" diperbarui.`);
    } else {
      createSupplier({ name: cleanName, phone, address, note });
      setNotice(`Supplier "${cleanName}" ditambahkan.`);
    }
    resetForm();
  }

  function remove(supplier: Supplier) {
    if (!window.confirm(`Hapus supplier "${supplier.name}"? Produk yang tertaut tidak dihapus.`)) return;
    deleteSupplier(supplier.id);
    if (editingId === supplier.id) resetForm();
    setNotice(`Supplier "${supplier.name}" dihapus.`);
  }

  function linkedCount(id: string): number {
    return products.filter((product) => product.supplierId === id).length;
  }

  return (
    <form onSubmit={submit}>
      <div className="giveaway-settings-head">
        <div>
          <strong>Fitur supplier (switch)</strong>
          <span>
            Saat aktif, form produk punya pilihan supplier dan nama supplier tampil di katalog produk.
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.supplierEnabled}
          aria-label="Fitur supplier"
          className={`giveaway-switch ${settings.supplierEnabled ? 'on' : ''}`}
          onClick={() => updateSettings({ supplierEnabled: !settings.supplierEnabled })}
        >
          <span className="giveaway-knob" />
          {settings.supplierEnabled ? 'Aktif' : 'Nonaktif'}
        </button>
      </div>

      {!settings.supplierEnabled ? (
        <div className="hint-box">
          Fitur supplier sedang nonaktif. Data supplier tetap tersimpan; nyalakan switch di atas untuk
          menampilkannya di form produk dan katalog.
        </div>
      ) : (
        <>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label className="field span-2">
              <span>Nama supplier</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Contoh: CV Susu Segar"
                maxLength={80}
              />
            </label>
            <label className="field">
              <span>Telepon / WhatsApp (opsional)</span>
              <input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="0812-3456-7890"
                maxLength={30}
              />
            </label>
            <label className="field">
              <span>Alamat (opsional)</span>
              <input
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="Jl. Pasar Baru No. 5"
                maxLength={160}
              />
            </label>
            <label className="field span-2">
              <span>Catatan (opsional)</span>
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Jadwal antar, tempo pembayaran, dan sebagainya"
                maxLength={200}
              />
            </label>
          </div>
          {error && (
            <div className="alert alert-danger" style={{ marginTop: 12 }}>
              <Icon name="alert" size={16} /> {error}
            </div>
          )}
          {notice && (
            <div className="alert alert-success" style={{ marginTop: 12 }}>
              <Icon name="check" size={16} /> {notice}
            </div>
          )}
          <div className="form-actions" style={{ marginTop: 12 }}>
            <button type="submit" className="btn btn-primary btn-sm">
              <Icon name="check" size={15} /> {editingId ? 'Simpan Perubahan' : 'Tambah Supplier'}
            </button>
            {editingId && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>
                Batal
              </button>
            )}
          </div>

          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>Kontak</th>
                  <th>Alamat</th>
                  <th className="num">Produk</th>
                  <th className="right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <div className="empty small">
                        Belum ada supplier. Isi form di atas lalu tekan Tambah Supplier.
                      </div>
                    </td>
                  </tr>
                )}
                {suppliers.map((supplier) => (
                  <tr key={supplier.id}>
                    <td>
                      <strong>{supplier.name}</strong>
                      {supplier.note && (
                        <div className="muted" style={{ fontSize: 12 }}>
                          {supplier.note}
                        </div>
                      )}
                    </td>
                    <td className="mono muted">{supplier.phone || '-'}</td>
                    <td className="muted">{supplier.address || '-'}</td>
                    <td className="num mono">{linkedCount(supplier.id)}</td>
                    <td className="right">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn sm"
                          onClick={() => startEdit(supplier)}
                          title={`Ubah supplier ${supplier.name}`}
                          aria-label={`Ubah supplier ${supplier.name}`}
                        >
                          <Icon name="edit" size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn sm danger"
                          onClick={() => remove(supplier)}
                          title={`Hapus supplier ${supplier.name}`}
                          aria-label={`Hapus supplier ${supplier.name}`}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {showClose && onClose && (
        <div className="form-actions" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Tutup
          </button>
        </div>
      )}
    </form>
  );
}

/** Dialog supplier di halaman Produk (dibungkus overlay modal). */
export function SupplierModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Supplier</div>
            <div className="modal-sub">
              Catat pemasok barang dan tautkan ke produk. Fitur opsional — nyalakan switch untuk memakai.
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">
          <SupplierManager onClose={onClose} showClose />
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
