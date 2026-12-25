import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import {
  chartCssColor,
  defaultFormat,
  type Chart3DSlice,
  type Chart3DSpec,
} from '../lib/chart3d';

type LegendItem = { label: string; value?: string; color: string };

function toColor(input: string | undefined, fallback = '#a84e1c'): THREE.Color {
  const normalized = chartCssColor(input, fallback);
  const color = new THREE.Color();
  try {
    color.setStyle(normalized);
  } catch {
    color.set(fallback);
  }
  return color;
}

/** Label teks sebagai sprite (selalu menghadap kamera). */
function makeLabel(
  text: string,
  options: { color?: string; size?: number; bold?: boolean; maxChars?: number; height?: number } = {},
): THREE.Sprite {
  const { color = '#e2e8f0', size = 38, bold = true, maxChars = 24, height = 0.4 } = options;
  const clean = (text ?? '').trim() || '—';
  const shown = clean.length > maxChars ? `${clean.slice(0, maxChars - 1)}…` : clean;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${bold ? 700 : 500} ${size}px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
  let textWidth = shown.length * size * 0.6;
  if (ctx) {
    ctx.font = font;
    textWidth = ctx.measureText(shown).width;
  }
  const pad = 14;
  canvas.width = Math.max(8, Math.ceil(textWidth + pad * 2));
  canvas.height = Math.ceil(size + pad * 2);
  if (ctx) {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(shown, canvas.width / 2, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  const ratio = canvas.width / Math.max(1, canvas.height);
  sprite.scale.set(Math.min(3.4, ratio * height), height, 1);
  return sprite;
}

/** Pusatkan & skalakan isi chart supaya muat di kamera. */
function fitContent(content: THREE.Group): void {
  content.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(content);
  // Sprite label tidak selalu masuk hitungan Box3; sertakan agar teks tidak terpotong.
  content.traverse((child) => {
    if (child instanceof THREE.Sprite) {
      const halfW = child.scale.x / 2;
      const halfH = child.scale.y / 2;
      box.expandByPoint(
        new THREE.Vector3(child.position.x - halfW, child.position.y - halfH, child.position.z),
      );
      box.expandByPoint(
        new THREE.Vector3(child.position.x + halfW, child.position.y + halfH, child.position.z),
      );
    }
  });
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = Math.min(
    9.4 / Math.max(size.x, 0.001),
    5.4 / Math.max(size.y, 0.001),
    4.2 / Math.max(size.z, 0.001),
    1.9,
  );
  content.scale.setScalar(scale);
  content.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
}

function buildBars(
  spec: Extract<Chart3DSpec, { kind: 'bar' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const data = spec.data;
  if (!data.length) return;
  const max = Math.max(...data.map((item) => Math.abs(item.value)), 1);
  const count = data.length;
  const step = Math.min(1.25, 9 / count);
  const barWidth = Math.min(0.72, step * 0.6);
  data.forEach((item, index) => {
    const height = 0.35 + (Math.abs(item.value) / max) * 4;
    const color = toColor(item.color, '#a84e1c');
    const muted = Boolean(item.muted);
    const material = new THREE.MeshStandardMaterial({
      color: muted ? new THREE.Color('#64748b') : color,
      roughness: 0.34,
      metalness: 0.22,
      emissive: (muted ? new THREE.Color('#64748b') : color).clone().multiplyScalar(0.1),
      transparent: muted,
      opacity: muted ? 0.6 : 1,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(barWidth, height, barWidth), material);
    const x = (index - (count - 1) / 2) * step;
    mesh.position.set(x, height / 2, 0);
    content.add(mesh);

    const topLabel = makeLabel(format(item.value), { color: '#f8fafc', size: 32, bold: true, maxChars: 14 });
    topLabel.position.set(x, height + 0.36, 0);
    content.add(topLabel);

    const bottomLabel = makeLabel(item.label, { color: '#cbd5e1', size: 30, bold: false, maxChars: 12 });
    bottomLabel.position.set(x, -0.4, 0.12);
    content.add(bottomLabel);
  });
}

function buildLines(
  spec: Extract<Chart3DSpec, { kind: 'line' | 'diff' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const labels = spec.labels;
  const series = spec.series;
  const all = series.flatMap((item) =>
    item.values.filter((value): value is number => value !== null),
  );
  const max = Math.max(1, spec.maxValue ?? 0, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const width = 9;
  const xOf = (index: number) =>
    (index / Math.max(1, labels.length - 1) - 0.5) * width;
  const yOf = (value: number) => ((value - min) / span) * 4 - 1.4;
  const zGap = series.length > 1 ? 1.25 : 0;
  const baseline = -1.4;

  series.forEach((item, seriesIndex) => {
    const color = toColor(item.color, '#2563eb');
    const z =
      series.length > 1 ? (seriesIndex - (series.length - 1) / 2) * zGap : 0;
    const segments: { x: number; y: number; index: number }[][] = [];
    let current: { x: number; y: number; index: number }[] = [];
    item.values.forEach((value, index) => {
      if (value === null) {
        if (current.length) segments.push(current);
        current = [];
        return;
      }
      current.push({ x: xOf(index), y: yOf(value), index });
    });
    if (current.length) segments.push(current);

    segments.forEach((segment) => {
      const points = segment.map((point) => new THREE.Vector3(point.x, point.y, z));
      if (points.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
        const tube = new THREE.TubeGeometry(
          curve,
          Math.max(24, points.length * 12),
          item.dashed ? 0.045 : 0.065,
          8,
          false,
        );
        const material = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.28,
          metalness: 0.22,
          emissive: color.clone().multiplyScalar(0.18),
          transparent: Boolean(item.dashed),
          opacity: item.dashed ? 0.72 : 1,
        });
        content.add(new THREE.Mesh(tube, material));

        // Dinding area transparan di bawah garis.
        if (item.area || spec.kind === 'diff' || series.length === 1) {
          const samples = curve.getPoints(Math.max(20, points.length * 10));
          const positions: number[] = [];
          for (let i = 0; i < samples.length - 1; i += 1) {
            const a = samples[i];
            const b = samples[i + 1];
            positions.push(
              a.x, baseline, a.z,
              b.x, baseline, b.z,
              a.x, a.y, a.z,
              b.x, baseline, b.z,
              b.x, b.y, b.z,
              a.x, a.y, a.z,
            );
          }
          const ribbon = new THREE.BufferGeometry();
          ribbon.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
          ribbon.computeVertexNormals();
          const ribbonMat = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: item.dashed ? 0.06 : spec.kind === 'diff' ? 0.14 : 0.12,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          content.add(new THREE.Mesh(ribbon, ribbonMat));
        }
      }

      segment.forEach((point) => {
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.095, 14, 12),
          new THREE.MeshStandardMaterial({
            color,
            roughness: 0.25,
            metalness: 0.2,
            emissive: color.clone().multiplyScalar(0.35),
          }),
        );
        dot.position.set(point.x, point.y, z + 0.01);
        content.add(dot);

        const value = item.values[point.index];
        if (value !== null && ((series.length === 1 && segment.length <= 8) || spec.kind === 'diff')) {
          if (segment.length <= 9) {
            const valueLabel = makeLabel(format(value), {
              color: '#e2e8f0',
              size: 28,
              bold: false,
              maxChars: 14,
              height: 0.34,
            });
            valueLabel.position.set(point.x, point.y + 0.34, z + 0.05);
            content.add(valueLabel);
          }
        }
      });
    });
  });

  // Label sumbu X di depan chart.
  const step = Math.max(1, Math.ceil(labels.length / 8));
  labels.forEach((label, index) => {
    if (index % step !== 0 && index !== labels.length - 1) return;
    const axisLabel = makeLabel(label, {
      color: '#94a3b8',
      size: 28,
      bold: false,
      maxChars: 10,
      height: 0.34,
    });
    axisLabel.position.set(xOf(index), baseline - 0.65, series.length > 1 ? 1.3 : 0.2);
    content.add(axisLabel);
  });
}

function buildPie(
  spec: Extract<Chart3DSpec, { kind: 'pie' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const slices = spec.slices.filter((slice) => slice.value > 0);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (!total) return;
  const outer = 2.7;
  const inner = 1.05;
  const depth = 0.72;
  const startAngle = Math.PI / 2;
  let cursor = startAngle;

  slices.forEach((slice) => {
    const share = slice.value / total;
    const angle = share * Math.PI * 2;
    const endAngle = cursor - angle;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outer, cursor, endAngle, true);
    shape.absarc(0, 0, inner, endAngle, cursor, false);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: Math.max(10, Math.ceil(share * 54)),
    });
    geometry.rotateX(-Math.PI / 2);
    const color = toColor(slice.color, '#a84e1c');
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.32,
      metalness: 0.2,
      emissive: color.clone().multiplyScalar(0.1),
    });
    content.add(new THREE.Mesh(geometry, material));

    if (slices.length <= 8 || share >= 0.06) {
      const mid = (cursor + endAngle) / 2;
      const label = makeLabel(`${slice.label} ${(share * 100).toFixed(0)}%`, {
        color: '#e2e8f0',
        size: 30,
        bold: false,
        maxChars: 16,
        height: 0.36,
      });
      label.position.set(Math.cos(mid) * (outer + 0.75), 0.95, -Math.sin(mid) * (outer + 0.75));
      content.add(label);
    }
    cursor = endAngle;
  });

  const totalLabel = makeLabel(format(total), {
    color: '#f8fafc',
    size: 44,
    bold: true,
    maxChars: 16,
    height: 0.48,
  });
  totalLabel.position.set(0, 1.75, 0);
  content.add(totalLabel);
  const captionLabel = makeLabel('TOTAL', {
    color: '#94a3b8',
    size: 26,
    bold: true,
    maxChars: 10,
    height: 0.32,
  });
  captionLabel.position.set(0, 2.3, 0);
  content.add(captionLabel);
}

function buildRadial(
  spec: Extract<Chart3DSpec, { kind: 'radial' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const slices = spec.slices.filter((slice) => slice.value > 0);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (!total) return;
  const count = slices.length;
  const outer = 2.75;
  const ringStep = Math.max(0.34, (outer - 0.75) / Math.max(1, count));
  const tube = Math.min(0.15, ringStep * 0.34);
  let cursor = Math.PI / 2;

  slices.forEach((slice, index) => {
    const share = slice.value / total;
    const angle = share * Math.PI * 2;
    const radius = outer - index * ringStep;
    const color = toColor(slice.color, '#a84e1c');

    const baseGeometry = new THREE.TorusGeometry(radius, tube * 0.5, 8, 64);
    baseGeometry.rotateX(-Math.PI / 2);
    const baseMaterial = new THREE.MeshStandardMaterial({
      color: '#334155',
      transparent: true,
      opacity: 0.4,
      roughness: 0.7,
    });
    const baseMesh = new THREE.Mesh(baseGeometry, baseMaterial);
    baseMesh.position.y = 0.1;
    content.add(baseMesh);

    const arcGeometry = new THREE.TorusGeometry(
      radius,
      tube,
      12,
      Math.max(10, Math.ceil(share * 90)),
      angle,
    );
    arcGeometry.rotateZ(cursor);
    arcGeometry.rotateX(-Math.PI / 2);
    const arcMaterial = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.3,
      metalness: 0.22,
      emissive: color.clone().multiplyScalar(0.18),
    });
    const arcMesh = new THREE.Mesh(arcGeometry, arcMaterial);
    arcMesh.position.y = 0.18;
    content.add(arcMesh);

    const endPoint = new THREE.Mesh(
      new THREE.SphereGeometry(tube * 1.15, 12, 10),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color.clone().multiplyScalar(0.4),
        roughness: 0.25,
      }),
    );
    endPoint.position.set(Math.cos(cursor) * radius, 0.18, -Math.sin(cursor) * radius);
    content.add(endPoint);

    if (count <= 8) {
      const mid = cursor - angle / 2;
      const label = makeLabel(`${slice.label} ${(share * 100).toFixed(0)}%`, {
        color: '#e2e8f0',
        size: 28,
        bold: false,
        maxChars: 16,
        height: 0.34,
      });
      label.position.set(
        Math.cos(mid) * (radius + 0.55),
        0.75,
        -Math.sin(mid) * (radius + 0.55),
      );
      content.add(label);
    }
    cursor -= angle;
  });

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.35, 32),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.3 }),
  );
  hub.position.y = 0.25;
  content.add(hub);
  const totalLabel = makeLabel(format(total), {
    color: '#f8fafc',
    size: 36,
    bold: true,
    maxChars: 14,
    height: 0.44,
  });
  totalLabel.position.set(0, 1.35, 0);
  content.add(totalLabel);
}

function buildGauge(
  spec: Extract<Chart3DSpec, { kind: 'gauge' }>,
  content: THREE.Group,
): void {
  const slices = spec.slices;
  if (!slices.length) return;
  const max = Math.max(...slices.map((slice) => Math.max(0, slice.value)), 1);
  const ticksPer = 7;
  const span = Math.PI;
  const slot = span / slices.length;
  const radius = 2.75;
  let bestIndex = 0;
  slices.forEach((slice, index) => {
    if (slice.value > slices[bestIndex].value) bestIndex = index;
  });

  slices.forEach((slice, sliceIndex) => {
    const share = Math.max(0, slice.value) / max;
    const filledCount = share > 0 ? Math.max(1, Math.round(share * ticksPer)) : 0;
    const color = toColor(slice.color, '#a84e1c');
    for (let tick = 0; tick < ticksPer; tick += 1) {
      const filled = tick < filledCount;
      const angle = sliceIndex * slot + ((tick + 0.5) / ticksPer) * slot;
      const x = -Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const height = filled ? 0.45 + share * 3 : 0.32;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, height, 0.36),
        new THREE.MeshStandardMaterial({
          color: filled ? color : new THREE.Color('#334155'),
          roughness: 0.35,
          metalness: 0.2,
          emissive: filled ? color.clone().multiplyScalar(0.16) : new THREE.Color('#000000'),
          transparent: !filled,
          opacity: filled ? 1 : 0.55,
        }),
      );
      mesh.position.set(x, height / 2, z);
      mesh.rotation.y = Math.PI / 2 - angle;
      content.add(mesh);
    }
    const centerAngle = (sliceIndex + 0.5) * slot;
    const label = makeLabel(slice.label, {
      color: sliceIndex === bestIndex ? '#f8fafc' : '#94a3b8',
      size: sliceIndex === bestIndex ? 32 : 28,
      bold: sliceIndex === bestIndex,
      maxChars: 12,
      height: 0.36,
    });
    label.position.set(
      -Math.cos(centerAngle) * (radius + 0.95),
      0.95,
      Math.sin(centerAngle) * (radius + 0.95),
    );
    content.add(label);
  });

  // Jarum penunjuk ke hari dengan nilai tertinggi.
  const needleAngle = (bestIndex + 0.5) * slot;
  const needleLength = radius - 0.65;
  const needle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.08, needleLength, 12),
    new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#64748b'),
      roughness: 0.3,
      metalness: 0.4,
    }),
  );
  needle.position.set(
    (-Math.cos(needleAngle) * needleLength) / 2,
    0.55,
    (Math.sin(needleAngle) * needleLength) / 2,
  );
  needle.rotation.z = Math.PI / 2;
  needle.rotation.y = needleAngle;
  content.add(needle);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.34, 0.36, 24),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.35 }),
  );
  hub.position.y = 0.48;
  content.add(hub);
}

function buildSankey(
  spec: Extract<Chart3DSpec, { kind: 'sankey' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const total = Math.max(1, spec.middle.value);
  const colX = [-4.3, 0, 4.3];
  const budget = 4.2;
  const gap = 0.24;
  const scale = budget / total;

  type Node = { item: Chart3DSlice; x: number; y: number; h: number };
  const buildColumn = (items: Chart3DSlice[], x: number): Node[] => {
    const visible = items.filter((item) => item.value > 0);
    const heights = visible.map((item) => Math.max(0.38, item.value * scale));
    const totalHeight =
      heights.reduce((sum, height) => sum + height, 0) +
      gap * Math.max(0, visible.length - 1);
    let cursor = totalHeight / 2;
    return visible.map((item, index) => {
      const h = heights[index];
      cursor -= h / 2;
      const node: Node = { item, x, y: cursor, h };
      cursor -= h / 2 + gap;
      return node;
    });
  };

  const sources = buildColumn(spec.sources, colX[0]);
  const middle = buildColumn([spec.middle], colX[1]);
  const targets = buildColumn(spec.targets, colX[2]);

  const addLink = (from: Node, to: Node, value: number) => {
    if (value <= 0) return;
    const x1 = from.x + 0.25;
    const x2 = to.x - 0.25;
    const midX = (x1 + x2) / 2;
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(x1, from.y, -0.25),
      new THREE.Vector3(midX, from.y, -0.25),
      new THREE.Vector3(midX, to.y, -0.25),
      new THREE.Vector3(x2, to.y, -0.25),
    );
    const radius = Math.max(0.07, (value / total) * 0.26);
    const tube = new THREE.TubeGeometry(curve, 36, radius, 8, false);
    const material = new THREE.MeshStandardMaterial({
      color: toColor(from.item.color, '#3b82f6'),
      transparent: true,
      opacity: 0.42,
      roughness: 0.5,
      depthWrite: false,
    });
    content.add(new THREE.Mesh(tube, material));
  };

  sources.forEach((node) => addLink(node, middle[0], node.item.value));
  targets.forEach((node) => addLink(middle[0], node, node.item.value));

  const addNode = (node: Node, labelSide: 'left' | 'right' | 'top') => {
    const color = toColor(node.item.color, '#3b82f6');
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, node.h, 0.62),
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.32,
        metalness: 0.22,
        emissive: color.clone().multiplyScalar(0.16),
      }),
    );
    mesh.position.set(node.x, node.y, 0);
    content.add(mesh);

    const text = `${node.item.label} • ${format(node.item.value)}`;
    const label = makeLabel(text, {
      color: '#e2e8f0',
      size: 28,
      bold: false,
      maxChars: 22,
      height: 0.36,
    });
    // Geser label ke luar kotak node dan taruh di depan agar tidak tertutup balok 3D.
    const halfLabel = label.scale.x / 2;
    if (labelSide === 'left') {
      label.position.set(node.x - 0.23 - halfLabel - 0.18, node.y, 0.8);
    } else if (labelSide === 'right') {
      label.position.set(node.x + 0.23 + halfLabel + 0.18, node.y, 0.8);
    } else {
      label.position.set(node.x, node.y + node.h / 2 + 0.42, 0.8);
    }
    content.add(label);
  };

  sources.forEach((node) => addNode(node, 'left'));
  middle.forEach((node) => addNode(node, 'top'));
  targets.forEach((node) => addNode(node, 'right'));
}

function buildChart(spec: Chart3DSpec): THREE.Group {
  const content = new THREE.Group();
  switch (spec.kind) {
    case 'bar':
      buildBars(spec, content);
      break;
    case 'line':
    case 'diff':
      buildLines(spec, content);
      break;
    case 'pie':
      buildPie(spec, content);
      break;
    case 'radial':
      buildRadial(spec, content);
      break;
    case 'gauge':
      buildGauge(spec, content);
      break;
    case 'sankey':
      buildSankey(spec, content);
      break;
    default:
      break;
  }
  fitContent(content);
  const root = new THREE.Group();
  root.add(content);
  return root;
}

function disposeMaterial(material: THREE.Material): void {
  const map = (material as THREE.MeshStandardMaterial).map;
  if (map) map.dispose();
  material.dispose();
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh & { material?: THREE.Material | THREE.Material[] };
    if (mesh.geometry) mesh.geometry.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach(disposeMaterial);
    else if (mesh.material) disposeMaterial(mesh.material);
  });
}

export default function Chart3DModal({
  spec,
  onClose,
}: {
  spec: Chart3DSpec;
  onClose: () => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [flip, setFlip] = useState(0);

  // GSAP: zoom-in flip panel + legenda muncul bertahap (diputar ulang lewat tombol).
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return undefined;
    const reduceMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const items = panel.querySelectorAll('.chart3d-legend-item');
    const tl = gsap.timeline();
    tl.fromTo(
      panel,
      { opacity: 0, scale: 0.35, rotateY: -180, z: -400, transformPerspective: 1400 },
      {
        opacity: 1,
        scale: 1,
        rotateY: 0,
        z: 0,
        duration: reduceMotion ? 0.01 : 0.95,
        ease: 'power3.out',
        clearProps: 'transform',
      },
      0,
    );
    if (items.length) {
      tl.fromTo(
        items,
        { opacity: 0, y: 10 },
        {
          opacity: 1,
          y: 0,
          duration: reduceMotion ? 0.01 : 0.35,
          stagger: reduceMotion ? 0 : 0.055,
          ease: 'power2.out',
        },
        reduceMotion ? 0 : 0.45,
      );
    }
    return () => {
      tl.kill();
      gsap.set(panel, { clearProps: 'transform,opacity' });
      gsap.set(items, { clearProps: 'transform,opacity' });
    };
  }, [spec, flip]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return undefined;
    setError('');

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setError('Browser ini belum mendukung WebGL. Chart 3D tidak dapat ditampilkan.');
      return undefined;
    }

    const width = Math.max(1, host.clientWidth || 640);
    const height = Math.max(1, host.clientHeight || 360);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'chart3d-canvas';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 120);
    camera.position.set(0, 3.6, 12.5);
    camera.lookAt(0, 0.1, 0);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.6));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
    keyLight.position.set(5, 9, 7);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 1.1);
    fillLight.position.set(-6, 2, -4);
    scene.add(fillLight);
    const rimLight = new THREE.PointLight(0xf59e0b, 1.4, 34);
    rimLight.position.set(-5, 4, 6);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(18, 20, 0x334155, 0x1e293b);
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.34;
    grid.position.y = -2.5;
    scene.add(grid);

    const baseRotY = 0.32;
    const baseRotX = 0.06;
    // Hierarki: dragGroup (putar manual) → fitGroup (skala layar) → chart (animasi GSAP).
    const dragGroup = new THREE.Group();
    dragGroup.rotation.set(baseRotX, baseRotY, 0);
    const fitGroup = new THREE.Group();
    const chart = buildChart(spec);
    fitGroup.add(chart);
    dragGroup.add(fitGroup);
    scene.add(dragGroup);

    const reduceMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    // GSAP: chart masuk dengan zoom + flip 360°, lalu mengambang halus (yoyo).
    const intro = gsap.timeline();
    intro
      .fromTo(
        chart.scale,
        { x: 0.2, y: 0.2, z: 0.2 },
        { x: 1, y: 1, z: 1, duration: reduceMotion ? 0.01 : 1.05, ease: 'back.out(1.7)' },
        0,
      )
      .fromTo(
        chart.rotation,
        { y: -Math.PI * 2, x: -0.2 },
        { y: 0, x: 0, duration: reduceMotion ? 0.01 : 1.2, ease: 'power3.out' },
        0,
      )
      .fromTo(
        chart.position,
        { y: -0.5 },
        { y: 0, duration: reduceMotion ? 0.01 : 0.9, ease: 'power2.out' },
        0,
      );
    const idleTweens: ReturnType<typeof gsap.to>[] = [];
    intro.eventCallback('onComplete', () => {
      if (reduceMotion) return;
      idleTweens.push(
        gsap.to(chart.rotation, {
          y: 0.14,
          duration: 2.8,
          ease: 'sine.inOut',
          repeat: -1,
          yoyo: true,
        }),
      );
      idleTweens.push(
        gsap.to(chart.position, {
          y: 0.14,
          duration: 2.2,
          ease: 'sine.inOut',
          repeat: -1,
          yoyo: true,
        }),
      );
    });

    const initialRotY = baseRotY;
    let yaw = 0;
    let pitch = 0;
    let targetYaw = 0;
    let targetPitch = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const canvas = renderer.domElement;
    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      host.classList.add('dragging');
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture opsional */
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      targetYaw += dx * 0.008;
      targetPitch = Math.max(-0.7, Math.min(0.7, targetPitch + dy * 0.005));
    };
    const onPointerUp = (event: PointerEvent) => {
      dragging = false;
      host.classList.remove('dragging');
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        /* pointer capture opsional */
      }
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    const resize = () => {
      const w = Math.max(1, host.clientWidth || 640);
      const h = Math.max(1, host.clientHeight || 360);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let raf = 0;
    const animate = () => {
      yaw += (targetYaw - yaw) * 0.08;
      pitch += (targetPitch - pitch) * 0.08;
      dragGroup.rotation.y = initialRotY + yaw;
      dragGroup.rotation.x = baseRotX + pitch;
      // Sesuaikan skala dengan lebar kamera agar label tidak terpotong di layar sempit.
      const visibleHeight =
        2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const visibleWidth = visibleHeight * camera.aspect;
      const fitScale = Math.min(
        1,
        (visibleWidth * 0.86) / 9.4,
        (visibleHeight * 0.8) / 5.4,
      );
      fitGroup.scale.setScalar(fitScale);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      intro.kill();
      idleTweens.forEach((tween) => tween.kill());
      gsap.killTweensOf(chart.scale);
      gsap.killTweensOf(chart.rotation);
      gsap.killTweensOf(chart.position);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      disposeObject(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
  }, [spec, flip]);

  const legend = useMemo<LegendItem[]>(() => {
    if (spec.kind === 'line' || spec.kind === 'diff') {
      return spec.series.map((item) => ({
        label: item.name,
        color: chartCssColor(item.color, '#2563eb'),
      }));
    }
    if (spec.kind === 'sankey') {
      return [...spec.sources, spec.middle, ...spec.targets]
        .filter((item) => item.value > 0)
        .map((item) => ({
          label: item.label,
          value: (spec.format ?? defaultFormat)(item.value),
          color: chartCssColor(item.color, '#3b82f6'),
        }));
    }
    if (spec.kind === 'bar') {
      const format = spec.format ?? defaultFormat;
      return spec.data.map((item) => ({
        label: item.label,
        value: format(item.value),
        color: chartCssColor(item.muted ? '#64748b' : item.color, '#a84e1c'),
      }));
    }
    const format = spec.format ?? defaultFormat;
    const total = spec.slices.reduce((sum, item) => sum + Math.max(0, item.value), 0);
    const percentKinds = spec.kind === 'pie' || spec.kind === 'radial';
    return spec.slices
      .filter((item) => item.value > 0)
      .map((item) => ({
        label: item.label,
        value: percentKinds
          ? `${total > 0 ? ((item.value / total) * 100).toFixed(1) : '0'}% • ${format(item.value)}`
          : format(item.value),
        color: chartCssColor(item.color, '#a84e1c'),
      }));
  }, [spec]);

  return (
    <div
      className="chart3d-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="chart3d-panel"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${spec.title} — chart 3D`}
      >
        <div className="chart3d-head">
          <div>
            <div className="chart3d-eyebrow">Chart 3D • Three.js + GSAP</div>
            <h2 className="chart3d-title" title={spec.title}>
              {spec.title}
            </h2>
          </div>
          <div className="chart3d-actions">
            <button
              type="button"
              className="chart3d-btn"
              onClick={() => setFlip((value) => value + 1)}
            >
              Putar ulang
            </button>
            <button
              type="button"
              className="chart3d-close"
              onClick={onClose}
              aria-label="Tutup chart 3D"
              autoFocus
            >
              ×
            </button>
          </div>
        </div>

        <div className="chart3d-stage-wrap" key={flip}>
          <div className="chart3d-stage" ref={mountRef}>
            {error && <div className="chart3d-fallback">{error}</div>}
            {!error && (
              <div className="chart3d-hint">
Tarik untuk memutar • Esc atau klik luar untuk menutup
              </div>
            )}
          </div>
        </div>

        {legend.length > 0 && (
          <div className="chart3d-legend">
            {legend.map((item, index) => (
              <span className="chart3d-legend-item" key={`${item.label}-${index}`}>
                <span className="chart3d-dot" style={{ background: item.color }} />
                <span className="chart3d-legend-label">{item.label}</span>
                {item.value && <strong>{item.value}</strong>}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
