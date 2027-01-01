Taruh file model Teachable Machine di folder ini:

  model.json
  metadata.json
  weights.bin (dan file .bin lain bila ada)

Cara mendapatkan file:
1. Buka https://teachablemachine.withgoogle.com
2. Buat Image Project, latih kelas produk Anda.
3. Export Model -> TensorFlow.js -> Download.
4. Salin semua isi folder hasil unduhan ke folder ini.

Alamat model juga bisa diubah di bagian atas file:
  src/lib/teachableModel.ts
  (TEACHABLE_MODEL_URL dan TEACHABLE_METADATA_URL)
