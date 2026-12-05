import { useEffect, useState } from 'react';
import { Icon, type IconName } from './Icons';

type Step = {
  icon: IconName;
  title: string;
  lead: string;
  points: string[];
  tip?: string;
};

const STEPS: Step[] = [
  {
    icon: 'pos',
    title: 'Kenali sidebar & alur kerja',
    lead: 'Sidebar di kiri adalah pusat navigasi Kasir Pro Gen Z. Alur hariannya sederhana: buka menu Kasir → pilih produk → bayar → struk.',
    points: [
      'Kasir — layar utama untuk membuat transaksi (tunai atau QRIS).',
      'Produk — kelola katalog, harga, barcode, dan stok.',
      'Transaksi — riwayat lengkap, detail, ekspor CSV, dan bagikan ulang struk.',
      'Keuangan — buku kas: catat pemasukan dan pengeluaran operasional.',
      'Catatan — simpan catatan toko, bisa dengan dikte suara.',
      'Laporan — pendapatan, laba/rugi, produk terlaris, dan hapus data transaksi (pilih atau semua).',
      'Pengaturan — profil toko, PPN, QRIS, dan reset data.',
      'Angka kecil di menu Kasir menunjukkan jumlah item di keranjang.',
      'Tombol “Mirror” di panel Pesanan membuka layar pelanggan yang menampilkan isi keranjang dan total secara live.',
      'Ikon bulan/matahari di header mengubah mode gelap dan terang; pilihan tersimpan otomatis.',
    ],
    tip: 'Di layar kecil, sidebar dibuka lewat tombol menu di kiri atas.',
  },
  {
    icon: 'wallet',
    title: 'Membuat transaksi tunai',
    lead: 'Klik produk untuk memasukkannya ke keranjang, lalu tekan “Bayar Sekarang”.',
    points: [
      'Atur jumlah dengan tombol + / −, kosongkan keranjang bila perlu.',
      'Isi nama pelanggan (opsional) dan diskon dalam persen (%) atau nominal (Rp).',
      'Pilih tab Tunai, lalu masukkan uang diterima lewat numpad atau input.',
      'Sistem otomatis menghitung kembalian; jika uang kurang, tombol bayar menolak transaksi.',
      'Tekan “Bayar” — stok produk langsung berkurang dan transaksi tercatat.',
      'Setelah pembayaran diterima, layar pelanggan menampilkan rating 5 bintang (opsional, tidak wajib diisi).',
    ],
    tip: 'Tombol “Uang pas” mengisi nominal tepat sebesar total tagihan.',
  },
  {
    icon: 'qr',
    title: 'Menerima pembayaran QRIS',
    lead: 'Kasir Pro Gen Z mengubah QRIS statis milik toko menjadi QRIS dinamis berisi nominal transaksi.',
    points: [
      'Buka Pengaturan → Pembayaran QRIS, unggah gambar QRIS statis (PNG/JPG) atau tempel payload-nya.',
      'Saat membayar, pilih tab QRIS: QR dinamis tampil dengan nominal terkunci dan checksum CRC16 yang dihitung ulang.',
      'Pelanggan memindai dengan aplikasi bank / e-wallet mana pun.',
      'Saat mode QRIS aktif, layar pelanggan (mirror) juga menampilkan QR dinamis dengan nominal yang sama agar bisa langsung dipindai.',
      'Setelah notifikasi pembayaran masuk, tekan “Konfirmasi Pembayaran Diterima”.',
      'Gunakan tombol “Bagikan Struk + QRIS” untuk mengirim gambar QRIS beserta caption transaksi berhasil.',
      'Logo toko bisa dipasang di tengah QR: tampil bulat tanpa bingkai, dengan ukuran % yang bisa diatur.',
      'Warna QR bisa Classic satu warna atau Gradien dua warna (diagonal/horizontal/vertikal), dengan bentuk modul kotak, membulat, titik, atau klasik.',
    ],
    tip: 'QRIS contoh hanyalah demo. Unggah QRIS merchant Anda sendiri agar dana benar-benar masuk ke rekening toko.',
  },
  {
    icon: 'cash',
    title: 'Tip opsional untuk kasir',
    lead: 'Pelanggan bisa memberi tip; nominalnya ditambahkan ke total dan tercatat di struk.',
    points: [
      'Ada dua mode tip: “Tetap (Rp)” untuk nominal pasti, dan “Persen (%)” untuk persentase dari nilai belanja.',
      'Pilih preset cepat (2.000 / 5.000 / 10.000 untuk nominal, atau 5% / 10% / 15% / 20% untuk persen) atau isi sendiri.',
      'Pilih “Tanpa tip” untuk transaksi biasa.',
      'Tip otomatis masuk ke total tagihan, nominal QRIS dinamis, dan struk.',
      'Laporan memisahkan tip dari pendapatan penjualan sehingga laba tetap akurat.',
    ],
  },
  {
    icon: 'scan',
    title: 'Scan barcode untuk keranjang & stok',
    lead: 'Gunakan kamera atau scanner barcode USB untuk mempercepat pekerjaan.',
    points: [
      'Di menu Kasir tekan “Scan”, lalu arahkan kamera ke barcode: produk langsung masuk keranjang (stok dicek otomatis).',
      'Di menu Produk tekan “Scan Stok” untuk menambah 1 unit stok barang yang sudah terdaftar.',
      'Jika kode belum terdaftar saat scan stok, form produk baru terbuka dengan barcode sudah terisi.',
      'Setiap produk punya kolom Barcode sendiri dan bisa juga dicari lewat SKU.',
    ],
    tip: 'Scanner USB bekerja seperti keyboard: cukup fokus pada kolom kode lalu scan.',
  },
  {
    icon: 'trendUp',
    title: 'Melihat untung dan rugi',
    lead: 'Laba dihitung dari harga jual dikurangi harga modal (HPP) setiap produk yang terjual.',
    points: [
      'Isi “harga modal” pada setiap produk agar perhitungan laba akurat.',
      'Halaman Laporan memecah laba menjadi tiga: laba kotor (setelah HPP), laba bersih (setelah beban), dan status laba/rugi.',
      'Grafik bisa diganti antara Pendapatan dan Laba kotor dengan tombol di kanan atas kartu.',
      'Detail transaksi menampilkan laba kotor per transaksi; label “Rugi” muncul bila total laba negatif.',
      'Bagian “Kelola Data Laporan” memungkinkan menghapus transaksi tertentu (centang) atau seluruh data penjualan.',
      'Kartu “Rating Pelayanan” merangkum rata-rata bintang dan sebaran penilaian pelanggan.',
    ],
  },
  {
    icon: 'clock',
    title: 'Tracking transaksi real-time',
    lead: 'Monitor di halaman Laporan memperbarui jam, omzet hari ini, dan transaksi terbaru secara langsung.',
    points: [
      'Jam berjalan di header menampilkan waktu WIB saat ini.',
      'Setiap transaksi baru muncul di monitor dengan label “x menit lalu”.',
      'Buka aplikasi di dua tab: transaksi di tab kasir langsung muncul di tab laporan.',
      'Riwayat transaksi bisa difilter per jam, tanggal (hari), bulan, dan tahun sekaligus; ada tombol cepat Hari ini / Bulan ini / Tahun ini.',
    ],
  },
  {
    icon: 'calculator',
    title: 'Kalkulator & pencatatan keuangan',
    lead: 'Ada kalkulator siap pakai dan buku kas untuk memantau uang masuk-keluar di luar penjualan.',
    points: [
      'Buka Kalkulator dari ikon di header atau menu Bantuan di sidebar; bisa juga memakai keyboard (angka, + − * /, Enter, Backspace, Esc).',
      'Menu Keuangan mencatat pengeluaran seperti bahan baku, gaji, sewa, listrik, dan peralatan.',
      'Pemasukan lain (modal tambahan, bunga, dsb.) juga bisa dicatat manual.',
      'Ringkasan menampilkan saldo kas, HPP, laba kotor, tip, pengeluaran, dan laba bersih.',
      'Buku kas dikelompokkan per tanggal dengan total harian dan bisa difilter/dihapus.',
      'Penjualan otomatis masuk ke Buku Kas (tag PENJUALAN) agar catatan keuangan selalu sinkron dengan transaksi.',
      'Kategori pemasukan dan pengeluaran bisa ditambah atau dihapus sendiri sesuai kebutuhan toko.',
    ],
    tip: 'Catat pengeluaran rutin setiap hari agar laporan untung/rugi mencerminkan kondisi sebenarnya.',
  },
  {
    icon: 'note',
    title: 'Catatan dengan dikte suara',
    lead: 'Menu Catatan menyimpan memo toko dan bisa diisi dengan berbicara, bukan hanya mengetik.',
    points: [
      'Tulis judul dan isi catatan, lalu simpan — catatan bisa diubah kapan saja.',
      'Tekan “Dikte suara” untuk mulai merekam; teks muncul otomatis dalam Bahasa Indonesia.',
      'Tekan “Berhenti mendengarkan” saat selesai, lalu simpan catatan.',
      'Daftar catatan bisa dicari, dibuka ulang, atau dihapus.',
      'Jika browser tidak mendukung dikte suara, catatan tetap bisa diketik manual.',
    ],
  },
  {
    icon: 'settings',
    title: 'Pengaturan & keamanan data',
    lead: 'Sesuaikan toko Anda dan pahami di mana data disimpan.',
    points: [
      'Lengkapi nama toko, alamat, telepon, kasir, PPN, dan catatan struk.',
      'Semua data tersimpan di browser perangkat ini (localStorage) — tidak dikirim ke server.',
      'Ekspor CSV dari menu Transaksi untuk arsip pembukuan.',
      'Atur teks Footer aplikasi di Profil Toko — tampil di bawah semua halaman dan bisa dikosongkan.',
      'Gunakan tombol reset hanya bila ingin mengembalikan data ke contoh awal.',
    ],
    tip: 'Panduan ini bisa dibuka kapan saja lewat tombol “Panduan” di sidebar.',
  },
];

export function GuideModal({
  open,
  onClose,
  onStart,
}: {
  open: boolean;
  onClose: () => void;
  onStart?: () => void;
}) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  if (!open) return null;

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg guide-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">Panduan Penggunaan Kasir Pro Gen Z</div>
            <div className="modal-sub">
              Langkah {step + 1} dari {STEPS.length} • {current.title}
            </div>
          </div>
          <button className="icon-btn" onClick={onStart ?? onClose} aria-label="Tutup panduan">
            <Icon name="close" />
          </button>
        </div>

        <div className="guide-progress">
          {STEPS.map((item, index) => (
            <button
              key={item.title}
              className={`guide-dot ${index === step ? 'active' : ''} ${index < step ? 'done' : ''}`}
              onClick={() => setStep(index)}
              aria-label={`Langkah ${index + 1}: ${item.title}`}
            />
          ))}
        </div>

        <div className="modal-body guide-body">
          <div className="guide-hero">
            <div className="guide-icon">
              <Icon name={current.icon} size={26} />
            </div>
            <div>
              <h3>{current.title}</h3>
              <p>{current.lead}</p>
            </div>
          </div>

          <ul className="guide-points">
            {current.points.map((point) => (
              <li key={point}>
                <span className="guide-check">
                  <Icon name="check" size={12} />
                </span>
                {point}
              </li>
            ))}
          </ul>

          {current.tip && (
            <div className="guide-tip">
              <Icon name="info" size={16} />
              <span>{current.tip}</span>
            </div>
          )}
        </div>

        <div className="modal-foot guide-foot">
          <button className="btn btn-ghost" onClick={onStart ?? onClose}>
            Lewati panduan
          </button>
          <div className="guide-nav">
            <button className="btn btn-ghost" onClick={() => setStep((value) => Math.max(0, value - 1))} disabled={step === 0}>
              Sebelumnya
            </button>
            {isLast ? (
              <button className="btn btn-primary" onClick={onStart ?? onClose}>
                <Icon name="check" size={16} /> Mulai Berjualan
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => setStep((value) => Math.min(STEPS.length - 1, value + 1))}>
                Selanjutnya <Icon name="arrowRight" size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
