# Deteksi Objek Hybrid di Scan Stok & Kasir

Scan Stok (Produk → **Scan Stok**) dan Scan Kasir (Kasir → **Scan**) memakai dua tahap supaya
ringan, hemat baterai, dan tidak membuat HP panas:

**Tahap 1 — Sensor gerakan ringan (HTML5 Canvas Frame Difference)**

- TensorFlow.js tidak dijalankan terus-menerus di setiap bingkai video.
- Canvas biasa memeriksa perubahan piksel hanya di kotak fokus scan setiap **200 ms**.
- Bila ada objek/produk baru masuk (perubahan piksel melewati ambang 4%), aplikasi menunggu
  **0,6 detik** sampai objek diam dan kamera fokus.

**Tahap 2 — Pencocokan produk sekali jalan (foto produk + TensorFlow.js / Teachable Machine)**

- Setelah objek diam, satu bingkai dari kotak fokus diambil. Produk yang punya foto dicocokkan
  lewat peta titik warna 10×10 (tanpa perlu model AI). Bila model Teachable Machine tersedia,
  model itu juga dijalankan **satu kali**.
- Kandidat hanya diambil dari produk yang fotonya paling mirip; latar kosong dan objek yang tidak
  ada di katalog ditolak.
- Bila keyakinan di atas **80% (0,8)**, produk otomatis masuk ke keranjang (Scan Kasir) atau
  menambah stok (Scan Stok).
- Setelah prediksi, AI langsung berhenti dan diberi jeda (**cooldown**) **2,5 detik** sebelum
  sensor memantau produk berikutnya.
- Barcode/QR tetap dipindai seperti biasa (tanpa model AI).

## Memasang model Teachable Machine

1. Buka https://teachablemachine.withgoogle.com → **Image Project** → latih kelas produk Anda
   (mis. `kopi susu`, `mie goreng`, `croissant`).
2. **Export Model** → pilih **TensorFlow.js** → **Download**.
3. Salin semua file hasil unduhan (`model.json`, `metadata.json`, `weights.bin`) ke folder:
   `public/models/teachable/`
4. Aktifkan **Pengaturan → Deteksi Objek (Scan Stok & Kasir)**.
5. Nama kelas model dicocokkan ke produk toko. Bila berbeda, isi kolom **Label deteksi objek**
   di form produk. Kelas bernama Background/Latar diabaikan.

URL atau path lokal model juga bisa diganti di bagian atas kode:

```ts
// src/lib/teachableModel.ts
export const TEACHABLE_MODEL_URL = '/models/teachable/model.json';
export const TEACHABLE_METADATA_URL = '/models/teachable/metadata.json';

// Atau URL penuh, misalnya:
// export const TEACHABLE_MODEL_URL =
//   'https://teachablemachine.withgoogle.com/models/XXXXXXXX/model.json';
// export const TEACHABLE_METADATA_URL =
//   'https://teachablemachine.withgoogle.com/models/XXXXXXXX/metadata.json';
```

## Mode scan

- **Auto** — barcode + sensor gerakan + foto produk / TensorFlow.js.
- **Barcode** — QR/barcode saja.
- **Objek** — sensor gerakan + foto produk / TensorFlow.js saja (tanpa barcode).

## Pengaturan & batasan

- Model berjalan di perangkat lewat TensorFlow.js (dimuat malas saat scan/pengaturan dibuka).
  Tidak ada foto yang dikirim ke server.
- Ambang keyakinan otomatis tetap 80% (`AUTO_ADD_CONFIDENCE` di `src/lib/teachableModel.ts`).
- Kamera membutuhkan HTTPS/localhost dan izin browser.
- Model AI harus dilatih untuk produk toko masing-masing; tidak ada model bawaan. Tanpa model AI,
  produk tetap bisa dikenali selama punya foto di data produk.

## Kode terkait

- `src/lib/motionGate.ts` — sensor gerakan Canvas Frame Difference + ambil bingkai kotak fokus.
- `src/lib/teachableModel.ts` — URL model, pemuatan TensorFlow.js, prediksi single-shot,
  dan konstanta 80% / 0,6 detik / 2,5 detik.
- `src/lib/detectMatch.ts` — pencocokan nama kelas model ke produk.
- `src/components/DetectionPanel.tsx` — panel status model, pengaturan, dan uji gambar.
- `src/components/ScanModal.tsx` — alur scan hybrid, barcode, dan scan dari gambar.
- `public/models/teachable/` — tempat file model Teachable Machine.
