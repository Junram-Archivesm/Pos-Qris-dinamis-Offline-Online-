# Pos-Qris-dinamis-Offline-Online-

Aplikasi kasir (POS) offline-first untuk warung/UMKM: QRIS dinamis, split bill,
stok, laporan, printer thermal Bluetooth, dan sinkronisasi LAN saat online.

Dibangun dengan Vite + React + TypeScript, dengan `server.mjs` sebagai backend
LAN/sinkronisasi opsional.

## Menjalankan

```bash
git clone https://github.com/Junram-Archivesm/Pos-Qris-dinamis-Offline-Online-.git
cd Pos-Qris-dinamis-Offline-Online-
npm install
npm run dev        # aplikasi kasir (Vite)
npm run lan        # backend LAN/sinkronisasi (server.mjs)
```

Build produksi: `npm run build`, lalu `npm run lan:build` untuk menyajikan
hasil build bersama backend.

## Demo

Tangkapan layar fitur analitik dan ekspor dashboard:

| | |
|---|---|
| **Dashboard Analitik**<br>![Dashboard analitik](demo/analitik-dashboard.png) | **Analitik Kategori**<br>![Analitik kategori](demo/analitik-kategori.png) |
| **Analitik Mingguan**<br>![Analitik mingguan](demo/analitik-mingguan.png) | **Analitik Perbandingan**<br>![Analitik perbandingan](demo/analitik-perbandingan.png) |
| **Analitik Prediksi**<br>![Analitik prediksi](demo/analitik-prediksi.png) | **Dashboard PDF — Halaman 1**<br>![Dashboard PDF halaman 1](demo/dashboard-pdf-p1.png) |
| **Dashboard PDF — Halaman 2**<br>![Dashboard PDF halaman 2](demo/dashboard-pdf-p2.png) | |

## Notifikasi suara

Setiap notifikasi penting dibacakan, bukan hanya tampil sebagai toast/push:

- pembayaran tunai berhasil (nominal + kembalian), QRIS berhasil, dan split bill
  (jumlah bagian + total);
- pesanan baru dan perubahan status pesanan (antrean, dapur, selesai);
- piutang, pelunasan, pairing perangkat LAN, bagikan/cetak struk, dan laporan PDF;
- ucapan apresiasi saat tutup kasir;
- ringkasan tiap halaman saat dibuka, misalnya Laporan menyebut jumlah transaksi
  hari ini, omzet, dan laba kotor.

Suara diatur di **Pengaturan → Suara & Animasi**: aktif/nonaktif dan sumber suara
(Sound of Text API atau suara browser yang bisa dipakai offline).

## Alamat Wi-Fi untuk multi-perangkat

Menu **Multi-Perangkat** menampilkan QR pairing yang harus dipindai dari HP di
Wi-Fi yang sama. Bila aplikasi dibuka lewat `localhost`/`127.0.0.1`, alamat pada
QR otomatis diganti IP LAN supaya bisa diakses perangkat lain. Sumber alamat
dicoba berurutan: alamat dari server lokal (`/api/info`), IP manual yang
disimpan di perangkat, lalu deteksi otomatis lewat WebRTC. Jika deteksi gagal
(umum di browser yang menyamarkan IP), isi IP manual di panel tersebut — cek
dengan `ipconfig` (Windows) atau `ip addr` (macOS/Linux).

Pendekatan ini mengacu pada [localhost-qr](https://github.com/nikhildaiya/localhost-qr):
konversi alamat loopback ke IP LAN, deteksi WebRTC, dan opsi IP manual.

## Kartu stempel pelanggan

Fitur opsional dari layar **Kasir → Kartu stempel**. Kasir membuat kartu dengan
nama, nomor telepon, dan tanggal kadaluarsa, lalu mencetak/membagikan kartu
berisi QR (`#stamp=STP-XXXXXX`). Saat pelanggan kembali, kasir memindai QR kartu
(kamera atau unggah gambar) atau mengetik tokennya untuk menambah satu stempel;
setiap stempel dianimasikan "dicap" ke kartu. Kartu yang penuh bisa ditukar
hadiah (stempel direset dan jumlah penukaran dicatat).

- Judul kartu, target stempel, hadiah, masa berlaku, dua warna gradien, dan
  syarat singkat bisa dikustom langsung dari panel kartu stempel.
- Kartu bisa dicetak, QR-nya diunduh sebagai PNG, atau dibagikan lewat tautan.
- Data kartu tersimpan di perangkat (offline) dan ikut tersinkron ke perangkat
  yang terpairing lewat menu Multi-Perangkat.
- Saat kartu sedang aktif, struk mencetak **dua QR**: QRIS dan QR kartu stempel
  berisi jumlah stempel terkini (mis. `10/10` beserta nama hadiah).

## Catatan

Runtime deteksi objek `public/ort/ort-wasm-simd-threaded.wasm` (14,2 MB) tidak
ikut diunggah lewat API karena melewati batas ukuran. Mesin deteksi tetap jalan:
`src/lib/detect.ts` mencari runtime di cache, lalu `/ort`, lalu CDN jsDelivr.
Untuk deteksi saat offline, salin file itu ke `public/ort/`.
