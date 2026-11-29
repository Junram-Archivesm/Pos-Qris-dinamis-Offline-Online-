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

## Catatan

Runtime deteksi objek `public/ort/ort-wasm-simd-threaded.wasm` (14,2 MB) tidak
ikut diunggah lewat API karena melewati batas ukuran. Mesin deteksi tetap jalan:
`src/lib/detect.ts` mencari runtime di cache, lalu `/ort`, lalu CDN jsDelivr.
Untuk deteksi saat offline, salin file itu ke `public/ort/`.
