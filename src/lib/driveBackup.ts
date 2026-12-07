/**
 * Menyusun data Kasir Pro menjadi tabel siap ekspor (CSV / Google Sheets).
 * Satu dataset = satu file; "semua data" berarti satu file per dataset dengan
 * nama bertanggal supaya cadangan harian mudah dibedakan di Google Drive.
 */
import type {
  FinanceEntry,
  Note,
  Payroll,
  Product,
  StampCard,
  Transaction,
} from '../types';
import { PAYROLL_PERIOD_LABEL } from './payroll';
import { paymentLabel } from './payment';
import { todayKey } from './format';
import type { DriveRow } from './googleDrive';

export type BackupDatasetKey =
  | 'transactions'
  | 'products'
  | 'finance'
  | 'payrolls'
  | 'notes'
  | 'stamps';

export const BACKUP_DATASETS: { key: BackupDatasetKey; label: string; description: string }[] = [
  { key: 'transactions', label: 'Transaksi', description: 'Riwayat penjualan, pembayaran, dan laba' },
  { key: 'products', label: 'Produk', description: 'Katalog harga, stok, dan bundling' },
  { key: 'finance', label: 'Keuangan', description: 'Buku kas pemasukan & pengeluaran' },
  { key: 'payrolls', label: 'Gaji', description: 'Jadwal gaji mingguan/bulanan' },
  { key: 'notes', label: 'Catatan', description: 'Catatan toko' },
  { key: 'stamps', label: 'Kartu stempel', description: 'Pelanggan kartu stempel' },
];

export type BackupSource = {
  transactions: Transaction[];
  products: Product[];
  financeEntries: FinanceEntry[];
  payrolls: Payroll[];
  notes: Note[];
  stampCards: StampCard[];
};

export type BackupFile = {
  key: BackupDatasetKey;
  fileName: string;
  columns: string[];
  rows: DriveRow[];
};

function bundleLabel(product: Product, products: Product[]): string {
  if (!product.bundleItems?.length) return '';
  return product.bundleItems
    .map((item) => {
      const component = products.find((entry) => entry.id === item.productId);
      return `${component?.name ?? 'Produk'} ×${Math.max(1, Math.round(item.qty))}`;
    })
    .join(' + ');
}

/** Baris CSV + urutan kolom untuk satu dataset. */
export function buildBackupFile(key: BackupDatasetKey, source: BackupSource, day = todayKey()): BackupFile {
  const fileName = `KasirPro-${key}-${day}`;
  switch (key) {
    case 'transactions':
      return {
        key,
        fileName,
        columns: [
          'noOrder',
          'tanggal',
          'pelanggan',
          'kasir',
          'metode',
          'statusBayar',
          'statusPesanan',
          'jenisPesanan',
          'subtotal',
          'diskon',
          'pajak',
          'tip',
          'total',
          'labaKotor',
        ],
        rows: source.transactions.map((tx) => ({
          noOrder: tx.orderNo,
          tanggal: tx.createdAt,
          pelanggan: tx.customer,
          kasir: tx.cashier,
          metode: paymentLabel(tx.method),
          statusBayar: tx.paymentStatus === 'unpaid' ? 'Piutang' : 'Lunas',
          statusPesanan: tx.orderStatus ?? '',
          jenisPesanan: tx.orderType ?? '',
          subtotal: tx.subtotal,
          diskon: tx.discount,
          pajak: tx.tax,
          tip: tx.tip ?? 0,
          total: tx.total,
          labaKotor: typeof tx.grossProfit === 'number' ? tx.grossProfit : '',
        })),
      };
    case 'products':
      return {
        key,
        fileName,
        columns: ['nama', 'sku', 'barcode', 'kategori', 'harga', 'modal', 'stok', 'satuan', 'aktif', 'isiPaket'],
        rows: source.products.map((product) => ({
          nama: product.name,
          sku: product.sku,
          barcode: product.barcode ?? '',
          kategori: product.category,
          harga: product.price,
          modal: product.cost,
          stok: product.stock,
          satuan: product.unit ?? '',
          aktif: product.active ? 'Ya' : 'Tidak',
          isiPaket: bundleLabel(product, source.products),
        })),
      };
    case 'finance':
      return {
        key,
        fileName,
        columns: ['tanggal', 'tipe', 'kategori', 'keterangan', 'nominal'],
        rows: source.financeEntries.map((entry) => ({
          tanggal: entry.date,
          tipe: entry.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
          kategori: entry.category,
          keterangan: entry.note,
          nominal: entry.amount,
        })),
      };
    case 'payrolls':
      return {
        key,
        fileName,
        columns: ['nama', 'kategori', 'tanggalGaji', 'nominal', 'status', 'dibayarPada', 'catatan'],
        rows: source.payrolls.map((item) => ({
          nama: item.name,
          kategori: PAYROLL_PERIOD_LABEL[item.period],
          tanggalGaji: item.dueDate,
          nominal: item.amount,
          status: item.paidAt ? 'Sudah dibayar' : 'Menunggu',
          dibayarPada: item.paidAt ?? '',
          catatan: item.note ?? '',
        })),
      };
    case 'notes':
      return {
        key,
        fileName,
        columns: ['judul', 'isi', 'tanggalRencana', 'diperbarui'],
        rows: source.notes.map((note) => ({
          judul: note.title,
          isi: note.body,
          tanggalRencana: note.planDate ?? '',
          diperbarui: note.updatedAt,
        })),
      };
    case 'stamps':
    default:
      return {
        key: 'stamps',
        fileName: `KasirPro-stamps-${day}`,
        columns: ['nama', 'telepon', 'stempel', 'hadiahDitukar', 'berlakuSampai', 'token'],
        rows: source.stampCards.map((card) => ({
          nama: card.name,
          telepon: card.phone,
          stempel: card.stamps,
          hadiahDitukar: card.redeemed,
          berlakuSampai: card.expiresAt,
          token: card.token,
        })),
      };
  }
}

/** Semua file cadangan untuk dataset yang dipilih (default: semua). */
export function buildBackupFiles(
  source: BackupSource,
  keys: BackupDatasetKey[] = BACKUP_DATASETS.map((item) => item.key),
): BackupFile[] {
  return keys.map((key) => buildBackupFile(key, source));
}
