import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { Icon } from './Icons';
import {
  AUTO_ADD_CONFIDENCE,
  COOLDOWN_MS,
  MOTION_INTERVAL_MS,
  STILL_WAIT_MS,
  TEACHABLE_METADATA_URL,
  TEACHABLE_MODEL_URL,
  getTeachableModelInfo,
  isBackgroundLabel,
  loadImageFile,
  predictTeachable,
  type TeachableModelInfo,
} from '../lib/teachableModel';
import { matchDetections } from '../lib/detectMatch';
import { MOTION_THRESHOLD } from '../lib/motionGate';

type TestResult = {
  label: string;
  score: number;
  productName?: string;
};

export function DetectionPanel() {
  const { settings, updateSettings, products } = useStore();
  const testRef = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState<TeachableModelInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [modelError, setModelError] = useState('');
  const [results, setResults] = useState<TestResult[]>([]);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    setModelError('');
    void getTeachableModelInfo()
      .then((loaded) => {
        if (!alive) return;
        setInfo(loaded);
        setStatus('ready');
      })
      .catch((err) => {
        if (!alive) return;
        setModelError((err as Error).message);
        setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, []);

  async function test(file: File | undefined) {
    if (!file) return;
    setBusy('test');
    setError('');
    setResults([]);
    setNote('');
    try {
      const image = await loadImageFile(file);
      const prediction = await predictTeachable(image);
      const classPredictions = prediction.predictions.filter((item) => !isBackgroundLabel(item.label));
      const top = classPredictions[0];
      if (!top) {
        setNote('Model tidak mengembalikan kelas produk. Periksa metadata.json.');
        return;
      }
      const matched = matchDetections(classPredictions.slice(0, 4), products);
      setResults(
        matched.map((candidate) => ({
          label: candidate.label,
          score: candidate.score,
          productName: candidate.product?.name,
        })),
      );
      setNote(
        `${top.label} • keyakinan ${Math.round(top.score * 100)}% • ${Math.round(prediction.ms)} ms (satu kali prediksi). ` +
          (top.score >= AUTO_ADD_CONFIDENCE
            ? 'Di atas 80%: produk otomatis masuk keranjang/stok saat scan.'
            : 'Di bawah 80%: tidak ditambahkan otomatis.'),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
      if (testRef.current) testRef.current.value = '';
    }
  }

  const active = settings.detectEnabled && status === 'ready';

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Deteksi Objek (Scan Stok &amp; Kasir)</div>
          <div className="page-sub">
            Sistem hybrid: sensor gerakan ringan (Canvas Frame Difference) + TensorFlow.js / Teachable
            Machine yang berjalan sekali jalan saat objek diam.
          </div>
        </div>
        <span className={`badge ${active ? 'badge-green' : 'badge-gray'}`}>
          {active
            ? 'Deteksi aktif'
            : status === 'loading'
              ? 'Memuat model'
              : status === 'error'
                ? 'Model belum siap'
                : 'Deteksi nonaktif'}
        </span>
      </div>
      <div className="card-body">
        <div className="giveaway-settings-head">
          <div>
            <strong>Deteksi objek otomatis saat scan</strong>
            <span>
              Kamera memantau perubahan piksel di kotak fokus setiap {MOTION_INTERVAL_MS} ms. Bila ada
              produk masuk, kamera menunggu {STILL_WAIT_MS / 1000} detik sampai objek diam, lalu
              menjalankan prediksi TensorFlow.js satu kali. Keyakinan di atas{' '}
              {Math.round(AUTO_ADD_CONFIDENCE * 100)}% langsung memasukkan produk ke keranjang/stok,
              lalu AI istirahat {COOLDOWN_MS / 1000} detik. Barcode tetap dipindai seperti biasa.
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
              <strong>Model Teachable Machine</strong>
              <span className="badge badge-gray">TensorFlow.js</span>
            </div>
            <div className="detect-model">
              <Icon name="box" size={18} />
              <div>
                <strong>
                  {status === 'ready'
                    ? `${info?.labels.length ?? 0} kelas siap`
                    : status === 'loading'
                      ? 'Memuat model…'
                      : 'Model belum ditemukan'}
                </strong>
                <span>
                  model.json: <code>{TEACHABLE_MODEL_URL}</code>
                  <br />
                  metadata.json: <code>{TEACHABLE_METADATA_URL}</code>
                </span>
              </div>
            </div>
            <div className="hint-box">
              Letakkan file hasil ekspor Teachable Machine (model.json, metadata.json, weights.bin) di
              folder <code>public/models/teachable/</code>. Alamat atau path lokal bisa diubah di bagian
              atas <code>src/lib/teachableModel.ts</code> (konstanta{' '}
              <code>TEACHABLE_MODEL_URL</code> dan <code>TEACHABLE_METADATA_URL</code>).
            </div>
            {info && (
              <span className="field-note">
                Kelas model: {info.labels.join(', ')} • ukuran input {info.imageWidth}×
                {info.imageHeight}
              </span>
            )}
            {status === 'error' && (
              <div className="alert alert-warn">
                <Icon name="alert" size={16} /> {modelError}
              </div>
            )}
          </div>

          <div className="detect-block">
            <div className="detect-block-head">
              <strong>Uji model dengan gambar</strong>
              <span className="badge badge-gray">single-shot</span>
            </div>
            <div className="form-actions">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => testRef.current?.click()}
                disabled={busy !== '' || status !== 'ready'}
              >
                <Icon name="scan" size={16} /> {busy === 'test' ? 'Memprediksi…' : 'Uji dengan gambar'}
              </button>
              <input
                ref={testRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => void test(event.target.files?.[0])}
              />
            </div>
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
                Pilih foto produk. Model dijalankan satu kali, lalu hasil label dan produk yang cocok
                ditampilkan. Sensor gerakan memakai ambang perubahan piksel{' '}
                {Math.round(MOTION_THRESHOLD * 100)}% di kotak fokus.
              </span>
            )}
          </div>
        </div>

        <div className="hint-box">
          Cocokkan nama kelas Teachable Machine dengan nama produk, atau isi kolom “Label deteksi objek”
          di form produk bila namanya berbeda. Kelas bernama Background/Latar diabaikan.
        </div>

        {note && <div className="hint-box">{note}</div>}
        {error && (
          <div className="alert alert-danger">
            <Icon name="alert" size={16} /> {error}
          </div>
        )}
      </div>
    </section>
  );
}
