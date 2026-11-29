/**
 * Vite menyalin runtime ONNX (~15 MB) ke `dist` dua kali: dari `public/ort` dan
 * dari `new URL("ort-wasm-simd-threaded.wasm", import.meta.url)` di bundle
 * onnxruntime-web. Berkas sebesar itu ditolak hosting (batas 10 MB per berkas).
 *
 * Mesin deteksi dimuat oleh `src/lib/detect.ts` secara terpisah: berkas lokal
 * `/ort/...` bila ada (dev/instalasi LAN), lalu CDN, dan hasilnya disimpan di
 * Cache Storage supaya pemakaian berikutnya tetap jalan offline. Kedua salinan
 * di `dist` jadi tidak terpakai, sehingga dibuang di akhir build.
 */
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const DIST = path.resolve('dist');
const removed = [];

async function prune(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await prune(full);
      continue;
    }
    if (!/^ort-wasm.*\.wasm$/.test(entry.name)) continue;
    const { size } = await stat(full);
    await rm(full);
    removed.push(`${path.relative(process.cwd(), full)} (${(size / 1048576).toFixed(1)} MB)`);
  }
}

await prune(DIST);

if (removed.length) {
  console.log(`Runtime ONNX dibuang dari build: ${removed.join(', ')}`);
} else {
  console.log('Tidak ada runtime ONNX di dist, build sudah ringkas.');
}
