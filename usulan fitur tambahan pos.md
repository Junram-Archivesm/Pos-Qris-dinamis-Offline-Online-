# Usulan Tambahan Fitur POS

Dokumen ini merangkum fitur dan peningkatan yang diusulkan untuk sistem POS, termasuk transaksi, laporan, produk, pesanan, perangkat, dan pengalaman pengguna.

## 1. Statistik dan laporan

1. **Statistik dan rekap transaksi**
   - Tampilkan statistik serta rekap transaksi secara real time.
   - Sediakan data jumlah transaksi, jumlah item, dan rata-rata nilai transaksi (TRX).

2. **Evaluasi bulanan**
   - Analisis transaksi penjualan secara real time.
   - Sajikan ringkasan yang mudah dipahami untuk membantu evaluasi.

3. **Berbagi laporan**
   - Sediakan dua opsi berbagi laporan:
     1. Unduh atau bagikan dalam format PDF.
     2. Tampilkan melalui live mirror khusus laporan.

4. **Grafik profit**
   - Tampilkan pergerakan profit menggunakan diagram garis yang diperbarui secara real time.
   - Gunakan warna hijau untuk kenaikan dan merah untuk penurunan, dengan animasi transisi yang halus.

5. **Laporan laba rugi**
   - Tampilkan laba rugi, laba kotor, dan laba bersih secara real time.

6. **Produk terlaris**
   - Sediakan rentang periode: hari ini, kemarin, 7 hari, 30 hari, dan rentang tanggal kustom.
   - Urutkan hingga 10 produk terlaris dengan peringkat: 1🥇, 2🥈, 3🥉, lalu peringkat 4–10.

7. **Rekomendasi penjualan**
   - Analisis penjualan dan berikan rekomendasi produk untuk jangka panjang.
   - Saat online, gunakan DeepSeek sebagai model default.
   - Saat offline, alihkan ke AI lokal (“AI computer”).

## 2. Penutupan kasir

Tambahkan fitur penutupan kasir yang membuka jendela berukuran sedang dengan tampilan yang dapat ditarik dari bawah ke atas (swipe up). Data dan ringkasan diperbarui secara real time.

Informasi yang ditampilkan meliputi:

- Rincian transaksi QRIS dan tunai.
- Produk terlaris hari ini.
- Omzet dan profit hari ini.
- Laba rugi, laba kotor, dan laba bersih.
- Perbandingan kinerja untuk periode mingguan hingga bulanan.
- Peringatan stok barang yang hampir habis.
- Pengeluaran hari ini, jika ada.

Untuk transaksi tunai, minta kasir menghitung ulang uang yang diterima. Jika hasil hitung sesuai dengan total transaksi tunai yang tercatat, kasir dapat menekan tombol **“Balance Tunai”**. Setelah berhasil, tampilkan ucapan apresiasi, misalnya: “Selamat, kamu berhasil menyelesaikan tugasmu dengan sangat baik. Saya bangga sama kamu 🎊😊”.

## 3. Produk, stok, dan biaya

1. **Barcode dan label harga**
   - Sediakan fitur opsional untuk membuat dan mencetak barcode serta label harga produk.

2. **Peringatan stok**
   - Deteksi produk yang hampir habis dan tampilkan notifikasi.

3. **Bundling**
   - Sediakan fitur bundling produk secara opsional.

4. **Add-on produk**
   - Sediakan pilihan add-on opsional pada produk.
   - Contoh: tingkat kepedasan mie level 1–10, atau pilihan less ice dan less sugar untuk kopi.

5. **Produk digital**
   - Sediakan dukungan produk digital sebagai fitur opsional.

6. **Perhitungan HPP otomatis**
   - Sediakan fitur untuk menghitung HPP secara otomatis berdasarkan resep yang dimasukkan.
   - Gunakan DeepSeek melalui API yang tersedia, dengan mempertimbangkan ketersediaan, biaya, lisensi, dan koneksi internet.

7. **Biaya admin dan biaya nominal**
   - Untuk tip atau biaya tambahan, dukung:
     - **Tag 55 (02):** indikator biaya, misalnya biaya admin atau convenience fee.
     - **Tag 56:** nominal biaya dalam rupiah.

8. **Marketplace fee**
   - Sediakan pengaturan biaya marketplace untuk setiap platform, seperti ShopeeFood, GoFood, dan GrabFood.
   - Jika menggunakan AI atau otomatisasi untuk mengelola biaya, jelaskan sumber data dan cara perhitungannya.

9. **Logo**
   - Jika logo tersedia dan berhasil diunggah melalui fitur logo pada QRIS, gunakan logo tersebut untuk logo KS.
   - Jika tidak tersedia, gunakan logo default.

## 4. Transaksi dan pesanan

1. **Split bills**
   - Tambahkan fitur untuk membagi tagihan.

2. **Pesanan online dan take away**
   - Tampilkan data pesanan yang berhasil dibuat pada struk.
   - Jika pesanan online dipilih, sertakan nomor antrean pengantaran.
   - Sediakan dua opsi pengantaran:
     1. Diantar langsung.
     2. Mengisi nomor resi pengiriman secara opsional.
   - Sediakan pengaturan tanggal atau waktu pengantaran secara opsional, misalnya saat toko sedang ramai atau pesanan sedang banyak.
   - Sediakan pengaturan harga pengiriman secara opsional.

3. **Antrean pesanan**
   - Sediakan status pesanan: **Antrean**, **Sedang dikerjakan**, dan **Sudah diambil**.

4. **Nomor meja**
   - Sediakan kolom nomor meja sebagai fitur opsional.

5. **Piutang**
   - Sediakan pencatatan piutang sebagai fitur opsional.

## 5. Struk dan printer

Pada fitur **Bagikan Struk + QRIS**, tambahkan opsi untuk mencetak struk menggunakan printer thermal.

Sediakan pilihan ukuran kertas:

- 58 mm sebagai ukuran default.
- 80 mm.
- 112 mm.
- 37 mm.
- 44 mm.
- 57 mm.
- 100 mm.
- A4 untuk printer thermal desktop atau printer yang mendukung kertas A4.

## 6. Live mirror

1. **Live mirror laporan**
   - Sediakan tampilan khusus untuk berbagi laporan secara real time.

2. **Live mirror menu**
   - Sediakan tampilan khusus agar pelanggan dapat melihat menu dan mengetahui produk yang masih tersedia.
   - Buat tampilannya modern, halus, dan mudah dibaca.
   - Sediakan fitur unggah banner promosi di menu Pengaturan sebagai fitur opsional.
   - Tampilkan banner yang diunggah pada live mirror menu.

3. **Live mirror dapur**
   - Sediakan tampilan khusus untuk staf dapur agar kasir tidak perlu bolak-balik menyampaikan pesanan.
   - Tampilkan kartu pesanan yang berisi detail pesanan.
   - Saat pesanan masuk, tampilkan notifikasi toast atau popup.
   - Sediakan tombol **“Pesanan Sedang Dibuat”** dan **“Pesanan Selesai Dibuat”**.
   - Status default pesanan saat pertama kali masuk ke tampilan dapur adalah **“Belum Dibuat”**.
   - Setelah staf dapur memperbarui status, tampilkan notifikasi di kasir.
   - Pastikan data tersinkron antara perangkat kasir dan dapur, baik saat online maupun melalui penyimpanan lokal saat offline.
   - Rancang tampilan modern, rapi, dan nyaman digunakan.

4. **Animasi kartu pesanan**
   - Kartu pesanan dapat berpindah atau bergeser sesuai perubahan status.
   - Gunakan animasi gerak yang halus dan responsif.

## 7. Perangkat dan sinkronisasi

1. **Multi-perangkat**
   - Sediakan fitur menghubungkan beberapa perangkat yang berada pada jaringan Wi-Fi yang sama.
   - Proses pairing dapat menggunakan QR code khusus atau kode akses OTP.
   - Kode OTP berubah setiap 2 menit sebagai langkah pengamanan.
   - Sediakan fitur untuk melepas atau membatalkan pairing perangkat (unpairing).

2. **Sinkronisasi**
   - Pastikan data antarperangkat tersinkron dan terintegrasi saat online.
   - Jika koneksi internet tidak tersedia, dukung penyimpanan lokal dan sinkronisasi kembali saat perangkat online.

## 8. Chat dan notifikasi

1. **Chat langsung**
   - Sediakan fitur chat real time sebagai fitur opsional.
   - Dukung pesan teks, stiker, dan voice note.
   - Voice note dapat diputar otomatis saat online, dengan mempertimbangkan pengaturan perangkat dan kontrol pengguna.
   - Sediakan notifikasi atau popup teks mengambang sebagai pintasan untuk memudahkan komunikasi.

2. **Notifikasi toast dan popup**
   - Sediakan pengaturan untuk mengaktifkan atau menonaktifkan notifikasi push melalui mode switch.
   - Tampilkan notifikasi untuk kejadian penting, seperti pesanan masuk, pairing berhasil, dan perubahan status pesanan.
   - Untuk notifikasi tertentu, sediakan pemberitahuan suara yang menyebutkan informasi relevan, seperti detail pesanan pada tampilan staf dapur.
   - Sumber suara dapat menggunakan layanan seperti Sound of Text API atau implementasi lain yang sesuai.

## 9. Desain dan animasi

- Gunakan desain UI/UX yang modern, rapi, dan mudah digunakan.
- Terapkan animasi 3D motion yang halus pada fitur yang sesuai, termasuk perubahan status, kartu pesanan, grafik, dan interaksi antarmuka.
- Pastikan animasi tidak mengganggu keterbacaan, kinerja aplikasi, atau aksesibilitas.
- Gambar contoh yang akan diberikan dapat diubah menjadi animasi gerak yang halus sesuai arahan.
- Sediakan opsi untuk mengurangi atau menonaktifkan animasi bila diperlukan.
