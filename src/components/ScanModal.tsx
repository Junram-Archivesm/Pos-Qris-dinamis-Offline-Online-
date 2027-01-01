import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { ProductThumb } from './ProductThumb';
import { useStore } from '../state/store';
import {
  AUTO_ADD_CONFIDENCE,
  COOLDOWN_MS,
  MOTION_INTERVAL_MS,
  STILL_WAIT_MS,
  isBackgroundLabel,
  loadImageFile,
  loadTeachableModel,
  predictTeachable,
  type Detection,
  type DetectionBox,
} from '../lib/teachableModel';
import { matchDetections, type DetectionCandidate } from '../lib/detectMatch';
import { recognizeProductsByPoints } from '../lib/productPoints';
import { detectBarcodeInFrame } from '../lib/barcodeFrame';
import {
  FOCUS_BOX,
  MOTION_THRESHOLD,
  captureFocusFrame,
  createMotionGate,
  type MotionGate,
} from '../lib/motionGate';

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
  { id: 'auto', label: 'Auto', hint: 'Barcode + gerakan + TensorFlow.js' },
  { id: 'barcode', label: 'Barcode', hint: 'QR / barcode saja' },
  { id: 'object', label: 'Objek', hint: 'Gerakan + Teachable Machine' },
];

/** Kotak fokus dalam koordinat piksel video (untuk sorotan di layar). */
function focusBoxPx(video: HTMLVideoElement): DetectionBox {
  return {
    x: FOCUS_BOX.x * video.videoWidth,
    y: FOCUS_BOX.y * video.videoHeight,
    w: FOCUS_BOX.w * video.videoWidth,
    h: FOCUS_BOX.h * video.videoHeight,
  };
}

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
  const barcodeTimerRef = useRef<number | null>(null);
  const motionTimerRef = useRef<number | null>(null);
  const aiBusyRef = useRef(false);
  const scanBusyRef = useRef(false);
  const infraredRef = useRef(false);
  const openRef = useRef(open);
  const gateRef = useRef<MotionGate | null>(null);
  const lastMotionAtRef = useRef(0);
  const cooldownUntilRef = useRef(0);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectFileRef = useRef<HTMLInputElement>(null);
  const boxesRef = useRef<DetectionBox[]>([]);
  const candidatesRef = useRef<DetectionCandidate[]>([]);
  const pickCandidateRef = useRef<(candidate: DetectionCandidate) => void>(() => undefined);
  const sensorTickRef = useRef<() => void>(() => undefined);

  const [camera, setCamera] = useState<'idle' | 'starting' | 'live' | 'error' | 'unsupported'>('idle');
  const [mode, setMode] = useState<'auto' | 'barcode' | 'object'>('auto');
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'success' | 'warn'>('warn');
  const [preview, setPreview] = useState<ScanProductPreview | null>(null);
  const [code, setCode] = useState('');
  const [candidates, setCandidates] = useState<DetectionCandidate[]>([]);
  const [detectInfo, setDetectInfo] = useState('');
  const [sensorNote, setSensorNote] = useState('');
  const [predicting, setPredicting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [infrared, setInfrared] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [modelStatus, setModelStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [modelError, setModelError] = useState('');

  openRef.current = open;
  const detectReady = settings.detectEnabled && modelStatus === 'ready';
  const photoProductCount = products.filter((item) => item.active && Boolean(item.image)).length;
  const needsModel = settings.detectEnabled && mode !== 'barcode';

  useEffect(() => {
    if (!open) return;
    setCode('');
    setMessage('');
    setTone('warn');
    setPreview(null);
    setCandidates([]);
    setDetectInfo('');
    setSensorNote('');
    setInfrared(false);
    infraredRef.current = false;
    setTorchSupported(false);
    setTorchOn(false);
    setMode(settings.detectEnabled ? 'auto' : 'barcode');
    boxesRef.current = [];
    candidatesRef.current = [];
    gateRef.current = captureMotionGate();
    lastMotionAtRef.current = 0;
    cooldownUntilRef.current = 0;
    if (settings.detectEnabled) {
      setModelStatus('loading');
      setModelError('');
      void loadTeachableModel()
        .then(() => {
          if (!openRef.current) return;
          setModelStatus('ready');
        })
        .catch((err) => {
          if (!openRef.current) return;
          setModelStatus('error');
          setModelError((err as Error).message);
        });
    } else {
      setModelStatus('idle');
    }
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settings.detectEnabled]);

  function captureMotionGate(): MotionGate | null {
    try {
      return createMotionGate();
    } catch {
      return null;
    }
  }

  useEffect(() => {
    infraredRef.current = infrared;
  }, [infrared]);

  // Titik-titik infrared: kisi titik di seluruh bingkai kamera, dengan titik
  // lebih terang di area objek yang sedang dikenali.
  useEffect(() => {
    if (!infrared || camera !== 'live') return;
    const canvas = dotCanvasRef.current;
    if (!canvas) return;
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

      const video = videoRef.current;
      const videoWidth = video?.videoWidth || width;
      const videoHeight = video?.videoHeight || height;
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
    candidatesRef.current = [];
    lastMotionAtRef.current = 0;
    aiBusyRef.current = false;
    scanBusyRef.current = false;
    gateRef.current?.reset();
    setPredicting(false);
    setSensorNote('');
    setTorchSupported(false);
    setTorchOn(false);
    if (barcodeTimerRef.current !== null) {
      window.clearInterval(barcodeTimerRef.current);
      barcodeTimerRef.current = null;
    }
    if (motionTimerRef.current !== null) {
      window.clearInterval(motionTimerRef.current);
      motionTimerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => {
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
  pickCandidateRef.current = pickCandidate;

  function applyDetections(detections: Detection[], ms: number) {
    boxesRef.current = detections.map((detection) => detection.box);
    const matched = matchDetections(detections, products).slice(0, 4);
    candidatesRef.current = matched;
    setCandidates(matched);
    setDetectInfo(detections.length ? `${detections.length} objek • ${Math.round(ms)} ms` : '');
    return matched;
  }

  /**
   * Hasil pencocokan foto produk sudah membawa id produk. Jangan cocokkan
   * ulang lewat nama (bisa salah bila nama produk mirip); pakai id langsung.
   */
  function applyPointDetections(
    detections: Detection[],
    ms: number,
    photoProducts: typeof products,
    boxOverride?: DetectionBox,
  ) {
    boxesRef.current = detections.map((detection) => boxOverride ?? detection.box);
    const byId = new Map(photoProducts.map((product) => [product.id, product]));
    const byName = new Map(photoProducts.map((product) => [product.name, product]));
    const matched: DetectionCandidate[] = detections
      .map((detection) => ({
        ...detection,
        box: boxOverride ?? detection.box,
        product: (detection.productId ? byId.get(detection.productId) : undefined) ?? byName.get(detection.label),
        matchScore: 100,
      }))
      .slice(0, 4);
    candidatesRef.current = matched;
    setCandidates(matched);
    setDetectInfo(matched.length ? `${matched.length} produk foto • ${Math.round(ms)} ms` : '');
    return matched;
  }

  function prepareResultMessage(matched: DetectionCandidate[]) {
    if (matched.some((candidate) => candidate.product)) {
      setMessage('Objek cocok dengan produk. Tekan “Tambah” untuk memasukkannya.');
      setTone('success');
    } else {
      setMessage(
        'Tidak ada objek yang cocok di gambar. Coba foto lebih dekat dan terang, atau periksa nama kelas model.',
      );
      setTone('warn');
    }
  }

  /**
   * Mode infrared hanya menaikkan kecerahan dan kontras gambar kamera.
   * Browser tidak bisa menyalakan lampu IR pada perangkat.
   */
  function frameSource(video: HTMLVideoElement): HTMLVideoElement | HTMLCanvasElement {
    if (!infraredRef.current) return video;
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

  /**
   * Tahap 1 + 2 saat kamera hidup:
   * - setiap 200 ms cek perubahan piksel kotak fokus (tanpa TensorFlow.js);
   * - objek harus diam 0,6 detik;
   * - lalu prediksi TensorFlow.js satu kali, auto masuk bila keyakinan > 80%;
   * - cooldown 2,5 detik sebelum sensor memantau lagi.
   */
  async function sensorTick() {
    if (!openRef.current || !settings.detectEnabled || camera !== 'live') return;
    const target = videoRef.current;
    const gate = gateRef.current;
    if (!target || !gate || target.readyState < 2 || aiBusyRef.current) return;
    if (!target.videoWidth || !target.videoHeight) return;
    const now = performance.now();
    if (now < cooldownUntilRef.current) return;
    // Produk berfoto dikenali lewat pencocokan titik warna tanpa perlu model
    // Teachable Machine. Model AI tetap dipakai bila sudah siap.
    const photoProducts = products.filter((item) => item.active && Boolean(item.image));
    const modelReady = modelStatus === 'ready';
    if (!photoProducts.length && !modelReady) return;

    const diff = gate.sample(target);
    if (diff >= MOTION_THRESHOLD) {
      lastMotionAtRef.current = now;
      setSensorNote('Gerakan terdeteksi — tahan objek diam di kotak scan…');
      return;
    }
    if (lastMotionAtRef.current <= 0 || now - lastMotionAtRef.current < STILL_WAIT_MS) return;

    // Objek sudah diam: jalankan pengenalan satu kali saja.
    lastMotionAtRef.current = 0;
    aiBusyRef.current = true;
    setPredicting(true);
    setSensorNote('Objek diam — mencocokkan produk satu kali…');
    try {
      const frame = captureFocusFrame(target);
      const focusBox = focusBoxPx(target);
      const pointThreshold = Math.min(0.62, Math.max(0.38, settings.detectThreshold || 0.62));
      let photoMatched: DetectionCandidate[] = [];
      if (photoProducts.length) {
        const pointResult = await recognizeProductsByPoints(frame, photoProducts, {
          threshold: pointThreshold,
        });
        if (!openRef.current) return;
        if (pointResult.detections.length) {
          photoMatched = applyPointDetections(
            pointResult.detections,
            pointResult.ms,
            photoProducts,
            focusBox,
          );
        }
      }
      const photoTop = photoMatched.find((item) => item.product);
      if (photoTop?.product && photoTop.score >= AUTO_ADD_CONFIDENCE) {
        cooldownUntilRef.current = performance.now() + COOLDOWN_MS;
        setSensorNote(
          `Foto produk cocok: ${photoTop.product.name} (${Math.round(photoTop.score * 100)}%) — cooldown ${COOLDOWN_MS / 1000} detik.`,
        );
        pickCandidateRef.current(photoTop);
        return;
      }

      if (modelReady) {
        let prediction: Awaited<ReturnType<typeof predictTeachable>> | null = null;
        try {
          prediction = await predictTeachable(frame);
        } catch (error) {
          const text = (error as Error).message;
          setModelStatus('error');
          setModelError(text);
          if (!photoMatched.length) {
            setMessage(text);
            setTone('warn');
          }
        }
        if (!openRef.current) return;
        if (prediction) {
          const top = prediction.predictions.find((item) => !isBackgroundLabel(item.label));
          if (top && top.score >= AUTO_ADD_CONFIDENCE) {
            const detection: Detection = { ...top, box: focusBox };
            const matched = applyDetections([detection], prediction.ms);
            const candidate = matched.find((item) => item.product);
            if (candidate?.product) {
              cooldownUntilRef.current = performance.now() + COOLDOWN_MS;
              setSensorNote(
                `AI mengenali ${candidate.product.name} (${Math.round(top.score * 100)}%) — cooldown ${COOLDOWN_MS / 1000} detik.`,
              );
              pickCandidateRef.current(candidate);
              return;
            }
            if (photoMatched.length) {
              applyPointDetections(
                photoMatched,
                0,
                photoProducts,
                focusBox,
              );
              setSensorNote(
                `Foto produk paling mirip: ${photoMatched[0].product?.name ?? photoMatched[0].label} (${Math.round(photoMatched[0].score * 100)}%) — di bawah ${Math.round(AUTO_ADD_CONFIDENCE * 100)}%, dekatkan produk lalu tahan diam.`,
              );
              return;
            }
            setMessage(
              `AI mengenali “${top.label}” (${Math.round(top.score * 100)}%) tetapi belum cocok dengan produk. Tambahkan label kelas di produk atau di Pengaturan.`,
            );
            setTone('warn');
          } else if (photoMatched.length) {
            applyPointDetections(photoMatched, 0, photoProducts, focusBox);
            setSensorNote(
              `Foto produk paling mirip: ${photoMatched[0].product?.name ?? photoMatched[0].label} (${Math.round(photoMatched[0].score * 100)}%) — di bawah ${Math.round(AUTO_ADD_CONFIDENCE * 100)}%, dekatkan produk lalu tahan diam.`,
            );
          } else if (top) {
            setSensorNote(
              `Keyakinan ${Math.round(top.score * 100)}% (${top.label}) — di bawah ${Math.round(AUTO_ADD_CONFIDENCE * 100)}%, dekatkan produk lalu tahan diam.`,
            );
          } else {
            setSensorNote('Tidak ada objek yang dikenali. Coba arahkan ke produk lain.');
          }
        }
      } else if (photoMatched.length) {
        applyPointDetections(photoMatched, 0, photoProducts, focusBox);
        setSensorNote(
          `Foto produk paling mirip: ${photoMatched[0].product?.name ?? photoMatched[0].label} (${Math.round(photoMatched[0].score * 100)}%) — di bawah ${Math.round(AUTO_ADD_CONFIDENCE * 100)}%, dekatkan produk lalu tahan diam.`,
        );
      } else if (photoProducts.length) {
        setSensorNote('Tidak ada produk yang cocok. Arahkan kamera ke produk berfoto dan tahan diam.');
      } else {
        setSensorNote('Tidak ada objek yang dikenali. Coba arahkan ke produk lain.');
      }
    } catch (error) {
      const text = (error as Error).message;
      setMessage(text);
      setTone('warn');
    } finally {
      aiBusyRef.current = false;
      setPredicting(false);
      gate.reset();
      if (openRef.current) {
        cooldownUntilRef.current = performance.now() + COOLDOWN_MS;
      }
    }
  }
  sensorTickRef.current = () => void sensorTick();

  /**
   * Scan dari gambar: baca barcode/QR lebih dulu, lalu jalankan prediksi
   * TensorFlow.js satu kali pada gambar bila model tersedia.
   */
  async function detectImage(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage('');
    setSensorNote('');
    candidatesRef.current = [];
    setCandidates([]);
    setDetectInfo('');
    try {
      const { detectBarcodeFromImage } = await import('../lib/imageScan');
      const barcode = await detectBarcodeFromImage(file);
      if (barcode) {
        submit(barcode.code);
        return;
      }

      const photoProducts = products.filter((item) => item.active && Boolean(item.image));
      if (!detectReady && !photoProducts.length) {
        setMessage(
          modelStatus === 'loading'
            ? 'Model Teachable Machine masih dimuat. Coba lagi sebentar.'
            : 'Tidak ada barcode di gambar. Aktifkan Deteksi Objek dan siapkan model Teachable Machine, atau pakai produk yang punya foto untuk pencocokan foto.',
        );
        setTone('warn');
        return;
      }
      const image = await loadImageFile(file);
      let photoMatched: DetectionCandidate[] = [];
      if (photoProducts.length) {
        const pointResult = await recognizeProductsByPoints(image, photoProducts, {
          threshold: Math.min(0.62, Math.max(0.38, settings.detectThreshold || 0.62)),
        });
        if (pointResult.detections.length) {
          photoMatched = applyPointDetections(pointResult.detections, pointResult.ms, photoProducts);
          const photoTop = photoMatched.find((item) => item.product);
          if (photoTop?.product && photoTop.score >= AUTO_ADD_CONFIDENCE) {
            pickCandidateRef.current(photoTop);
            return;
          }
        }
      }
      if (!detectReady) {
        prepareResultMessage(photoMatched);
        return;
      }
      const prediction = await predictTeachable(image);
      const top = prediction.predictions.find((item) => !isBackgroundLabel(item.label));
      if (!top) {
        if (photoMatched.length) {
          prepareResultMessage(photoMatched);
        } else {
          setMessage('Model tidak mengenali objek di gambar.');
          setTone('warn');
        }
        return;
      }
      const detection: Detection = {
        ...top,
        box: { x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight },
      };
      const matched = applyDetections([detection], prediction.ms);
      if (top.score >= AUTO_ADD_CONFIDENCE) {
        const candidate = matched.find((item) => item.product);
        if (candidate?.product) {
          pickCandidateRef.current(candidate);
          return;
        }
      }
      if (photoMatched.length && (matched[0]?.score ?? 0) < AUTO_ADD_CONFIDENCE) {
        prepareResultMessage(photoMatched);
        return;
      }
      prepareResultMessage(matched);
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
        infraredRef.current = false;
        setInfrared(false);
      }
    } catch {
      setMessage('Senter tidak bisa dinyalakan di perangkat ini. Naikkan kecerahan layar atau pakai mode Infrared.');
      setTone('warn');
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('unsupported');
      setMessage(
        'Browser ini tidak menyediakan kamera. Gunakan scanner barcode USB, ketik kode manual, atau uji deteksi lewat gambar.',
      );
      return;
    }
    setCamera('starting');
    setMessage('');
    setSensorNote('');
    try {
      if (needsModel && modelStatus !== 'ready') {
        setModelStatus('loading');
        setModelError('');
        try {
          await loadTeachableModel();
          setModelStatus('ready');
        } catch (err) {
          setModelStatus('error');
          setModelError((err as Error).message);
          setMessage((err as Error).message);
          setTone('warn');
        }
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      if (!openRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      setCamera('live');
      gateRef.current?.reset();
      lastMotionAtRef.current = 0;
      cooldownUntilRef.current = 0;

      const track = stream.getVideoTracks()[0];
      if (track) {
        const caps = track.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchSupported(Boolean(caps?.torch));
        await track
          .applyConstraints({ advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet] })
          .catch(() => undefined);
      }

      // Sensor gerakan mulai menghitung waktu diam dari sekarang supaya
      // produk yang sudah ada di depan kamera tetap terdeteksi tanpa perlu
      // digerakkan dulu.
      lastMotionAtRef.current = performance.now();

      if (mode !== 'object') {
        barcodeTimerRef.current = window.setInterval(() => void scanBarcodeFrame(), 400);
      }
      // Tahap 1: sensor gerakan ringan tiap 200 ms. TensorFlow.js/photo
      // matching tidak dijalankan di sini; hanya saat objek terdeteksi diam.
      if (mode !== 'barcode' && settings.detectEnabled) {
        motionTimerRef.current = window.setInterval(() => sensorTickRef.current(), MOTION_INTERVAL_MS);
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
    candidatesRef.current = [];
    setCandidates([]);
    setDetectInfo('');
    setSensorNote('');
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
            {camera === 'live' && mode !== 'barcode' && settings.detectEnabled && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: `${FOCUS_BOX.x * 100}%`,
                  top: `${FOCUS_BOX.y * 100}%`,
                  width: `${FOCUS_BOX.w * 100}%`,
                  height: `${FOCUS_BOX.h * 100}%`,
                  border: '2px dashed rgba(52, 211, 153, 0.85)',
                  borderRadius: 14,
                  boxSizing: 'border-box',
                  pointerEvents: 'none',
                }}
              />
            )}
            {camera !== 'live' && (
              <div className="scan-placeholder">
                <div className="scan-placeholder-icon">
                  <Icon name="scan" size={30} />
                </div>
                <strong>{mode === 'object' ? 'Pengenalan objek TensorFlow.js' : 'Pemindai kamera'}</strong>
                <span>
                  {mode === 'barcode'
                    ? 'Buka kamera, lalu arahkan ke barcode / QR.'
                    : 'Buka kamera, lalu arahkan produk ke dalam kotak fokus. Sensor gerakan menunggu objek diam, lalu foto produk dan model TensorFlow.js mencocokkan satu kali dan otomatis memasukkan produk bila keyakinan di atas 80%.'}
                </span>
                <span className="scan-ready">
                  {settings.detectEnabled
                    ? photoProductCount > 0 && modelStatus === 'ready'
                      ? `Hybrid gerakan + ${photoProductCount} foto produk + model Teachable siap`
                      : photoProductCount > 0
                        ? `Siap: ${photoProductCount} foto produk${modelStatus === 'loading' ? ' (model AI masih dimuat)' : ' (tanpa model AI)'}`
                        : modelStatus === 'ready'
                          ? 'Hybrid gerakan + TensorFlow.js siap'
                          : modelStatus === 'loading'
                            ? 'Memuat model Teachable Machine…'
                            : 'Model Teachable Machine belum siap'
                    : 'Deteksi objek nonaktif — barcode/manual tetap aktif'}
                </span>
              </div>
            )}
            {camera === 'live' && <span className="scan-line" />}
            {camera === 'live' && infrared && <span className="scan-ir-badge">Infrared • cahaya dinaikkan</span>}
            {camera === 'live' && predicting && <span className="scan-detect-badge">Mencocokkan produk satu kali…</span>}
            {camera === 'live' && !predicting && sensorNote && (
              <span className="scan-detect-badge">{sensorNote}</span>
            )}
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

          {settings.detectEnabled && modelStatus === 'error' && (
            <div className="alert alert-warn scan-detect-missing">
              <Icon name="alert" size={16} />
              <span>
                Model Teachable Machine belum bisa dimuat. Letakkan model.json, metadata.json, dan
                weights.bin di <code>public/models/teachable/</code> atau ubah URL di bagian atas{' '}
                <code>src/lib/teachableModel.ts</code>.{' '}
                {photoProductCount > 0
                  ? `Pencocokan foto produk tetap aktif untuk ${photoProductCount} produk berfoto.`
                  : 'Tambahkan foto pada produk agar bisa dikenali tanpa model AI.'}{' '}
                Barcode dan input manual tetap bisa dipakai.
                {modelError ? ` (${modelError})` : ''}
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
