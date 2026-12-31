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
import { recognizeProductsByPoints } from '../lib/productPoints';
import {
  GESTURE_HINT,
  HAND_CONNECTIONS,
  recognizeHands,
  warmUpGesture,
  type GestureFrame,
  type TrackedHand,
} from '../lib/gesture';

/** Kotak objek di sekitar titik gestur (bukan kotak produk). */
function pointInBox(box: DetectionBox, x: number, y: number, margin = 0.12): boolean {
  const padX = box.w * margin;
  const padY = box.h * margin;
  return x >= box.x - padX && x <= box.x + box.w + padX && y >= box.y - padY && y <= box.y + box.h + padY;
}

/** Gambar 21 titik sendi tangan + sorotan objek yang ditunjuk di atas kamera. */
function drawGestureOverlay(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  frame: GestureFrame,
  targetBox: DetectionBox | null,
  targetLabel: string,
  animate: boolean,
): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 2 || height < 2) return;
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
  const pulse = animate ? 0.7 + 0.3 * Math.sin(performance.now() / 240) : 0.9;

  if (targetBox) {
    const bx = targetBox.x * scale + offsetX;
    const by = targetBox.y * scale + offsetY;
    const bw = targetBox.w * scale;
    const bh = targetBox.h * scale;
    ctx.beginPath();
    ctx.roundRect(bx - 3, by - 3, bw + 6, bh + 6, 10);
    ctx.fillStyle = `rgba(52, 211, 153, ${0.12 * pulse})`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(52, 211, 153, ${0.65 + 0.35 * pulse})`;
    ctx.stroke();
    if (targetLabel) {
      const text = targetLabel.length > 22 ? `${targetLabel.slice(0, 21)}…` : targetLabel;
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      const textWidth = ctx.measureText(text).width;
      const tagX = Math.max(4, Math.min(width - textWidth - 18, bx));
      const tagY = Math.max(24, by - 8);
      ctx.beginPath();
      ctx.roundRect(tagX, tagY - 16, textWidth + 14, 20, 7);
      ctx.fillStyle = 'rgba(6, 78, 59, 0.92)';
      ctx.fill();
      ctx.fillStyle = '#ecfdf5';
      ctx.fillText(text, tagX + 7, tagY - 2);
    }
  }

  for (const hand of frame.hands) {
    const points = hand.landmarks.map((point) => ({
      x: point.x * videoWidth * scale + offsetX,
      y: point.y * videoHeight * scale + offsetY,
    }));
    const active = hand.kind === 'point' || hand.kind === 'pinch';
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = active ? 'rgba(103, 232, 249, 0.85)' : 'rgba(125, 211, 252, 0.5)';
    ctx.beginPath();
    for (const [from, to] of HAND_CONNECTIONS) {
      const a = points[from];
      const b = points[to];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    const tips = new Set([4, 8, 12, 16, 20]);
    points.forEach((point, index) => {
      const radius = tips.has(index) ? 3.6 : index === 0 ? 3.2 : 2.4;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius + 1.4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8, 15, 30, 0.55)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = active && (index === 8 || index === 4) ? `rgba(52, 211, 153, ${0.8 + 0.2 * pulse})` : `rgba(224, 242, 254, ${0.75 + 0.25 * pulse})`;
      ctx.fill();
    });

    // Garis putus-putus antara jempol dan telunjuk menandai posisi cubitan.
    if (hand.kind === 'pinch' && points[4] && points[8]) {
      ctx.beginPath();
      ctx.moveTo(points[4].x, points[4].y);
      ctx.lineTo(points[8].x, points[8].y);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = `rgba(52, 211, 153, ${0.75 + 0.25 * pulse})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (hand.tip && active) {
      const tipX = hand.tip.x * videoWidth * scale + offsetX;
      const tipY = hand.tip.y * videoHeight * scale + offsetY;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 9 + (animate ? 2 * pulse : 0), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(52, 211, 153, ${0.55 + 0.4 * pulse})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tipX - 13, tipY);
      ctx.lineTo(tipX + 13, tipY);
      ctx.moveTo(tipX, tipY - 13);
      ctx.lineTo(tipX, tipY + 13);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
}

/** Gambar kisi titik-titik produk di atas kamera untuk tiap kandidat. */
function drawProductPoints(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  boxes: DetectionBox[],
  active: number | null,
  animate: boolean,
): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 2 || height < 2) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const videoWidth = video.videoWidth || width;
  const videoHeight = video.videoHeight || height;
  const scale = Math.max(width / videoWidth, height / videoHeight);
  const offsetX = (width - videoWidth * scale) / 2;
  const offsetY = (height - videoHeight * scale) / 2;
  const now = performance.now();
  const cols = 5;
  const rows = 5;

  boxes.forEach((box, index) => {
    const bx = box.x * scale + offsetX;
    const by = box.y * scale + offsetY;
    const bw = box.w * scale;
    const bh = box.h * scale;
    const isActive = active === index;
    const pulse = animate ? 0.72 + 0.28 * Math.sin(now / 260 + index) : 0.9;
    const color = isActive ? '52, 211, 153' : '251, 191, 36';

    // Bingkai sudut tipis.
    ctx.strokeStyle = `rgba(${color}, ${0.55 + 0.35 * pulse})`;
    ctx.lineWidth = isActive ? 2 : 1.4;
    const corner = Math.min(16, bw * 0.2, bh * 0.2);
    ctx.beginPath();
    ctx.moveTo(bx, by + corner);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + corner, by);
    ctx.moveTo(bx + bw - corner, by);
    ctx.lineTo(bx + bw, by);
    ctx.lineTo(bx + bw, by + corner);
    ctx.moveTo(bx + bw, by + bh - corner);
    ctx.lineTo(bx + bw, by + bh);
    ctx.lineTo(bx + bw - corner, by + bh);
    ctx.moveTo(bx + corner, by + bh);
    ctx.lineTo(bx, by + bh);
    ctx.lineTo(bx, by + bh - corner);
    ctx.stroke();

    const points: { x: number; y: number }[] = [];
    for (let gy = 0; gy < rows; gy += 1) {
      for (let gx = 0; gx < cols; gx += 1) {
        const px = bx + ((gx + 0.5) / cols) * bw;
        const py = by + ((gy + 0.5) / rows) * bh;
        points.push({ x: px, y: py });
      }
    }
    // Garis penghubung kisi.
    ctx.beginPath();
    for (let gy = 0; gy < rows; gy += 1) {
      for (let gx = 0; gx < cols; gx += 1) {
        const p = points[gy * cols + gx];
        if (gx < cols - 1) {
          const q = points[gy * cols + gx + 1];
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
        }
        if (gy < rows - 1) {
          const q = points[(gy + 1) * cols + gx];
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
        }
      }
    }
    ctx.strokeStyle = `rgba(${color}, 0.28)`;
    ctx.lineWidth = 1;
    ctx.stroke();
    // Titik-titik produk berdenyut bergantian.
    points.forEach((point, order) => {
      const wave = animate ? 0.6 + 0.4 * Math.sin(now / 300 - order * 0.45) : 0.85;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(6, 10, 20, 0.45)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(point.x, point.y, isActive ? 2.3 : 1.7, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${color}, ${(0.6 + 0.4 * wave) * (isActive ? 1 : 0.75)})`;
      ctx.fill();
    });
  });
}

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
  { id: 'auto', label: 'Auto', hint: 'Barcode + titik produk + infrared' },
  { id: 'barcode', label: 'Barcode', hint: 'QR / barcode saja' },
  { id: 'object', label: 'Objek', hint: 'Titik produk & gesture' },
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
  const pointTimerRef = useRef<number | null>(null);
  const detectBusyRef = useRef(false);
  const pointBusyRef = useRef(false);
  const infraredRef = useRef(false);
  const detectFileRef = useRef<HTMLInputElement>(null);
  const scanBusyRef = useRef(false);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gestureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const boxesRef = useRef<DetectionBox[]>([]);
  const candidatesRef = useRef<DetectionCandidate[]>([]);
  const gestureTargetRef = useRef<number | null>(null);
  const pinchHeldRef = useRef(false);
  const pinchFramesRef = useRef(0);
  const lastPickRef = useRef(0);
  const pickCandidateRef = useRef<(candidate: DetectionCandidate) => void>(() => undefined);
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
  const [gestureOn, setGestureOn] = useState(false);
  const [gestureStatus, setGestureStatus] = useState<'off' | 'loading' | 'ready' | 'error'>('off');
  const [gestureLabel, setGestureLabel] = useState('');
  const [gestureTarget, setGestureTarget] = useState<number | null>(null);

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
    setGestureOn(false);
    setGestureStatus('off');
    setGestureLabel('');
    setGestureTarget(null);
    gestureTargetRef.current = null;
    candidatesRef.current = [];
    pinchHeldRef.current = false;
    pinchFramesRef.current = 0;
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settings.detectEnabled]);

  useEffect(() => {
    infraredRef.current = infrared;
  }, [infrared]);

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

  // Gesture recognition: titik-titik sendi tangan digambar di atas kamera. Titik
  // ujung telunjuk memilih kotak objek yang ditunjuk; cubitan memilih produknya.
  useEffect(() => {
    if (!gestureOn || camera !== 'live') return;
    const video = videoRef.current;
    const canvas = gestureCanvasRef.current;
    if (!video || !canvas) return;
    let cancelled = false;
    let frameBusy = false;
    let timer: number | null = null;
    setGestureStatus('loading');

    const targetFor = (hand: TrackedHand, currentVideo: HTMLVideoElement): number | null => {
      if (!hand.tip) return null;
      const px = hand.tip.x * currentVideo.videoWidth;
      const py = hand.tip.y * currentVideo.videoHeight;
      const list = candidatesRef.current;
      const inside = list.findIndex((candidate) => pointInBox(candidate.box, px, py));
      if (inside >= 0) return inside;
      // Toleransi bila ujung jari sedikit meleset dari kotak: ambil yang terdekat.
      const reach = Math.hypot(currentVideo.videoWidth, currentVideo.videoHeight) * 0.16;
      let best = -1;
      let bestDistance = reach;
      list.forEach((candidate, index) => {
        const distance = Math.hypot(
          candidate.box.x + candidate.box.w / 2 - px,
          candidate.box.y + candidate.box.h / 2 - py,
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      });
      return best >= 0 ? best : null;
    };

    const tick = async () => {
      const currentVideo = videoRef.current;
      const currentCanvas = gestureCanvasRef.current;
      if (cancelled || frameBusy || !currentVideo || !currentCanvas || currentVideo.readyState < 2) return;
      if (!currentVideo.videoWidth || !currentVideo.videoHeight) return;
      frameBusy = true;
      try {
        const frame = await recognizeHands(currentVideo, performance.now());
        if (cancelled) return;
        const pointHand = frame.hands.find((hand) => hand.kind === 'point');
        const pinchHand = frame.hands.find((hand) => hand.kind === 'pinch');
        let target: number | null = null;
        // Utamakan titik cubitan; bila tidak ada, pakai ujung telunjuk.
        if (pinchHand) target = targetFor(pinchHand, currentVideo);
        if (target === null && pointHand) target = targetFor(pointHand, currentVideo);

        if (gestureTargetRef.current !== target) {
          gestureTargetRef.current = target;
          setGestureTarget(target);
        }
        const nextLabel = frame.hands.length
          ? frame.hands
              .map((hand) => (hand.side ? `${hand.name} (${hand.side})` : hand.name))
              .join(' • ')
          : '';
        setGestureLabel((previous) => (previous === nextLabel ? previous : nextLabel));

        const candidate = target !== null ? candidatesRef.current[target] : undefined;
        const targetBox = candidate?.box ?? null;
        drawGestureOverlay(
          currentCanvas,
          currentVideo,
          frame,
          targetBox,
          candidate ? candidate.product?.name ?? candidate.label : '',
          settings.animationsEnabled,
        );

        // Cubit = klik: harus bertahan 2 bingkai agar tidak terpicu getaran
        // jari, lalu pilih produk sekali per cubitan sampai jari dilepas.
        if (pinchHand) {
          pinchFramesRef.current += 1;
          if (pinchFramesRef.current >= 2 && !pinchHeldRef.current) {
            pinchHeldRef.current = true;
            const now = performance.now();
            if (candidate?.product && now - lastPickRef.current > 1400) {
              lastPickRef.current = now;
              pickCandidateRef.current(candidate);
            } else if (candidate && !candidate.product) {
              setMessage(`Objek ${candidate.label} belum terhubung ke produk. Tambahkan label kelas di produk atau di Pengaturan.`);
              setTone('warn');
            }
          }
        } else {
          pinchHeldRef.current = false;
          pinchFramesRef.current = 0;
        }
      } catch (error) {
        if (cancelled) return;
        setGestureStatus('error');
        setGestureOn(false);
        setGestureLabel('');
        setGestureTarget(null);
        gestureTargetRef.current = null;
        setMessage((error as Error).message);
        setTone('warn');
      } finally {
        frameBusy = false;
      }
    };

    void warmUpGesture()
      .then(() => {
        if (cancelled) return;
        setGestureStatus('ready');
        timer = window.setInterval(() => void tick(), 70);
      })
      .catch((error) => {
        if (cancelled) return;
        setGestureStatus('error');
        setGestureOn(false);
        setMessage((error as Error).message);
        setTone('warn');
      });

    return () => {
      cancelled = true;
      if (timer !== null) window.clearInterval(timer);
      pinchHeldRef.current = false;
      pinchFramesRef.current = 0;
      gestureTargetRef.current = null;
      setGestureTarget(null);
      setGestureLabel((previous) => (previous ? '' : previous));
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [gestureOn, camera, settings.animationsEnabled]);

  // Titik-titik produk (point-grid) digambar di atas kamera untuk kandidat
  // yang sedang dikenali, termasuk tanpa model Deteksi Objek.
  useEffect(() => {
    if (camera !== 'live') return undefined;
    const canvas = pointsCanvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return undefined;
    let raf = 0;
    const draw = () => {
      const currentVideo = videoRef.current;
      const currentCanvas = pointsCanvasRef.current;
      if (!currentVideo || !currentCanvas) return;
      drawProductPoints(
        currentCanvas,
        currentVideo,
        candidatesRef.current.map((candidate) => candidate.box),
        gestureTargetRef.current,
        settings.animationsEnabled,
      );
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [camera, settings.animationsEnabled, candidates.length, gestureTarget]);

  function toggleGesture() {
    if (gestureOn) {
      setGestureOn(false);
      setGestureStatus('off');
      setGestureLabel('');
      setGestureTarget(null);
      gestureTargetRef.current = null;
      pinchHeldRef.current = false;
      pinchFramesRef.current = 0;
    } else {
      setGestureOn(true);
    }
  }

  function stopCamera() {
    boxesRef.current = [];
    candidatesRef.current = [];
    pointBusyRef.current = false;
    if (pointTimerRef.current !== null) {
      window.clearInterval(pointTimerRef.current);
      pointTimerRef.current = null;
    }
    gestureTargetRef.current = null;
    pinchHeldRef.current = false;
    pinchFramesRef.current = 0;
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
  pickCandidateRef.current = pickCandidate;

  function detectionSettings(labels = settings.detectLabels) {
    return {
      threshold: settings.detectThreshold,
      normalize: settings.detectNormalize,
      background: settings.detectBackground,
      labels,
    };
  }

  function applyDetections(detections: Detection[], ms: number, origin: 'model' | 'points' = 'model') {
    boxesRef.current = detections.map((detection) => detection.box);
    const matched = matchDetections(detections, products).slice(0, 4);
    candidatesRef.current = matched;
    setCandidates(matched);
    const sourceLabel = origin === 'points' ? 'titik produk' : 'objek';
    setDetectInfo(
      detections.length ? `${detections.length} ${sourceLabel} • ${Math.round(ms)} ms` : '',
    );
    if (!detections.length) {
      setMessage('Belum ada objek yang dikenali. Dekatkan produk ke kamera atau turunkan ambang di Pengaturan.');
      setTone('warn');
    } else if (matched.some((candidate) => candidate.product)) {
      setMessage(
        origin === 'points'
          ? 'Titik produk mengenali kandidat. Arahkan gestur lalu cubit, atau tekan “Tambah”.'
          : '',
      );
      if (origin === 'points') setTone('success');
      else setMessage('');
    } else {
      setMessage(
        `Objek terdeteksi (${detections[0].label}) tetapi belum cocok dengan produk. Tambahkan label kelas di produk atau di Pengaturan.`,
      );
      setTone('warn');
    }
    return matched;
  }

  /** Scan titik-titik produk tanpa model Deteksi Objek (bingkai kamera). */
  async function scanPointsFrame() {
    const target = videoRef.current;
    if (!target || target.readyState < 2 || pointBusyRef.current) return null;
    pointBusyRef.current = true;
    try {
      const source = frameSource(target);
      const result = await recognizeProductsByPoints(source, products, {
        threshold: Math.min(0.62, Math.max(0.38, settings.detectThreshold || 0.55)),
      });
      if (!result.detections.length) return null;
      return applyDetections(result.detections, result.ms, 'points');
    } catch {
      return null;
    } finally {
      pointBusyRef.current = false;
    }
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
      const text = (error as Error).message;
      setMessage(text);
      setTone('warn');
      // Hanya kesalahan tetap (kunci, saldo, model, label) yang menghentikan
      // deteksi. Gangguan jaringan sesaat dicoba lagi pada putaran berikutnya.
      const permanent = /Kunci API|Saldo API|Belum ada produk aktif|Daftar label|Belum ada model/i.test(text);
      if (permanent && detectTimerRef.current !== null) {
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

      const image = await loadImageFile(file);
      // Titik-titik produk: cocokkan gambar dengan foto/emoji produk tanpa
      // perlu model Deteksi Objek.
      const points = await recognizeProductsByPoints(image, products, {
        threshold: Math.min(0.62, Math.max(0.38, settings.detectThreshold || 0.55)),
      }).catch(() => ({ detections: [], ms: 0 }));
      if (points.detections.length) {
        prepareResultMessage(applyDetections(points.detections, points.ms, 'points'));
        return;
      }

      if (!detectReady) {
        setMessage(
          runtime === 'deepseek'
            ? 'Tidak ada barcode atau titik produk yang cocok di gambar. Isi kunci API DeepSeek di Pengaturan → Deteksi Objek untuk mencoba AI.'
            : 'Tidak ada barcode atau titik produk yang cocok di gambar. Pastikan produk punya foto/emoji yang jelas, atau unggah model deteksi di Pengaturan → Deteksi Objek.',
        );
        setTone('warn');
        return;
      }
      if (runtime !== 'model') {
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
        infraredRef.current = false;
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
    setCamera('starting');
    setMessage('');
    // Mode Auto selalu memakai infrared (kecerahan dinaikkan + kisi titik).
    if (mode === 'auto') {
      infraredRef.current = true;
      setInfrared(true);
    }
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
      // Titik produk berjalan di mode Auto & Objek walau mesin deteksi objek
      // tidak aktif, jadi kamera tetap bisa mengenali produk dari fotonya.
      if (mode !== 'barcode') {
        void scanPointsFrame();
        pointTimerRef.current = window.setInterval(() => void scanPointsFrame(), 1100);
      }
    } catch {
      setCamera('error');
      if (mode === 'auto') {
      infraredRef.current = false;
      setInfrared(false);
    }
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
    boxesRef.current = [];
    if (next === 'barcode') {
      setGestureOn(false);
      setGestureStatus('off');
      setGestureLabel('');
      setGestureTarget(null);
      gestureTargetRef.current = null;
      pinchHeldRef.current = false;
      pinchFramesRef.current = 0;
    }
    if (camera === 'live') {
      stopCamera();
      setMessage('Mode diubah. Tekan “Buka Kamera & Scan” untuk memindai lagi.');
    }
  }

  if (!open) return null;
  const activeMode = MODES.find((item) => item.id === mode) ?? MODES[0];
  const gestureTargetCandidate = gestureTarget !== null ? candidates[gestureTarget] : undefined;
  const gestureTargetName = gestureTargetCandidate
    ? gestureTargetCandidate.product?.name ?? gestureTargetCandidate.label
    : '';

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
            {camera === 'live' && <canvas ref={pointsCanvasRef} className="scan-points-canvas" aria-hidden="true" />}
            {camera === 'live' && gestureOn && (
              <canvas ref={gestureCanvasRef} className="scan-gesture-canvas" aria-hidden="true" />
            )}
            {camera !== 'live' && (
              <div className="scan-placeholder">
                <div className="scan-placeholder-icon">
                  <Icon name="scan" size={30} />
                </div>
                <strong>{mode === 'object' ? 'Pengenalan titik produk' : 'Pemindai kamera'}</strong>
                <span>
                  {mode === 'object'
                    ? 'Buka kamera, lalu arahkan ke produk. Titik-titik warna produk dikenali otomatis tanpa model Deteksi Objek. Arahkan telunjuk lalu cubit untuk memilih produk.'
                    : 'Buka kamera, lalu arahkan ke barcode / QR atau produk. Mode Auto memakai infrared otomatis dan mengenali produk lewat titik-titik warna walau Deteksi Objek nonaktif.'}
                </span>
                <span className="scan-ready">
                  {detectReady ? `${detectionLabel()} + titik produk aktif` : 'Titik produk aktif'}
                </span>
              </div>
            )}
            {camera === 'live' && <span className="scan-line" />}
            {camera === 'live' && infrared && <span className="scan-ir-badge">Infrared • cahaya dinaikkan</span>}
            {camera === 'live' && detecting && <span className="scan-detect-badge">Mendeteksi objek…</span>}
            {camera === 'live' && gestureOn && (
              <span className="scan-gesture-badge">
                {gestureStatus === 'loading'
                  ? 'Memuat gesture…'
                  : gestureLabel
                    ? `Gesture: ${gestureLabel}${gestureTargetName ? ` → ${gestureTargetName}` : ''}`
                    : 'Gesture: arahkan tangan ke kamera'}
              </span>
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
            <button
              className={`btn ${gestureOn ? 'btn-soft' : 'btn-ghost'}`}
              type="button"
              aria-pressed={gestureOn}
              onClick={toggleGesture}
              disabled={gestureStatus === 'loading' || mode === 'barcode'}
              title={
                mode === 'barcode'
                  ? 'Gesture titik produk aktif di mode Auto atau Objek.'
                  : 'Tampilkan titik-titik sendi tangan (gesture recognition). Arahkan telunjuk ke produk yang ditandai titik-titik, lalu cubit untuk memilihnya.'
              }
            >
              <Icon name="fingerprint" size={15} />{' '}
              {gestureOn ? (gestureStatus === 'loading' ? 'Memuat gesture…' : 'Gesture aktif') : 'Gesture'}
            </button>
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

          {gestureOn && (
            <div className="hint-box scan-gesture-hint">
              <Icon name="fingerprint" size={15} />
              <span>
                {gestureStatus === 'loading'
                  ? 'Menyiapkan gesture recognition (pustaka + model titik tangan)…'
                  : GESTURE_HINT}
              </span>
            </div>
          )}

          {!detectReady && (
            <div className="alert alert-warn scan-detect-missing">
              <Icon name="alert" size={16} />
              <span>
                Barcode, scan gambar, dan pengenalan titik-titik produk tetap bisa dipakai tanpa Deteksi Objek.{' '}
                {mode === 'auto'
                  ? 'Mode Auto otomatis memakai infrared dan mencocokkan produk dari foto/emojinya. Gesture titik produk juga aktif.'
                  : 'Gesture titik produk tetap bisa dipakai. Model deteksi objek hanya menambah pengenalan kelas.'}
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
                <div className={`scan-detect-row ${candidate.product ? '' : 'no-match'}${gestureTarget === index ? ' gesture-target' : ''}`} key={`${candidate.label}-${index}`}>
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
                      {gestureTarget === index ? ' • ditunjuk gestur' : ''}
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
