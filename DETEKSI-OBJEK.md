# Deteksi Objek di Scan Stok & Kasir

Fitur scan (Kasir → **Scan**, Produk → **Scan Stok**) kini bisa mengenali **objek produk** sekaligus
**barcode/QR**. Deteksi berjalan sepenuhnya di perangkat memakai ONNX Runtime Web — tidak ada API key,
tidak ada foto yang dikirim ke server, dan tetap bekerja offline setelah model tersimpan.

Referensi model: [RF-DETR](https://github.com/roboflow/rf-detr) dan
[RT-DETR](https://github.com/lyuwenyu/RT-DETR).

## Dua mesin deteksi

Buka **Pengaturan → Deteksi Objek → Mesin deteksi** lalu pilih salah satu:

| Mesin | Perlu file model | Perlu internet | Perlu kunci API |
| --- | --- | --- | --- |
| **AI DeepSeek** | Tidak | Ya | Ya (`deepseek-flash`) |
| **Model ONNX** | Ya (.onnx) | Hanya saat pemuatan pertama | Tidak |

Mode AI mengirim bingkai kamera (JPEG ±640 px, kualitas 70%) ke API DeepSeek tiap 2–15 detik
(default 4 detik) dan menampilkan nama produk, keyakinan, serta kotak perkiraan. Nama produk
kemudian dicocokkan ke produk toko seperti hasil model ONNX. Interval bisa diatur karena panggilan
AI butuh waktu dan biaya token.

Isi kunci API di blok **Kunci API AI**. Kunci disimpan di perangkat saja (localStorage), tidak ikut
file cadangan, dan dipakai juga oleh fitur HPP AI. Hanya model `deepseek-flash` yang menerima gambar;
`deepseek-v4-pro` tidak.

## Cara pakai

1. Pilih mesin **AI DeepSeek** (tanpa model) atau latih model deteksi sendiri dengan kelas produk Anda
   (mis. `kopi susu`, `mie goreng`, `croissant`).
2. Ekspor model ke ONNX (lihat bagian ekspor di bawah).
3. Buka **Pengaturan → Deteksi Objek**, unggah file `.onnx`, isi label kelas **satu per baris sesuai
   urutan kelas model**, lalu aktifkan deteksi.
4. (Opsional) Cocokkan label kelas ke produk lewat kolom **Label deteksi objek** di form produk bila
   nama kelas model berbeda dari nama produk. Contoh: label model `cup coffee` → produk “Kopi Susu
   Senja”.
5. Buka scan dari Kasir atau Produk. Mode **Auto** memindai barcode dan objek bersamaan; mode **Objek**
   hanya deteksi objek; mode **Barcode** hanya barcode/QR.
6. Kandidat objek muncul sebagai kartu dengan tingkat keyakinan. Tekan **Tambah** untuk memasukkannya
   ke keranjang atau menambah stok. Kandidat tidak ditambahkan otomatis agar salah deteksi tidak
   mengubah transaksi/stok.
7. Tanpa kamera (atau untuk menguji model), gunakan **Deteksi dari gambar** di modal scan maupun
   **Uji dengan gambar** di Pengaturan.

## Format model yang didukung

### RF-DETR (Roboflow)

Ekspor resmi:

```python
from rfdetr import RFDETRSmall

model = RFDETRSmall()          # atau checkpoint hasil fine-tune
model.export(format="onnx")    # menghasilkan output/inference_model.onnx
```

Yang diharapkan aplikasi:

- Input `input` dengan bentuk `[1, 3, H, W]` (H/W dibaca dari model; model dinamis memakai 560).
- Normalisasi **ImageNet** (mean `0.485, 0.456, 0.406`; std `0.229, 0.224, 0.225`).
- Output dicocokkan **berdasarkan nama**, bukan bentuk:
  - `dets` — `pred_boxes`, cxcywh ternormalisasi.
  - `labels` — `pred_logits` mentah (aplikasi menerapkan sigmoid per kelas).
- RF-DETR menyediakan `num_classes + 1` slot logit. Untuk dataset custom/Roboflow dengan ID kelas
  kontigu, slot terakhir adalah background — ini default aplikasi (“Slot background logit: Terakhir”).
  Untuk checkpoint COCO sparse resmi, pilih “Tanpa”; untuk checkpoint legacy background-first, pilih
  “Pertama”.

### RT-DETR (lyuwenyu)

Gunakan skrip ekspor di `rtdetr_pytorch/tools/export_onnx.py`. Ekspor standar menghasilkan:

- Input `images` `[1, 3, 640, 640]` dan `orig_target_sizes` `[1, 2]` (lebar, tinggi).
- Output `labels` (id kelas), `boxes` (xyxy piksel), `scores` (skor teraktivasi).
- Preprocessing 0–1 **tanpa mean/std** → pilih normalisasi “0–1 tanpa mean/std (RT-DETR)”.

Aplikasi juga menerima varian RT-DETR yang mengembalikan skor per kelas (`scores` berbentuk
`[1, Q, C]`) dan box ternormalisasi, selama nama output tetap `labels`/`boxes`/`scores`.

### Model lain

Selama input utamanya gambar `[1,3,H,W]` dan outputnya cocok dengan pola di atas, model DETR lain
kemungkinan bisa dipakai. Model YOLO dengan output gabungan `[1,Q,4+C]` juga didukung sebagai fallback.
Nama input gambar yang dikenali: `input`, `image`, `images`, `image_tensor`; input kedua hanya untuk
`orig_target_sizes`/ukuran asli.

## Penyimpanan & privasi

- File model disimpan di **IndexedDB** perangkat (maks. 160 MB), bukan di localStorage dan tidak ikut
  sinkron antar perangkat. Pengaturan (nama model, label, ambang) tetap tersimpan di localStorage dan
  ikut sinkron; perangkat lain perlu mengunggah ulang file modelnya.
- Runtime WASM (≈15 MB) dimuat dari `/ort/ort-wasm-simd-threaded.wasm` bila tersedia (dev atau
  instalasi LAN), lalu dari CDN resmi ONNX Runtime; hasilnya disimpan di Cache Storage sehingga
  deteksi berikutnya tidak membutuhkan internet. Berkas ini tidak ikut paket build karena melebihi
  batas unggah hosting statis (10 MB per berkas).
- Tidak ada foto, model, atau hasil deteksi yang dikirim ke server.

## Pengaturan yang memengaruhi hasil

| Pengaturan | Fungsi |
| --- | --- |
| Ambang keyakinan | Skor minimum (default 40%). Turunkan bila objek tidak terdeteksi. |
| Normalisasi gambar | ImageNet untuk RF-DETR; 0–1 untuk RT-DETR. Salah pilih membuat skor kacau. |
| Slot background logit | Hanya untuk logit RF-DETR mentah (lihat di atas). |
| Label kelas | Urutan harus sama dengan urutan kelas saat training. |
| Label deteksi objek produk | Pemetaan label model → produk tertentu. |

Pencocokan label ke produk memakai nama kelas yang dinormalisasi (huruf kecil, tanpa tanda baca):
label eksplisit produk, lalu nama produk, lalu irisan kata (minimal 60%). Skor kecocokan ≥ 70 dianggap
cocok; di bawah itu kandidat tampil sebagai “belum terhubung ke produk”.

## Batasan

- Model harus dilatih untuk produk toko; tidak ada model bawaan karena bentuk, kemasan, dan sudut
  pengambilan tiap toko berbeda.
- Deteksi DETR membaca satu kelas terbaik per query. Untuk banyak produk dalam satu bingkai, gunakan
  model yang memang dilatih dengan banyak objek.
- Kecepatan bergantung pada perangkat dan resolusi input. RF-DETR Nano/INT8 dan input 320–560 px
  adalah titik awal yang ringan.
- Kamera membutuhkan HTTPS/localhost dan izin browser. Barcode kamera memakai `BarcodeDetector`;
  bila browser tidak mendukungnya, gunakan mode Objek, unggah gambar, scanner USB, atau input manual.

## Troubleshooting

- **“Model ONNX gagal dimuat”** — file bukan ONNX yang valid, rusak, atau operatornya tidak didukung
  runtime WASM. Coba ekspor ulang dengan opset 17 dan tanpa custom op.
- **Tidak ada objek terdeteksi** — periksa urutan label, normalisasi (ImageNet vs 0–1), ambang, dan
  slot background. Uji dengan gambar yang sama seperti saat training.
- **Kelas tertukar** — urutan label tidak sama dengan urutan kelas model.
- **Objek terdeteksi tetapi produk tidak cocok** — isi “Label deteksi objek” pada produk atau samakan
  nama kelas dengan nama produk.
- **Model hilang setelah pindah perangkat** — file model memang per perangkat; unggah ulang.

## Kode terkait

- `src/lib/detect.ts` — penyimpanan IndexedDB, pemuatan ONNX Runtime, preprocessing, decoder
  RF-DETR/RT-DETR, dan inferensi.
- `src/lib/detectMatch.ts` — pencocokan label kelas ke produk.
- `src/components/DetectionPanel.tsx` — panel unggah/atur/uji model di Pengaturan.
- `src/components/ScanModal.tsx` — mode Auto/Barcode/Objek, loop deteksi kamera, deteksi dari gambar,
  dan kartu kandidat produk.
- `scripts/prune-ort-wasm.mjs` — membuang salinan runtime ONNX dari `dist` agar paket unggahan
  tetap kecil.
- `public/ort/ort-wasm-simd-threaded.wasm` — runtime ONNX untuk dev/instalasi LAN; tidak ikut build.
