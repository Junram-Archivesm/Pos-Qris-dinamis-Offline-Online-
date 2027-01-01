# Code Review — Kumpulan Source Code Kasir Pro Gen Z

Arsip ini dibuat dari riwayat Git lokal sampai 28 Desember 2026.

- **Total file ZIP**: 73
- **Snapshot per commit**: 69 ZIP, urut dari commit pertama sampai `8e73a24`.
- **Snapshot kondisi terbaru**: 4 ZIP (`070` sampai `073`), yaitu `070-kondisi-terbaru-setelah-perbaikan-navbar-desktop-2026-12-21.zip` (commit `000b6f8`, `309c545`, `b20edd2`, `d2bf3ef`), `071-kondisi-terbaru-ai-chatbot-kalkulator-fast-qris-assistive-touch-bloom-2026-12-24.zip` (commit `dc78da5`), `072-tambah-mode-usaha-grafik-3d-gsap-watermark-struk-dan-penyempurnaan-fitur-kasir-2026-12-25-4df7da6.zip` (commit `4df7da6`), dan `073-pembukuan-3d-ekspor-pdf-suara-gesture-scan-dan-tampilan-grid-list-kasir-2026-12-28-0bf3483.zip` (commit `0bf3483`).
- **Isi tiap ZIP**: folder `source/` berisi kode sumber, konfigurasi, server, skrip, dan dokumen yang dilacak Git; file `CODE_REVIEW.md` berisi ringkasan review otomatis commit tersebut.
- **Dikecualikan**: `node_modules/`, `dist/`, `data/`, `shots/`, `.env.local`, `public/ort/` (runtime ONNX), `demo/`, dan gambar besar `image_to_motion.png`.

## Catatan review

Review di sini adalah ringkasan otomatis dari metadata commit, statistik diff, dan daftar file berubah. Ini bukan penilaian manual baris per baris. Untuk memeriksa satu versi, ekstrak ZIP lalu jalankan `npm install` dan `npm run build` di folder `source/`.

Snapshot terbaru di ZIP 070 memuat perbaikan fullscreen/Mirror, indikator baterai & jaringan saat layar penuh, migrasi riwayat pelunasan piutang data lama, beep scan, ikon tab Lainnya, validasi tanggal Keuangan, format timestamp aman untuk Log Aktivitas/Backend/PDF shift, normalisasi data rental dan transaksi lama, ErrorBoundary global, serta perbaikan navigasi desktop: browser desktop (termasuk jendela sempit atau mode situs desktop) selalu memakai sidebar, bukan bar bawah. `npx tsc --noEmit` dan `npm run build` lulus; perilaku sidebar di preview sudah diperiksa pada lebar desktop dan 980px.

## Daftar ZIP (urut dari awal ke terbaru)

| No | Commit | Tanggal | Judul | File | Baris | File ZIP |
|---:|---|---|---|---:|---|---|
| 001 | `17c80fd` | 2026-11-15 | Proyek cloud awal | 0 | +0 / -0 | `001-proyek-cloud-awal-2026-11-15-17c80fd.zip` |
| 002 | `17afa8f` | 2026-11-15 | Impor berkas proyek cloud | 0 | +0 / -0 | `002-impor-berkas-proyek-cloud-2026-11-15-17afa8f.zip` |
| 003 | `2f590c2` | 2026-11-29 | Commit pertama | 113 | +35662 / -0 | `003-commit-pertama-2026-11-29-2f590c2.zip` |
| 004 | `cd219fe` | 2026-11-29 | Commit pertama | 1 | +1 / -0 | `004-commit-pertama-2026-11-29-cd219fe.zip` |
| 005 | `87b25d6` | 2026-11-29 | Commit pertama | 1 | +1 / -0 | `005-commit-pertama-2026-11-29-87b25d6.zip` |
| 006 | `7f613b1` | 2026-11-29 | Tambah medali peringkat di setiap daftar produk terlaris | 6 | +61 / -8 | `006-tambah-medali-peringkat-di-setiap-daftar-produk-terlaris-2026-11-29-7f613b1.zip` |
| 007 | `2f6c2b7` | 2026-11-29 | Jaga bundel deploy tetap kecil dan perbaiki hosting statis | 6 | +142 / -17 | `007-jaga-bundel-deploy-tetap-kecil-dan-perbaiki-hosting-statis-2026-11-29-2f6c2b7.zip` |
| 008 | `207dae4` | 2026-11-29 | Tampilkan nominal QRIS split bill di mirror pelanggan | 4 | +36 / -5 | `008-tampilkan-nominal-qris-split-bill-di-mirror-pelanggan-2026-11-29-207dae4.zip` |
| 009 | `df2e50b` | 2026-11-30 | Tambah README proyek dan aturan abaikan | 1 | +27 / -0 | `009-tambah-readme-proyek-dan-aturan-abaikan-2026-11-30-df2e50b.zip` |
| 010 | `876d9ef` | 2026-11-30 | Tambah README proyek dan aturan abaikan | 1 | +16 / -0 | `010-tambah-readme-proyek-dan-aturan-abaikan-2026-11-30-876d9ef.zip` |
| 011 | `9fa3661` | 2026-11-30 | Tambah konfigurasi build dan titik masuk aplikasi | 5 | +113 / -0 | `011-tambah-konfigurasi-build-dan-titik-masuk-aplikasi-2026-11-30-9fa3661.zip` |
| 012 | `c5f7b67` | 2026-11-30 | Tambah tata letak shell, tipe bersama, dan skrip pembersih build | 2 | +310 / -0 | `012-tambah-tata-letak-shell-tipe-bersama-dan-skrip-pembersih-build-2026-11-30-c5f7b67.zip` |
| 013 | `8e1de27` | 2026-11-30 | Tambah kanal mirror, format, routing hash, dan helper PIN | 4 | +435 / -0 | `013-tambah-kanal-mirror-format-routing-hash-dan-helper-pin-2026-11-30-8e1de27.zip` |
| 014 | `9601e83` | 2026-11-29 | Gabungkan branch remote 'origin/main' | 0 | +0 / -0 | `014-gabungkan-branch-remote-origin-main-2026-11-29-9601e83.zip` |
| 015 | `2c2f41c` | 2026-12-01 | Tambah sumber aplikasi lengkap, halaman, server, dan aset gambar | 3 | +12 / -2 | `015-tambah-sumber-aplikasi-lengkap-halaman-server-dan-aset-gambar-2026-12-01-2c2f41c.zip` |
| 016 | `3a95f7e` | 2026-12-01 | Tambah shell aplikasi dan store global | 1 | +395 / -0 | `016-tambah-shell-aplikasi-dan-store-global-2026-12-01-3a95f7e.zip` |
| 017 | `fafd96d` | 2026-12-01 | Tambah penyedia store global untuk status aplikasi offline | 1 | +348 / -0 | `017-tambah-penyedia-store-global-untuk-status-aplikasi-offline-2026-12-01-fafd96d.zip` |
| 018 | `434440d` | 2026-12-01 | Lengkapi penyedia store global | 1 | +393 / -0 | `018-lengkapi-penyedia-store-global-2026-12-01-434440d.zip` |
| 019 | `8f88247` | 2026-12-01 | Suarakan setiap notifikasi penting, pembayaran, dan ringkasan halaman | 6 | +118 / -4 | `019-suarakan-setiap-notifikasi-penting-pembayaran-dan-ringkasan-halaman-2026-12-01-8f88247.zip` |
| 020 | `7391055` | 2026-12-01 | Jaga tata letak kasir tetap nyaman di ponsel dan tablet kecil | 1 | +228 / -0 | `020-jaga-tata-letak-kasir-tetap-nyaman-di-ponsel-dan-tablet-kecil-2026-12-01-7391055.zip` |
| 021 | `83d4a7a` | 2026-12-01 | Cetak logo toko yang diunggah di struk dan gambar bagikan | 2 | +92 / -8 | `021-cetak-logo-toko-yang-diunggah-di-struk-dan-gambar-bagikan-2026-12-01-83d4a7a.zip` |
| 022 | `d81c982` | 2026-12-01 | Beri template bermerek pada PDF laporan dengan logo, warna, dan kartu KPI | 2 | +453 / -164 | `022-beri-template-bermerek-pada-pdf-laporan-dengan-logo-warna-dan-kartu-kpi-2026-12-01-d81c982.zip` |
| 023 | `40f09b7` | 2026-12-01 | Tambah gradasi kaca yang bisa diatur di pengaturan tampilan | 5 | +248 / -4 | `023-tambah-gradasi-kaca-yang-bisa-diatur-di-pengaturan-tampilan-2026-12-01-40f09b7.zip` |
| 024 | `048585f` | 2026-12-01 | Pisahkan tip dari nominal QRIS saat tag tip aktif | 4 | +69 / -3 | `024-pisahkan-tip-dari-nominal-qris-saat-tag-tip-aktif-2026-12-01-048585f.zip` |
| 025 | `2acafa6` | 2026-12-01 | Tambah aksi siap diambil kasir di papan dapur | 2 | +43 / -11 | `025-tambah-aksi-siap-diambil-kasir-di-papan-dapur-2026-12-01-2acafa6.zip` |
| 026 | `683b4ed` | 2026-12-01 | Deteksi dan izinkan alamat LAN manual untuk pairing multi-perangkat | 5 | +305 / -4 | `026-deteksi-dan-izinkan-alamat-lan-manual-untuk-pairing-multi-perangkat-2026-12-01-683b4ed.zip` |
| 027 | `940bea7` | 2026-12-01 | Tambah catatan pelanggan opsional di alur pembayaran kasir | 2 | +17 / -0 | `027-tambah-catatan-pelanggan-opsional-di-alur-pembayaran-kasir-2026-12-01-940bea7.zip` |
| 028 | `d7fdfaf` | 2026-12-01 | Tambah kartu stempel pelanggan yang bisa dicetak dengan pemindaian QR dan QR kedua di struk | 11 | +1347 / -4 | `028-tambah-kartu-stempel-pelanggan-yang-bisa-dicetak-dengan-pemindaian-qr-dan-qr-kedua-di-struk-2026-12-01-d7fdfaf.zip` |
| 029 | `d9bf03b` | 2026-12-01 | Tambah tanggal kedaluwarsa produk opsional dengan pengingat dan ringkasan shift | 8 | +398 / -1 | `029-tambah-tanggal-kedaluwarsa-produk-opsional-dengan-pengingat-dan-ringkasan-shift-2026-12-01-d9bf03b.zip` |
| 030 | `2d122bb` | 2026-12-02 | Tambah pintasan AssistiveTouch opsional dan gaya struk yang bisa diatur | 10 | +872 / -34 | `030-tambah-pintasan-assistivetouch-opsional-dan-gaya-struk-yang-bisa-diatur-2026-12-02-2d122bb.zip` |
| 031 | `4d45670` | 2026-12-02 | Perbaiki grid shell mode gelap yang menimpa tata letak satu kolom ponsel | 1 | +27 / -1 | `031-perbaiki-grid-shell-mode-gelap-yang-menimpa-tata-letak-satu-kolom-ponsel-2026-12-02-4d45670.zip` |
| 032 | `956f7c9` | 2026-12-02 | Batasi pengambilan kasir setelah tahap siap dapur | 7 | +102 / -41 | `032-batasi-pengambilan-kasir-setelah-tahap-siap-dapur-2026-12-02-956f7c9.zip` |
| 033 | `b09c7f9` | 2026-12-02 | Tambah panel analitik langsung di halaman laporan | 5 | +1764 / -0 | `033-tambah-panel-analitik-langsung-di-halaman-laporan-2026-12-02-b09c7f9.zip` |
| 034 | `bb710df` | 2026-12-02 | Tambah panel WhatsApp dengan chat, penjadwal, dan kirim massal | 5 | +1239 / -4 | `034-tambah-panel-whatsapp-dengan-chat-penjadwal-dan-kirim-massal-2026-12-02-bb710df.zip` |
| 035 | `ad23c1d` | 2026-12-03 | Beri peringatan sebelum login WhatsApp Web bahwa fitur 1-3 dibuat komunitas | 2 | +44 / -1 | `035-beri-peringatan-sebelum-login-whatsapp-web-bahwa-fitur-1-3-dibuat-komunitas-2026-12-03-ad23c1d.zip` |
| 036 | `70a7722` | 2026-12-03 | Ekspor detail dasbor ke spreadsheet dengan desain dan PDF modern | 2 | +1524 / -4 | `036-ekspor-detail-dasbor-ke-spreadsheet-dengan-desain-dan-pdf-modern-2026-12-03-70a7722.zip` |
| 037 | `cac5651` | 2026-12-03 | Gulir menu sidebar secara terpisah agar item tidak saling bertumpuk | 2 | +121 / -35 | `037-gulir-menu-sidebar-secara-terpisah-agar-item-tidak-saling-bertumpuk-2026-12-03-cac5651.zip` |
| 038 | `942b7e4` | 2026-12-03 | Buat tombol PIN bulat, tampilkan isi bundel ke pelanggan, dan tambah CSV massal + jeda | 11 | +253 / -33 | `038-buat-tombol-pin-bulat-tampilkan-isi-bundel-ke-pelanggan-dan-tambah-csv-massal-jeda-2026-12-03-942b7e4.zip` |
| 039 | `ed3f35a` | 2026-12-03 | Tambah jadwal gaji dengan pengingat animasi dan pembatas biaya RB | 6 | +703 / -2 | `039-tambah-jadwal-gaji-dengan-pengingat-animasi-dan-pembatas-biaya-rb-2026-12-03-ed3f35a.zip` |
| 040 | `08c050e` | 2026-12-03 | Tambah cadangan Google Drive dan Sheets opsional via GIS dan Drive REST v3 | 9 | +1069 / -0 | `040-tambah-cadangan-google-drive-dan-sheets-opsional-via-gis-dan-drive-rest-v3-2026-12-03-08c050e.zip` |
| 041 | `f3f4b1d` | 2026-12-03 | Tambah unggah gambar latar kaca dan ubah sidebar menjadi kapsul | 6 | +226 / -14 | `041-tambah-unggah-gambar-latar-kaca-dan-ubah-sidebar-menjadi-kapsul-2026-12-03-f3f4b1d.zip` |
| 042 | `386cb65` | 2026-12-04 | Tambah lampiran catatan dan cetak logo toko sebagai watermark di ekspor dasbor | 7 | +587 / -18 | `042-tambah-lampiran-catatan-dan-cetak-logo-toko-sebagai-watermark-di-ekspor-dasbor-2026-12-04-386cb65.zip` |
| 043 | `447bf8b` | 2026-12-05 | Tambah kirim otomatis WhatsApp, ekspor grafik bertema, carousel banner, dan branding Gen Z | 21 | +1208 / -192 | `043-tambah-kirim-otomatis-whatsapp-ekspor-grafik-bertema-carousel-banner-dan-branding-gen-z-2026-12-05-447bf8b.zip` |
| 044 | `00affb2` | 2026-12-05 | Gabungkan riwayat scaffold remote ke main | 0 | +0 / -0 | `044-gabungkan-riwayat-scaffold-remote-ke-main-2026-12-05-00affb2.zip` |
| 045 | `5e7eeba` | 2026-12-06 | Tambah grafik analitik, pemuatan bertahap, dan polesan onboarding | 28 | +3751 / -110 | `045-tambah-grafik-analitik-pemuatan-bertahap-dan-polesan-onboarding-2026-12-06-5e7eeba.zip` |
| 046 | `ea4d888` | 2026-12-06 | Tambah poin loyalitas member dan guncangkan kartu PIN saat PIN salah | 9 | +500 / -9 | `046-tambah-poin-loyalitas-member-dan-guncangkan-kartu-pin-saat-pin-salah-2026-12-06-ea4d888.zip` |
| 047 | `95be009` | 2026-12-07 | Tambah pemindaian kartu QR langsung dan pembaruan stempel WhatsApp, sesuaikan latar kaca, dan jaga QRIS tetap biru | 10 | +413 / -19 | `047-tambah-pemindaian-kartu-qr-langsung-dan-pembaruan-stempel-whatsapp-sesuaikan-latar-kaca-dan-jaga-qris-tetap-biru-2026-12-07-95be009.zip` |
| 048 | `6ec2167` | 2026-12-07 | Tambah pembayaran transfer bank, PWA yang bisa dipasang dengan notifikasi push, dan perbaiki tombol mirror pelanggan | 32 | +6787 / -1441 | `048-tambah-pembayaran-transfer-bank-pwa-yang-bisa-dipasang-dengan-notifikasi-push-dan-perbaiki-tombol-mirror-pelanggan-2026-12-07-6ec2167.zip` |
| 049 | `b1ae61f` | 2026-12-07 | Pertahankan warna kartu stempel, struk thermal, dan label harga saat dicetak | 3 | +28 / -5 | `049-pertahankan-warna-kartu-stempel-struk-thermal-dan-label-harga-saat-dicetak-2026-12-07-b1ae61f.zip` |
| 050 | `979f5a8` | 2026-12-07 | Tambah unduhan PNG kartu stempel | 2 | +202 / -0 | `050-tambah-unduhan-png-kartu-stempel-2026-12-07-979f5a8.zip` |
| 051 | `a661abd` | 2026-12-11 | Tambah kalkulator HPP dengan AI, grafik penjualan radial, dan pemindaian stok inframerah | 21 | +3192 / -57 | `051-tambah-kalkulator-hpp-dengan-ai-grafik-penjualan-radial-dan-pemindaian-stok-inframerah-2026-12-11-a661abd.zip` |
| 052 | `1b71ab8` | 2026-12-12 | Perbarui service worker untuk menyegarkan cache dan memuat versi terbaru otomatis | 3 | +77 / -0 | `052-perbarui-service-worker-untuk-menyegarkan-cache-dan-memuat-versi-terbaru-otomatis-2026-12-12-1b71ab8.zip` |
| 053 | `57b9d45` | 2026-12-12 | Tambah dasbor metode pembayaran, berbagi kartu voucher, dan reservasi voucher sampai pembayaran | 10 | +899 / -42 | `053-tambah-dasbor-metode-pembayaran-berbagi-kartu-voucher-dan-reservasi-voucher-sampai-pembayaran-2026-12-12-57b9d45.zip` |
| 054 | `5dc7ac4` | 2026-12-13 | Tambah deteksi objek AI dengan DeepSeek dan cadangan AI peramban, ekspor dasbor, dan pembaruan mirror | 19 | +1478 / -136 | `054-tambah-deteksi-objek-ai-dengan-deepseek-dan-cadangan-ai-peramban-ekspor-dasbor-dan-pembaruan-mirror-2026-12-13-5dc7ac4.zip` |
| 055 | `4274994` | 2026-12-13 | Ubah diagram setengah lingkaran mingguan menjadi bilah progres radial bersegmen | 2 | +72 / -67 | `055-ubah-diagram-setengah-lingkaran-mingguan-menjadi-bilah-progres-radial-bersegmen-2026-12-13-4274994.zip` |
| 056 | `12e21b1` | 2026-12-14 | Tambah log aktivitas dengan IP, rekap shift, pemindaian barcode lebih rapat dengan senter, dan aturan berbagi tagihan belum lunas | 20 | +1449 / -141 | `056-tambah-log-aktivitas-dengan-ip-rekap-shift-pemindaian-barcode-lebih-rapat-dengan-senter-dan-aturan-berbagi-tagihan-belum-lunas-2026-12-14-12e21b1.zip` |
| 057 | `270d2a6` | 2026-12-15 | Tambah hashing login aman, perbaikan grafik mingguan/spline, grafik shift, barcode label per item, input resep AI, pembersihan mirror, dan filter log aktivitas | 22 | +791 / -269 | `057-tambah-hashing-login-aman-perbaikan-grafik-mingguan-spline-grafik-shift-barcode-label-per-item-input-resep-ai-pembersihan-mirror-dan-filter-log-aktivitas-2026-12-15-270d2a6.zip` |
| 058 | `7c40776` | 2026-12-15 | Tambah fitur idea hub, cadangan resep offline, QR struk pintar, bukti foto laci, maskot mirror, dan selalu tampilkan semua metode bayar di tutup shift | 15 | +2247 / -14 | `058-tambah-fitur-idea-hub-cadangan-resep-offline-qr-struk-pintar-bukti-foto-laci-maskot-mirror-dan-selalu-tampilkan-semua-metode-bayar-di-tutup-shift-2026-12-15-7c40776.zip` |
| 059 | `2b97fd4` | 2026-12-16 | Hapus fitur idea hub yang dibatalkan dan kode terkaitnya | 8 | +10 / -1153 | `059-hapus-fitur-idea-hub-yang-dibatalkan-dan-kode-terkaitnya-2026-12-16-2b97fd4.zip` |
| 060 | `600d58c` | 2026-12-16 | Pindahkan fitur idea hub ke halaman yang sesuai dan hapus menu Ide Fitur | 8 | +397 / -512 | `060-pindahkan-fitur-idea-hub-ke-halaman-yang-sesuai-dan-hapus-menu-ide-fitur-2026-12-16-600d58c.zip` |
| 061 | `319a2ae` | 2026-12-16 | Hapus label dan gaya Ide Fitur yang tersisa | 2 | +5 / -19 | `061-hapus-label-dan-gaya-ide-fitur-yang-tersisa-2026-12-16-319a2ae.zip` |
| 062 | `3595272` | 2026-12-17 | Samakan gauge mingguan dengan warna harian bersegmen dan terapkan template struk ke gambar bagikan | 4 | +140 / -93 | `062-samakan-gauge-mingguan-dengan-warna-harian-bersegmen-dan-terapkan-template-struk-ke-gambar-bagikan-2026-12-17-3595272.zip` |
| 063 | `7a5ff60` | 2026-12-17 | Tampilkan gauge mingguan sebagai tick radial dengan isian warna per hari | 2 | +68 / -64 | `063-tampilkan-gauge-mingguan-sebagai-tick-radial-dengan-isian-warna-per-hari-2026-12-17-7a5ff60.zip` |
| 064 | `23b9ffc` | 2026-12-17 | Keluarkan pesanan hanya digital dari antrean dapur dan beri label pada item digital | 7 | +126 / -11 | `064-keluarkan-pesanan-hanya-digital-dari-antrean-dapur-dan-beri-label-pada-item-digital-2026-12-17-23b9ffc.zip` |
| 065 | `4ddf90d` | 2026-12-17 | Atur otomatis jenis pesanan ke online untuk pesanan hanya digital | 5 | +51 / -10 | `065-atur-otomatis-jenis-pesanan-ke-online-untuk-pesanan-hanya-digital-2026-12-17-4ddf90d.zip` |
| 066 | `8c89763` | 2026-12-17 | Tambah pengingat utang WhatsApp di piutang dan perbarui petunjuk tagihan bayar nanti | 6 | +160 / -4 | `066-tambah-pengingat-utang-whatsapp-di-piutang-dan-perbarui-petunjuk-tagihan-bayar-nanti-2026-12-17-8c89763.zip` |
| 067 | `00ce2c9` | 2026-12-17 | Tambah nomor WhatsApp pelanggan dan template pengingat di tagihan bayar nanti dan piutang | 5 | +204 / -13 | `067-tambah-nomor-whatsapp-pelanggan-dan-template-pengingat-di-tagihan-bayar-nanti-dan-piutang-2026-12-17-00ce2c9.zip` |
| 068 | `45832a2` | 2026-12-18 | Tambah navigasi bawah ponsel dan keluarkan produk digital dari stok menipis | 4 | +707 / -2 | `068-tambah-navigasi-bawah-ponsel-dan-keluarkan-produk-digital-dari-stok-menipis-2026-12-18-45832a2.zip` |
| 069 | `8e73a24` | 2026-12-18 | Perbaiki klik sheet ponsel, kontras liquid gelap, dan tambah layar penuh saat sentuh | 4 | +64 / -2 | `069-perbaiki-klik-sheet-ponsel-kontras-liquid-gelap-dan-tambah-layar-penuh-saat-sentuh-2026-12-18-8e73a24.zip` |
| 070 | hingga `d2bf3ef` | 2026-12-21 | Kondisi terbaru setelah perbaikan crash dan navigasi desktop | 178 | - | `070-kondisi-terbaru-setelah-perbaikan-navbar-desktop-2026-12-21.zip` |
| 071 | hingga `dc78da5` | 2026-12-24 | Kondisi terbaru AI Chatbot, kalkulator fast QRIS, dan bloom AssistiveTouch | - | - | `071-kondisi-terbaru-ai-chatbot-kalkulator-fast-qris-assistive-touch-bloom-2026-12-24.zip` |
| 072 | `4df7da6` | 2026-12-25 | Tambah mode usaha, grafik 3D GSAP, watermark struk, dan penyempurnaan fitur kasir | - | - | `072-tambah-mode-usaha-grafik-3d-gsap-watermark-struk-dan-penyempurnaan-fitur-kasir-2026-12-25-4df7da6.zip` |
| 073 | `0bf3483` | 2026-12-28 | Pembukuan 3D dengan ekspor PDF dan suara, gesture scan, serta tampilan Grid/List kasir | - | - | `073-pembukuan-3d-ekspor-pdf-suara-gesture-scan-dan-tampilan-grid-list-kasir-2026-12-28-0bf3483.zip` |
| 074 | `7cbe551` | 2026-12-30 | Tambah fitur Tahun Baru, maskot baru, watermark berulang, label marketplace, perbaikan chart Pembukuan, dan kunci input PIN | 42 | +2356 / -215 | `074-tambah-tahun-baru-maskot-baru-watermark-berulang-label-marketplace-perbaikan-chart-dan-kunci-pin-2026-12-30-7cbe551.zip` |
| 075 | `22484b8` | 2026-12-31 | Perbaiki potong maskot, watermark kalkulator fast, stempel LUNAS, suara notifikasi, AssistiveTouch, animasi sobek kupon, dan kalibrasi titik produk | 19 | +1610 / -68 | `075-perbaiki-potong-maskot-watermark-kalkulator-fast-stempel-lunas-suara-notifikasi-assistivetouch-animasi-sobek-kupon-dan-kalibrasi-titik-produk-2026-12-31-22484b8.zip` |
| 076 | `b7d080a` | 2026-12-31 | Perbaiki suara notifikasi agar tidak tumpang tindih dan lebih jernih | 1 | +135 / -46 | `076-perbaiki-suara-notifikasi-agar-tidak-tumpang-tindih-dan-lebih-jernih-2026-12-31-b7d080a.zip` |
| 077 | `5bff2c7` | 2027-01-01 | Tambah Face ID, perbaiki pindai objek dan kamera, watermark struk berwarna, lompatan grafik 3D, serta animasi Tahun Baru | 31 | +2366 / -3076 | `077-tambah-face-id-perbaiki-scan-objek-dan-kamera-watermark-struk-berwarna-lompatan-grafik-3d-serta-animasi-tahun-baru-2027-01-01-5bff2c7.zip` |
