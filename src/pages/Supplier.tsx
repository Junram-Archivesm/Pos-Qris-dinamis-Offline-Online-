import { useStore } from '../state/store';
import { SupplierManager } from '../components/SupplierModal';
import { Icon } from '../components/Icons';

/** Halaman menu Supplier: kelola data pemasok & switch fitur supplier. */
export function SupplierPage() {
  const { settings, suppliers, products } = useStore();
  const linked = products.filter((product) => product.supplierId).length;
  return (
    <div className="page-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Total supplier</div>
            <div className="stat-value">{suppliers.length}</div>
            <div className="stat-foot">{settings.supplierEnabled ? 'Fitur aktif' : 'Fitur nonaktif'}</div>
          </div>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Produk tertaut</div>
            <div className="stat-value">{linked}</div>
            <div className="stat-foot">Dari {products.length} produk</div>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Supplier / Pemasok Barang</div>
            <div className="page-sub">
              Catat pemasok barang, kontak, dan alamat. Aktifkan switch agar supplier bisa dipilih di form
              produk dan namanya tampil di katalog.
            </div>
          </div>
          <span className={`badge ${settings.supplierEnabled ? 'badge-green' : 'badge-gray'}`}>
            <Icon name="box" size={13} /> {settings.supplierEnabled ? 'Aktif' : 'Nonaktif'}
          </span>
        </div>
        <div className="card-body">
          <SupplierManager />
        </div>
      </section>
    </div>
  );
}
