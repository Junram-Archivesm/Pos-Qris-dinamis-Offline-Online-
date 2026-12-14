import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { ProductThumb } from './ProductThumb';
import { useStore } from '../state/store';
import { detectObjects, loadImageFile, type Detection, type DetectionBox } from '../lib/detect';
import { matchDetections, type DetectionCandidate } from '../lib/detectMatch';
import { detectObjectsWithAi } from '../lib/detectAi';
import { computerAiAvailability, detectObjectsWithComputer, resolveDetectRuntime } from '../lib/detectLocal';
import { readDeepseekKey } from '../lib/hppAi';
import { detectBarcodeInFrame } from '../lib/barcodeFrame';

export type ScanProductPreview = {
  name: string;
  sku: string;
  barcode?: string;
  emoji: string;
  image?: string;
  stock?: number;
  price?: number;
};

export type ScanOutcome =
  | string
  | null
  | { message: string; product?: ScanProductPreview; tone?: 'success' | 'warn' };

const MODES: { id: 'auto' | 'barcode' | 'object'; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Barcode + objek' },
  { id: 'barcode', label: 'Barcode', hint: 'QR / barcode saja' },
  { id: 'object', label: 'Objek', hint: 'Deteksi produk' },
];

export function ScanModal({
  open,
  onClose,
  title,
  subtitle,
  hint,
  onDetected,
  onOpenSettings,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  hint?: string;
  onDetected: (code: string) => ScanOutcome;
  onOpenSettings?: () => void;
}) {
  const { products, settings } = useStore();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const detectTimerRef = useRef<number | null>(null);
  const detectBusyRef = useRef(false);
  const detectFileRef = useRef<HTMLInputElement>(null);
  const scanBusyRef = useRef(false);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const boxesRef = useRef<DetectionBox[]>([]);
  const [camera, setCamera] = useState<'idle' | 'starting' | 'live' | 'error' | 'unsupported'>('idle');
  const [mode, setMode] = useState<'auto' | 'barcode' | 'object'>('auto');
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'success' | 'warn'>('warn');
  const [preview, setPreview] = useState<ScanProductPreview | null>(null);
  const [code, setCode] = useState('');
  const [candidates, setCandidates] = useState<DetectionCandidate[]>([]);
  const [detectInfo, setDetectInfo] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [infrared, setInfrared] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [aiKey, setAiKey] = useState('');
  const [computerReady, setComputerReady] = useState(false);

  // Urutan mesin: model ONNX, kunci DeepSeek, lalu AI komputer bawaan browser.
  const runtime = resolveDetectRuntime(settings, aiKey);
  const aiEngine = runtime !== 'model';
  const detectReady =
    settings.detectEnabled &&
    (runtime === 'model'
      ? Boolean(settings.detectModelName)
      : runtime === 'deepseek'
        ? Boolean(aiKey)
        : computerReady);
  const aiIntervalMs = Math.max(2, settings.detectAiIntervalSec || 4) * 1000;
  function detectionLabel(): string {
    if (runtime === 'deepseek') return 'AI DeepSeek';
    if (runtime === 'computer') return 'AI komputer';
    return 'Model deteksi';
  }

  useEffect(() => {
    if (!open) return;
    setCode('');
    setMessage('');
    setTone('warn');
    setPreview(null);
    setCandidates([]);
    setDetectInfo('');
    setInfrared(false);
    setTorchSupported(false);
    setTorchOn(false);
    setAiKey(readDeepseekKey());
    void computerAiAvailability().then((state) => setComputerReady(state === 'ready' || state === 'downloadable'));
    setMode(settings.detectEnabled ? 'auto' : 'barcode');
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settings.detectEnabled]);

  // Titik-titik infrared: kisi titik di seluruh bingkai kamera, dengan titik
  // lebih terang di area objek yang sedang dikenali. Sapuan horizontal bergerak
  // pelan agar terlihat seperti sensor yang memindai.
  useEffect(() => {
    if (!infrared || camera !== 'live') return;
    const canvas = dotCanvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const animate = settings.animationsEnabled;
    let frame = 0;
    const started = performance.now();

    const draw = (now: number) => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width < 2 || height < 2) {
        frame = requestAnimationFrame(draw);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Video memakai object-fit: cover, jadi skala dan offset dihitung sama.
      const videoWidth = video.videoWidth || width;
      const videoHeight = video.videoHeight || height;
      const scale = Math.max(width / videoWidth, height / videoHeight);
      const offsetX = (width - videoWidth * scale) / 2;
      const offsetY = (height - videoHeight * scale) / 2;
      const seconds = animate ? (now - started) / 1000 : 0;
      const sweepY = animate ? ((seconds * 0.22) % 1) * height : -100;
      const gap = 13;

      const boxes = boxesRef.current.map((box) => ({
        x: box.x * scale + offsetX,
        y: box.y * scale + offsetY,
        w: box.w * scale,
        h: box.h * scale,
      }));

      for (let y = gap / 2; y < height; y += gap) {
        for (let x = gap / 2; x < width; x += gap) {
          const inside = boxes.some((box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h);
          const inBand = animate && Math.abs(y - sweepY) < 24;
          const pulse = animate ? 0.65 + 0.3 * Math.sin(seconds * 4 + x * 0.18 + y * 0.12) : 0.85;
          const alpha = inside ? pulse : inBand ? 0.42 : 0.2;
          const radius = inside ? 1.9 : 1.1;
          // Halo gelap membuat titik tetap terlihat di area gambar yang terang.
          ctx.beginPath();
          ctx.arc(x, y, radius + 1.1, 0, Math.PI * 2);
          ctx.fillStyle = inside ? 'rgba(20, 16, 8, 0.4)' : 'rgba(20, 16, 8, 0.18)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = inside ? `rgba(255, 226, 140, ${alpha})` : `rgba(251, 191, 36, ${alpha})`;
          ctx.fill();
        }
      }

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [infrared, camera, settings.animationsEnabled]);

  function stopCamera() {
    boxesRef.current = [];
    scanBusyRef.current = false;
    setTorchSupported(false);
    setTorchOn(false);
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (detectTimerRef.current !== null) {
      window.clearInterval(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    detectBusyRef.current = false;
    setDetecting(false);
    streamRef.current?.getTracks().forEach((track) => {
      // Matikan senter sebelum kamera ditutup supaya lampu tidak tertinggal menyala.
      void track
        .applyConstraints({ advanced: [{ torch: false } as unknown as MediaTrackConstraintSet] })
        .catch(() => undefined);
      track.stop();
    });
    streamRef.current = null;
    setCamera('idle');
  }

  function submit(raw: string) {
    const value = raw.trim();
    if (!value) {
      setMessage('Masukkan kode barcode atau SKU terlebih dahulu.');
      return;
    }
    const result = onDetected(value);
    if (typeof result === 'string') {
      setMessage(result);
      setTone('warn');
      setPreview(null);
      setCode('');
      return;
    }
    if (result) {
      // Product found: keep the modal open and show its photo + barcode/SKU.
      stopCamera();
      setMessage(result.message);
      setTone(result.tone ?? 'success');
      setPreview(result.product ?? null);
      setCode('');
      return;
    }
    stopCamera();
    onClose();
  }

  function pickCandidate(candidate: DetectionCandidate) {
    if (!candidate.product) return;
    submit(candidate.product.barcode || candidate.product.sku);
  }

  function detectionSettings(labels = settings.detectLabels) {
    return {
      threshold: settings.detectThreshold,
      normalize: settings.detectNormalize,
      background: settings.detectBackground,
      labels,
    };
  }

  function applyDetections(detections: Detection[], ms: number) {
    boxesRef.current = detections.map((detection) => detection.box);
    const matched = matchDetections(detections, products).slice(0, 4);
    setCandidates(matched);
    setDetectInfo(
      detections.length ? `${detections.length} objek • ${Math.round(ms)} ms` : '',
    );
    if (!detections.length) {
      setMessage('Belum ada objek yang dikenali. Dekatkan produk ke kamera atau turunkan ambang di Pengaturan.');
      setTone('warn');
    } else if (matched.some((candidate) => candidate.product)) {
      setMessage('');
    } else {
      setMessage(
        `Objek terdeteksi (${detections[0].label}) tetapi belum cocok dengan produk. Tambahkan label kelas di produk atau di Pengaturan.`,
      );
      setTone('warn');
    }
    return matched;
  }

  function prepareResultMessage(matched: DetectionCandidate[]) {
    if (matched.some((candidate) => candidate.product)) {
      setMessage('Objek cocok dengan produk. Tekan “Tambah” untuk memasukkannya.');
      setTone('success');
    } else {
      setMessage(
        'Tidak ada barcode atau objek yang cocok di gambar. Coba foto lebih dekat dan terang, atau turunkan ambang deteksi.',
      );
      setTone('warn');
    }
  }

  /**
   * Mode infrared hanya menaikkan kecerahan dan kontras gambar kamera.
   * Browser tidak bisa menyalakan lampu IR pada perangkat.
   */
  function frameSource(video: HTMLVideoElement): HTMLVideoElement | HTMLCanvasElement {
    if (!infrared) return video;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return video;
    let canvas = frameCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      frameCanvasRef.current = canvas;
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return video;
    ctx.filter = 'brightness(1.5) contrast(1.15) saturate(1.15)';
    ctx.drawImage(video, 0, 0, width, height);
    return canvas;
  }

  async function detectFrame() {
    const target = videoRef.current;
    if (!target || target.readyState < 2 || detectBusyRef.current) return;
    detectBusyRef.current = true;
    setDetecting(true);
    try {
      const source = frameSource(target);
      const activeProducts = products.filter((product) => product.active).map((product) => product.name);
      const result =
        runtime === 'deepseek'
          ? await detectObjectsWithAi(source, {
              apiKey: aiKey,
              products: activeProducts,
              labels: settings.detectLabels,
              threshold: settings.detectThreshold,
            })
          : runtime === 'computer'
            ? await detectObjectsWithComputer(source, {
                products: activeProducts,
                labels: settings.detectLabels,
                threshold: settings.detectThreshold,
              })
            : await detectObjects(source, detectionSettings());
      applyDetections(result.detections, result.ms);
    } catch (error) {
      setMessage((error as Error).message);
      setTone('warn');
      if (detectTimerRef.current !== null) {
        window.clearInterval(detectTimerRef.current);
        detectTimerRef.current = null;
      }
    } finally {
      detectBusyRef.current = false;
      setDetecting(false);
    }
  }

  /**
   * Scan dari gambar: baca barcode/QR lebih dulu (tanpa model), lalu coba
   * deteksi objek bila model tersedia. Bekerja juga untuk produk tanpa barcode.
   */
  async function detectImage(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage('');
    setCandidates([]);
    setDetectInfo('');
    try {
      const { detectBarcodeFromImage } = await import('../lib/imageScan');
      const barcode = await detectBarcodeFromImage(file);
      if (barcode) {
        submit(barcode.code);
        return;
      }

      if (!detectReady) {
        setMessage(
          runtime === 'deepseek'
            ? 'Tidak ada barcode terbaca di gambar. Isi kunci API DeepSeek di Pengaturan → Deteksi Objek untuk mengenali benda dengan AI.'
            : 'Tidak ada barcode terbaca di gambar. Untuk mengenali benda tanpa barcode, aktifkan dan unggah model deteksi di Pengaturan → Deteksi Objek.',
        );
        setTone('warn');
        return;
      }
      if (runtime !== 'model') {
        const image = await loadImageFile(file);
        const activeProducts = products.filter((product) => product.active).map((product) => product.name);
        const result =
          runtime === 'deepseek'
            ? await detectObjectsWithAi(image, {
                apiKey: aiKey,
                products: activeProducts,
                labels: settings.detectLabels,
                threshold: settings.detectThreshold,
              })
            : await detectObjectsWithComputer(image, {
                products: activeProducts,
                labels: settings.detectLabels,
                threshold: settings.detectThreshold,
              });
        const matched = applyDetections(result.detections, result.ms);
        prepareResultMessage(matched);
        return;
      }
      if (!settings.detectLabels.length) {
        throw new Error('Isi label kelas model di Pengaturan → Deteksi Objek.');
      }
      const image = await loadImageFile(file);
      const result = await detectObjects(image, detectionSettings());
      prepareResultMessage(applyDetections(result.detections, result.ms));
    } catch (error) {
      setMessage((error as Error).message);
      setTone('warn');
    } finally {
      setBusy(false);
      if (detectFileRef.current) detectFileRef.current.value = '';
    }
  }

  /** Baca satu bingkai: BarcodeDetector bawaan + cadangan ZXing. */
  async function scanBarcodeFrame() {
    const target = videoRef.current;
    if (!target || target.readyState < 2 || scanBusyRef.current) return;
    scanBusyRef.current = true;
    try {
      const hit = await detectBarcodeInFrame(frameSource(target), target.videoWidth, target.videoHeight);
      if (hit) submit(hit.code);
    } catch {
      /* bingkai belum siap — coba lagi di putaran berikutnya */
    } finally {
      scanBusyRef.current = false;
    }
  }

  /** Nyalakan atau matikan lampu kilat kamera belakang bila perangkat mendukung. */
  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as unknown as MediaTrackConstraintSet] });
      setTorchOn(next);
      if (next) {
        setInfrared(false);
      }
    } catch {
      setMessage('Senter tidak bisa dinyalakan di perangkat ini. Naikkan kecerahan layar atau pakai mode Infrared.');
      setTone('warn');
    }
  }

  async function startCamera() {
    // Detektor bawaan dipakai bila ada; ZXing selalu menjadi cadangan.
    const canBarcode = true;
    const canDetect = detectReady;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('unsupported');
      setMessage(
        'Browser ini tidak menyediakan kamera. Gunakan scanner barcode USB, ketik kode manual, atau uji deteksi lewat gambar.',
      );
      return;
    }
    if (mode === 'object' && !canDetect) {
      setCamera('unsupported');
      setMessage(
        !settings.detectEnabled
          ? 'Deteksi objek nonaktif. Aktifkan di Pengaturan → Deteksi Objek.'
          : runtime === 'deepseek'
            ? 'Kunci API DeepSeek belum diisi. Buka Pengaturan → Deteksi Objek untuk mengisi kunci AI.'
            : runtime === 'computer'
              ? 'AI komputer bawaan browser belum siap. Buka Pengaturan → Deteksi Objek untuk memeriksa mesin deteksi.'
              : 'Model deteksi belum diunggah. Buka Pengaturan → Deteksi Objek untuk mengunggah model .onnx.',
      );
      return;
    }
    setCamera('starting');
    setMessage('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      setCamera('live');

      // Autofokus terus-menerus dan senter hanya tersedia di sebagian perangkat.
      const track = stream.getVideoTracks()[0];
      if (track) {
        const caps = track.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchSupported(Boolean(caps?.torch));
        await track
          .applyConstraints({ advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet] })
          .catch(() => undefined);
      }

      if (canBarcode && mode !== 'object') {
        timerRef.current = window.setInterval(() => void scanBarcodeFrame(), 320);
      }

      if (canDetect && mode !== 'barcode') {
        detectTimerRef.current = window.setInterval(() => void detectFrame(), aiEngine ? aiIntervalMs : 1400);
      }
    } catch {
      setCamera('error');
      setMessage(
        'Kamera tidak dapat diakses (izin ditolak atau tidak ada perangkat). Gunakan input manual atau scanner USB — keduanya tetap berfungsi.',
      );
    }
  }

  function changeMode(next: 'auto' | 'barcode' | 'object') {
    setMode(next);
    setCandidates([]);
    setDetectInfo('');
    boxesRef.current = [];
    if (camera === 'live') {
      stopCamera();
      setMessage('Mode diubah. Tekan “Buka Kamera & Scan” untuk memindai lagi.');
    }
  }

  if (!open) return null;
  const activeMode = MODES.find((item) => item.id === mode) ?? MODES[0];

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{title}</div>
            {subtitle && <div className="modal-sub">{subtitle}</div>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body scan-body">
          {settings.detectEnabled && (
            <div className="scan-modes" role="tablist" aria-label="Mode pemindaian">
              {MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === item.id}
                  className={`scan-mode ${mode === item.id ? 'active' : ''}`}
                  onClick={() => changeMode(item.id)}
                >
                  <strong>{item.label}</strong>
                  <span>{item.hint}</span>
                </button>
              ))}
            </div>
          )}

          <div className={`scan-frame ${camera === 'live' ? 'live' : ''}${infrared ? ' infrared' : ''}`}>
            <video ref={videoRef} muted playsInline />
            {camera === 'live' && infrared && <canvas ref={dotCanvasRef} className="scan-ir-dots" aria-hidden="true" />}
            {camera !== 'live' && (
              <div className="scan-placeholder">
                <div className="scan-placeholder-icon">
                  <Icon name="scan" size={30} />
                </div>
                <strong>{mode === 'object' ? 'Deteksi objek produk' : 'Pemindai kamera'}</strong>
                <span>
                  {mode === 'object'
                    ? `Buka kamera, lalu arahkan ke produk tanpa barcode. Deteksi berjalan otomatis setiap ±${aiEngine ? Math.round(aiIntervalMs / 1000) : 1.4} detik.`
                    : 'Buka kamera, lalu arahkan ke barcode / QR produk. Barcode melengkung seperti di botol juga dicoba dibaca. Nyalakan Senter bila ruangan gelap.'}
                </span>
                {detectReady && (
                  <span className="scan-ready">{`${detectionLabel()} aktif`}</span>
                )}
              </div>
            )}
            {camera === 'live' && <span className="scan-line" />}
            {camera === 'live' && infrared && <span className="scan-ir-badge">Infrared • cahaya dinaikkan</span>}
            {camera === 'live' && detecting && <span className="scan-detect-badge">Mendeteksi objek…</span>}
          </div>

          <div className="scan-row">
            {camera === 'live' ? (
              <button className="btn btn-ghost" onClick={stopCamera}>
                <Icon name="close" size={15} /> Hentikan Kamera
              </button>
            ) : (
              <button className="btn btn-primary" onClick={startCamera} disabled={camera === 'starting'}>
                <Icon name="camera" size={16} /> {camera === 'starting' ? 'Membuka kamera…' : 'Buka Kamera & Scan'}
              </button>
            )}
            <button
              className={`btn ${infrared ? 'btn-soft' : 'btn-ghost'}`}
              type="button"
              aria-pressed={infrared}
              onClick={() => setInfrared((value) => !value)}
              title="Menaikkan kecerahan gambar kamera untuk ruangan gelap. Browser tidak bisa menyalakan lampu infrared perangkat."
            >
              <Icon name="sun" size={15} /> Infrared
            </button>
            {camera === 'live' && torchSupported && (
              <button
                className={`btn ${torchOn ? 'btn-soft' : 'btn-ghost'}`}
                type="button"
                aria-pressed={torchOn}
                onClick={() => void toggleTorch()}
                title="Nyalakan lampu kilat kamera untuk memindai barcode di tempat gelap."
              >
                <Icon name="sun" size={15} /> {torchOn ? 'Senter nyala' : 'Senter'}
              </button>
            )}
            <span className="scan-or">atau</span>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => detectFileRef.current?.click()}
              disabled={busy}
            >
              <Icon name="scan" size={15} /> {busy ? 'Memindai…' : 'Scan dari gambar'}
            </button>
            <span className="scan-hint-mini">{activeMode.hint}</span>
            <input
              ref={detectFileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(event) => void detectImage(event.target.files?.[0])}
            />
          </div>

          {!detectReady && (
            <div className="alert alert-warn scan-detect-missing">
              <Icon name="alert" size={16} />
              <span>
                Barcode dan scan gambar tetap bisa dipakai.{' '}
                {runtime === 'deepseek'
                  ? 'Untuk mengenali benda dengan AI, isi kunci API DeepSeek di Pengaturan → Deteksi Objek.'
                  : 'Untuk mendeteksi benda tanpa barcode lewat kamera, aktifkan model deteksi objek di Pengaturan.'}
              </span>
              {onOpenSettings && (
                <button
                  type="button"
                  className="btn btn-sm btn-soft"
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                >
                  Buka Pengaturan
                </button>
              )}
            </div>
          )}

          {candidates.length > 0 && (
            <div className="scan-detections">
              <div className="scan-detections-head">
                <strong>Objek terdeteksi</strong>
                <span>{detectInfo}</span>
              </div>
              {candidates.map((candidate, index) => (
                <div className={`scan-detect-row ${candidate.product ? '' : 'no-match'}`} key={`${candidate.label}-${index}`}>
                  {candidate.product ? (
                    <ProductThumb image={candidate.product.image} emoji={candidate.product.emoji} size={40} />
                  ) : (
                    <span className="scan-detect-icon">
                      <Icon name="scan" size={17} />
                    </span>
                  )}
                  <div className="scan-detect-main">
                    <strong>{candidate.product?.name ?? candidate.label}</strong>
                    <span>
                      {candidate.product ? `${candidate.label} • ` : ''}
                      keyakinan {Math.round(candidate.score * 100)}%
                      {candidate.product ? '' : ' • belum terhubung ke produk'}
                    </span>
                  </div>
                  {candidate.product && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => pickCandidate(candidate)}
                    >
                      <Icon name="plus" size={13} /> Tambah
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <form
            className="scan-manual"
            onSubmit={(event) => {
              event.preventDefault();
              submit(code);
            }}
          >
            <label className="field">
              <span>Barcode / SKU produk</span>
              <input
                autoFocus
                value={code}
                onChange={(event) => {
                  setCode(event.target.value);
                  setMessage('');
                }}
                placeholder="Scan atau ketik kode, lalu Enter"
                className="mono"
              />
            </label>
            <button className="btn btn-primary" type="submit">
              <Icon name="check" size={16} /> Proses
            </button>
          </form>

          {preview && (
            <div className="scan-product">
              <ProductThumb image={preview.image} emoji={preview.emoji} size={68} />
              <div className="scan-product-main">
                <strong>{preview.name}</strong>
                <span className="mono">
                  {preview.sku}
                  {preview.barcode ? ` • ${preview.barcode}` : ' • tanpa barcode'}
                </span>
                {typeof preview.stock === 'number' && (
                  <span>Stok sekarang {preview.stock} unit</span>
                )}
                {!preview.image && <span>Tanpa gambar produk — memakai ikon bawaan.</span>}
              </div>
            </div>
          )}

          {message && (
            <div className={`alert ${tone === 'success' ? 'alert-success' : 'alert-warn'}`}>
              <Icon name={tone === 'success' ? 'check' : 'alert'} size={16} /> {message}
            </div>
          )}
          {hint && <div className="hint-box">{hint}</div>}
        </div>
      </div>
    </div>
  );
}
