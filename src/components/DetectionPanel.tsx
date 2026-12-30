import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { Icon } from './Icons';
import {
  deleteDetectionModel,
  detectObjects,
  getDetectionMeta,
  getDetectorInfo,
  loadImageFile,
  saveDetectionModel,
  type DetectionModelMeta,
  type DetectorInfo,
} from '../lib/detect';
import { matchDetections } from '../lib/detectMatch';
import { detectObjectsWithAi } from '../lib/detectAi';
import {
  computerAiAvailability,
  detectObjectsWithComputer,
  resolveDetectRuntime,
  type ComputerAiState,
} from '../lib/detectLocal';
import { readDeepseekKey, saveDeepseekKey } from '../lib/hppAi';

type TestResult = {
  label: string;
  score: number;
  productName?: string;
};

function parseLabels(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function DetectionPanel() {
  const { settings, updateSettings, products } = useStore();
  const modelRef = useRef<HTMLInputElement>(null);
  const testRef = useRef<HTMLInputElement>(null);
  const [meta, setMeta] = useState<DetectionModelMeta | null>(null);
  const [labelsText, setLabelsText] = useState(settings.detectLabels.join('\n'));
  const [info, setInfo] = useState<DetectorInfo | null>(null);
  const [results, setResults] = useState<TestResult[]>([]);
  const [busy, setBusy] = useState<'' | 'upload' | 'test' | 'info'>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [aiKey, setAiKey] = useState(readDeepseekKey());
  const [keySaved, setKeySaved] = useState('');
  const [computerState, setComputerState] = useState<ComputerAiState>('unsupported');

  // AI komputer adalah model bawaan browser, bukan file model toko.
  useEffect(() => {
    void computerAiAvailability().then(setComputerState);
  }, []);

  useEffect(() => {
    void getDetectionMeta().then(setMeta);
  }, []);

  // Tutup panduan dengan Escape agar terasa seperti dialog biasa.
  useEffect(() => {
    if (!guideOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guideOpen]);

  useEffect(() => {
    setInfo(null);
  }, [settings.detectModelUpdatedAt]);

  function saveLabels(next = labelsText): string[] {
    const labels = parseLabels(next);
    updateSettings({ detectLabels: labels });
    return labels;
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy('upload');
    setError('');
    setNote('');
    try {
      const saved = await saveDetectionModel(file);
      setMeta(saved);
      updateSettings({ detectModelName: saved.name, detectModelUpdatedAt: saved.updatedAt });
      setNote(
        `Model ${saved.name} tersimpan di perangkat (${formatSize(saved.size)}). Isi label kelas sesuai urutan kelas model, lalu uji dengan gambar.`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
      if (modelRef.current) modelRef.current.value = '';
    }
  }

  async function inspectModel() {
    setBusy('info');
    setError('');
    setNote('');
    try {
      const loaded = await getDetectorInfo();
      if (!loaded) throw new Error('Belum ada model tersimpan.');
      setInfo(loaded);
      setNote(
        `Model siap: input ${loaded.inputWidth}×${loaded.inputHeight}, ${loaded.outputNames.length} output (${loaded.outputNames.join(', ')}).`,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function test(file: File | undefined) {
    if (!file) return;
    setBusy('test');
    setError('');
    setResults([]);
    try {
      const labels = saveLabels();
      const image = await loadImageFile(file);
      const names = products.filter((product) => product.active).map((product) => product.name);
      const result =
        runtime === 'deepseek'
          ? await detectObjectsWithAi(image, {
              apiKey: aiKey,
              products: names,
              labels,
              threshold: settings.detectThreshold,
            })
          : runtime === 'computer'
            ? await detectObjectsWithComputer(image, {
                products: names,
                labels,
                threshold: settings.detectThreshold,
              })
            : await detectObjects(image, {
                threshold: settings.detectThreshold,
                normalize: settings.detectNormalize,
                background: settings.detectBackground,
                labels,
              });
      const matched = matchDetections(result.detections, products);
      setResults(
        matched.map((candidate) => ({
          label: candidate.label,
          score: candidate.score,
          productName: candidate.product?.name,
        })),
      );
      const detail =
        'inputWidth' in result
          ? `input ${result.inputWidth}×${result.inputHeight}`
          : runtime === 'computer'
            ? 'AI komputer'
            : 'AI DeepSeek';
      setNote(
        result.detections.length
          ? `${result.detections.length} objek terdeteksi dalam ${Math.round(result.ms)} ms (${detail}).`
          : 'Tidak ada objek di atas ambang keyakinan. Coba turunkan ambang atau periksa label kelas.',
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
      if (testRef.current) testRef.current.value = '';
    }
  }

  async function remove() {
    setBusy('info');
    try {
      await deleteDetectionModel();
      setMeta(null);
      setInfo(null);
      setResults([]);
      updateSettings({ detectModelName: '', detectModelUpdatedAt: '', detectEnabled: false });
      setNote('Model deteksi dihapus dari perangkat ini.');
    } finally {
      setBusy('');
    }
  }

  const runtime = resolveDetectRuntime(settings, aiKey);
  const active =
    settings.detectEnabled &&
    (runtime === 'deepseek'
      ? Boolean(aiKey.trim())
      : runtime === 'computer'
        ? computerState === 'ready' || computerState === 'downloadable'
        : Boolean(settings.detectModelName) && Boolean(meta));
  const labels = parseLabels(labelsText);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Deteksi Objek (Scan Stok &amp; Kasir)</div>
          <div className="page-sub">
            Pilih mesin deteksi: AI DeepSeek lewat internet, AI komputer bawaan browser, atau model RF-DETR /
            RT-DETR di perangkat lewat ONNX Runtime.
          </div>
        </div>
        <span className={`badge ${active ? 'badge-green' : 'badge-gray'}`}>
          {active
            ? 'Deteksi aktif'
            : runtime === 'deepseek'
              ? 'Kunci AI belum diisi'
              : settings.detectModelName
                ? 'Model perlu dimuat'
                : 'Belum ada model'}
        </span>
      </div>
      <div className="card-body">
        <div className="giveaway-settings-head">
          <div>
            <strong>Deteksi objek otomatis saat scan</strong>
            <span>
              Kamera mengenali produk (mis. gelas kopi) lalu mencocokkan label model ke produk toko;
              barcode tetap dipindai berjalan bersama. Di kamera scan, tombol <strong>Gesture</strong>{' '}
              menampilkan titik-titik sendi tangan — arahkan telunjuk ke benda lalu cubit untuk memilihnya.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.detectEnabled}
            className={`giveaway-switch ${settings.detectEnabled ? 'on' : ''}`}
            onClick={() => updateSettings({ detectEnabled: !settings.detectEnabled })}
          >
            <span className="giveaway-knob" />
            {settings.detectEnabled ? 'Aktif' : 'Nonaktif'}
          </button>
        </div>

        <div className="detect-grid">
          <div className="detect-block">
            <div className="detect-block-head">
              <strong>Mesin deteksi</strong>
              <span className="badge badge-gray">
                {runtime === 'deepseek' ? 'AI DeepSeek' : runtime === 'computer' ? 'AI komputer' : 'Model ONNX'}
              </span>
            </div>
            <div className="detect-selects">
              {(
                [
                  ['model', 'Model ONNX di perangkat'],
                  ['ai', 'AI DeepSeek (tanpa model)'],
                  ['computer', 'AI komputer (tanpa model & kunci)'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`btn ${settings.detectEngine === id ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => updateSettings({ detectEngine: id })}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="field-note">
              {runtime === 'deepseek'
                ? 'Foto kamera dikirim ke API DeepSeek untuk dikenali. Butuh internet dan kunci API. Deteksi berjalan tiap beberapa detik, bukan setiap bingkai.'
                : runtime === 'computer'
                  ? 'AI komputer memakai model bawaan browser di perangkat ini — tanpa file model dan tanpa kunci API. Gambar tidak dikirim ke server. Perlu Chrome/Edge terbaru dengan AI bawaan aktif.'
                  : 'Model berjalan di perangkat lewat ONNX Runtime — tanpa kunci API dan tanpa mengirim foto ke server. Tetap jalan offline setelah model tersimpan.'}
            </span>
            {settings.detectEngine === 'computer' && (
              <span className="field-note">
                {computerState === 'ready'
                  ? 'AI komputer siap dipakai di perangkat ini.'
                  : computerState === 'downloadable'
                    ? 'AI komputer perlu mengunduh model bawaan sekali. Sambungkan internet, lalu jalankan uji deteksi.'
                    : computerState === 'unavailable'
                      ? 'AI komputer belum aktif di browser ini. Di Chrome, nyalakan “Prompt API for Gemini Nano” di chrome://flags lalu muat ulang. Atau pakai model ONNX / kunci DeepSeek.'
                      : 'Browser ini tidak punya AI komputer bawaan. Pakai Chrome/Edge terbaru, atau unggah model ONNX / isi kunci DeepSeek.'}
              </span>
            )}
          </div>

          <div className="detect-block">
            <div className="detect-block-head">
              <strong>Kunci API AI</strong>
              <span className="badge badge-gray">{aiKey.trim() ? 'tersimpan' : 'kosong'}</span>
            </div>
            <label className="field">
              <span>Kunci API DeepSeek (model deepseek-flash)</span>
              <input
                type="password"
                value={aiKey}
                onChange={(event) => {
                  setAiKey(event.target.value);
                  setKeySaved('');
                }}
                placeholder="sk-…"
                className="mono"
                autoComplete="off"
              />
            </label>
            <div className="form-actions">
              <button
                className="btn btn-soft"
                type="button"
                onClick={() => {
                  saveDeepseekKey(aiKey);
                  setKeySaved(aiKey.trim() ? 'Kunci AI tersimpan di perangkat ini.' : 'Kunci AI dihapus.');
                }}
              >
                <Icon name="check" size={16} /> Simpan kunci
              </button>
            </div>
            <label className="field">
              <span>Jeda deteksi AI: {settings.detectAiIntervalSec} detik</span>
              <input
                type="range"
                min={2}
                max={15}
                step={1}
                value={settings.detectAiIntervalSec}
                onChange={(event) => updateSettings({ detectAiIntervalSec: Number(event.target.value) })}
              />
            </label>
            <span className="field-note">
              Hanya model <strong>deepseek-flash</strong> yang menerima gambar. Kunci yang sama dipakai fitur
              HPP AI dan tidak ikut file cadangan.
              {keySaved ? ` ${keySaved}` : ''}
            </span>
          </div>
        </div>

        <div className={`detect-grid ${runtime !== 'model' ? 'detect-engine-muted' : ''}`}>
          <div className="detect-block">
            <div className="detect-block-head">
              <strong>1. Model ONNX</strong>
              <span className="badge badge-gray">.onnx</span>
            </div>
            {meta ? (
              <div className="detect-model">
                <Icon name="box" size={18} />
                <div>
                  <strong>{meta.name}</strong>
                  <span>
                    {formatSize(meta.size)} • diunggah{' '}
                    {new Date(meta.updatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </div>
              </div>
            ) : (
              <div className="detect-model empty">
                <Icon name="box" size={18} />
                <div>
                  <strong>Belum ada model di perangkat ini</strong>
                  <span>Ekspor model terlatih ke ONNX, lalu unggah di sini.</span>
                </div>
              </div>
            )}
            <div className="onnx-guide-callout">
              <span className="onnx-guide-callout-icon">
                <Icon name="book" size={16} />
              </span>
              <div className="onnx-guide-callout-copy">
                <strong>Baru pertama kali membuat model?</strong>
                <span>Ikuti panduan 5 langkah, tanpa coding.</span>
              </div>
              <button type="button" className="onnx-guide-trigger" onClick={() => setGuideOpen(true)}>
                Belum punya file .onnx? Lihat panduan
              </button>
            </div>

            <div className="form-actions">
              <button className="btn btn-ghost motion-action motion-upload" type="button" onClick={() => modelRef.current?.click()} disabled={busy !== ''}>
                <Icon name="upload" size={16} /> {meta ? 'Ganti model' : 'Unggah model'}
              </button>
              {meta && (
                <>
                  <button className="btn btn-soft" type="button" onClick={() => void inspectModel()} disabled={busy !== ''}>
                    <Icon name="refresh" size={16} /> Periksa model
                  </button>
                  <button className="btn btn-ghost" type="button" onClick={() => void remove()} disabled={busy !== ''}>
                    <Icon name="trash" size={16} /> Hapus
                  </button>
                </>
              )}
            </div>
            <input
              ref={modelRef}
              type="file"
              accept=".onnx,application/octet-stream"
              hidden
              onChange={(event) => void upload(event.target.files?.[0])}
            />
            <span className="field-note">
              Tersimpan lokal di IndexedDB dan tidak ikut sinkron antar perangkat. Maksimal 160 MB.
              {settings.detectModelName && !meta
                ? ' Nama model tersinkron dari perangkat lain, tetapi file modelnya belum ada di sini — unggah ulang.'
                : ''}
            </span>
          </div>

          <div className="detect-block">
            <div className="detect-block-head">
              <strong>2. Label kelas</strong>
              <span className="badge badge-gray">{labels.length} label</span>
            </div>
            <label className="field">
              <span>Satu label per baris, sesuai urutan kelas model</span>
              <textarea
                rows={6}
                value={labelsText}
                onChange={(event) => setLabelsText(event.target.value)}
                placeholder={'kopi susu\nmie goreng\ncroissant'}
                className="mono"
              />
            </label>
            <div className="form-actions">
              <button className="btn btn-soft" type="button" onClick={() => saveLabels()}>
                <Icon name="check" size={16} /> Simpan label
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => {
                  const names = [...new Set(products.filter((product) => product.active).map((product) => product.name))];
                  setLabelsText(names.join('\n'));
                  setNote('Label diisi dari nama produk aktif. Samakan ejaannya dengan nama kelas saat training model.');
                }}
              >
                Isi dari nama produk
              </button>
            </div>
            <span className="field-note">
              Cocokkan juga label kelas ke produk lewat kolom “Label deteksi objek” di form produk bila
              namanya berbeda dari nama kelas model.
            </span>
          </div>
        </div>

        <div className="detect-grid">
          <div className="detect-block">
            <div className="detect-block-head">
              <strong>3. Cara baca model</strong>
            </div>
            <div className="detect-selects">
              <label className="field">
                <span>Normalisasi gambar</span>
                <select
                  value={settings.detectNormalize}
                  onChange={(event) =>
                    updateSettings({ detectNormalize: event.target.value as 'imagenet' | 'unit' })
                  }
                >
                  <option value="imagenet">ImageNet (RF-DETR)</option>
                  <option value="unit">0–1 tanpa mean/std (RT-DETR)</option>
                </select>
              </label>
              <label className="field">
                <span>Slot background logit</span>
                <select
                  value={settings.detectBackground}
                  onChange={(event) =>
                    updateSettings({ detectBackground: event.target.value as 'last' | 'first' | 'none' })
                  }
                >
                  <option value="last">Terakhir — RF-DETR dataset custom</option>
                  <option value="none">Tanpa — checkpoint COCO sparse</option>
                  <option value="first">Pertama — checkpoint legacy</option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>Ambang keyakinan: {Math.round(settings.detectThreshold * 100)}%</span>
              <input
                type="range"
                min={10}
                max={90}
                step={5}
                value={Math.round(settings.detectThreshold * 100)}
                onChange={(event) => updateSettings({ detectThreshold: Number(event.target.value) / 100 })}
              />
            </label>
            <span className="field-note">
              RF-DETR: input “input”, output “dets” + “labels”, normalisasi ImageNet. RT-DETR: input
              “images” + “orig_target_sizes”, output “labels” + “boxes” + “scores”, gunakan 0–1.
            </span>
          </div>

          <div className="detect-block">
            <div className="detect-block-head">
              <strong>4. Uji deteksi</strong>
              <span className="badge badge-gray">
                {runtime === 'deepseek' ? 'AI DeepSeek' : runtime === 'computer' ? 'AI komputer' : 'model'}
              </span>
            </div>
            <div className="form-actions">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => testRef.current?.click()}
                disabled={busy !== ''}
              >
                <Icon name="scan" size={16} /> {busy === 'test' ? 'Mendeteksi…' : 'Uji dengan gambar'}
              </button>
              <input
                ref={testRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => void test(event.target.files?.[0])}
              />
            </div>
            {info && (
              <span className="field-note">
                Input {info.inputWidth}×{info.inputHeight} • output {info.outputNames.join(', ')}
              </span>
            )}
            {results.length > 0 ? (
              <ul className="detect-results">
                {results.map((result, index) => (
                  <li key={`${result.label}-${index}`}>
                    <strong>{result.label}</strong>
                    <span>{Math.round(result.score * 100)}%</span>
                    <em>{result.productName ? `→ ${result.productName}` : 'belum cocok ke produk'}</em>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="field-note">
                Uji memakai gambar produk. Hasil di bawah menunjukkan label model dan produk yang cocok.
              </span>
            )}
          </div>
        </div>

        {note && <div className="hint-box">{note}</div>}
        {error && (
          <div className="alert alert-danger">
            <Icon name="alert" size={16} /> {error}
          </div>
        )}
      </div>

      {guideOpen && (
        <div className="overlay" onClick={() => setGuideOpen(false)}>
          <div
            className="modal onnx-guide-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="onnx-guide-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-head onnx-guide-head">
              <div>
                <div className="modal-title" id="onnx-guide-title">
                  Cara Membuat Model Produk (.onnx) Tanpa Coding
                </div>
                <div className="modal-sub">Panduan singkat untuk pengguna awam • 5 langkah</div>
              </div>
              <button
                type="button"
                className="icon-btn onnx-guide-close"
                onClick={() => setGuideOpen(false)}
                aria-label="Tutup panduan"
              >
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="modal-body onnx-guide-body">
              <ol className="onnx-guide-steps">
                <li>
                  <span className="onnx-guide-num">1</span>
                  <div>
                    <strong>Foto Produk</strong>
                    <p>Ambil 20–30 foto tiap barang dari berbagai sudut dengan cahaya yang jelas.</p>
                  </div>
                </li>
                <li>
                  <span className="onnx-guide-num">2</span>
                  <div>
                    <strong>Buat Proyek</strong>
                    <p>
                      Buka Roboflow.com (gratis), daftar, lalu pilih <em>Create Project → Object Detection</em>.
                    </p>
                  </div>
                </li>
                <li>
                  <span className="onnx-guide-num">3</span>
                  <div>
                    <strong>Tandai Barang</strong>
                    <p>Unggah foto, tarik kotak di sekitar barang, dan beri nama label sesuai nama produk.</p>
                  </div>
                </li>
                <li>
                  <span className="onnx-guide-num">4</span>
                  <div>
                    <strong>Unduh File</strong>
                    <p>
                      Klik <em>Generate</em> lalu <em>Train</em>. Setelah selesai, pilih <em>Export</em> dan unduh file
                      format .onnx (maksimal 160 MB).
                    </p>
                  </div>
                </li>
                <li>
                  <span className="onnx-guide-num">5</span>
                  <div>
                    <strong>Unggah</strong>
                    <p>Klik tombol Unggah model di menu pengaturan ini dan pilih file yang sudah diunduh.</p>
                  </div>
                </li>
              </ol>
              <div className="onnx-guide-foot">
                <a className="btn btn-sm btn-ghost" href="https://roboflow.com" target="_blank" rel="noreferrer">
                  Buka Roboflow
                </a>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => setGuideOpen(false)}>
                  Mengerti
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
