import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import {
  chartCssColor,
  defaultFormat,
  type Chart3DSlice,
  type Chart3DSpec,
} from '../lib/chart3d';
import { announce } from '../lib/voice';

type LegendItem = {
  label: string;
  value?: string;
  color: string;
  target?: { type: 'series' | 'item'; index: number };
};

type ZoomMeta = {
  seriesIndex?: number;
  itemIndex?: number;
  value?: number;
  /** Kalimat rincian yang ditampilkan dan dibacakan saat angka diklik. */
  detail?: string;
};

/** Di layar sempit label diperbesar dan jumlah label dikurangi agar tetap terbaca. */
let labelBoost = 1;
let narrowMode = false;

function toColor(input: string | undefined, fallback = '#a84e1c'): THREE.Color {
  const normalized = chartCssColor(input, fallback);
  // Mulai dari warna cadangan agar setStyle yang gagal (format tak dikenal)
  // tidak meninggalkan warna putih bawaan Three.js.
  const color = new THREE.Color(chartCssColor(fallback, '#a84e1c'));
  try {
    color.setStyle(normalized);
  } catch {
    /* tetap pakai warna cadangan */
  }
  return color;
}

/** Label teks sebagai sprite (selalu menghadap kamera). */
function makeLabel(
  text: string,
  options: {
    color?: string;
    size?: number;
    bold?: boolean;
    maxChars?: number;
    height?: number;
    zoom?: ZoomMeta;
  } = {},
): THREE.Sprite {
  const { color = '#e2e8f0', size = 38, bold = true, maxChars = 24, height = 0.4 } = options;
  const spriteHeight = height * labelBoost;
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
  sprite.scale.set(Math.min(narrowMode ? 4.6 : 3.4, ratio * spriteHeight), spriteHeight, 1);
  if (options.zoom) sprite.userData.zoom = options.zoom;
  return sprite;
}

/** Pusatkan & skalakan isi chart supaya muat di kamera. */
function fitContent(
  content: THREE.Group,
  limits?: { width?: number; height?: number; depth?: number; max?: number },
): void {
  content.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(content);
  // Sprite label tidak selalu masuk hitungan Box3; sertakan agar teks tidak terpotong.
  content.traverse((child) => {
    if (child instanceof THREE.Sprite && !child.userData?.noBounds) {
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
    (limits?.width ?? 11) / Math.max(size.x, 0.001),
    (limits?.height ?? 6.4) / Math.max(size.y, 0.001),
    (limits?.depth ?? 5.2) / Math.max(size.z, 0.001),
    limits?.max ?? 2.4,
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
    const detail = `${item.label}: ${format(item.value)}`;
    mesh.userData.zoom = { itemIndex: index, value: item.value, detail };
    content.add(mesh);

    const topLabel = makeLabel(format(item.value), {
      color: '#f8fafc',
      size: 32,
      bold: true,
      maxChars: 14,
      zoom: { itemIndex: index, value: item.value, detail },
    });
    topLabel.position.set(x, height + 0.36, 0);
    content.add(topLabel);

    const bottomLabel = makeLabel(item.label, {
      color: '#cbd5e1',
      size: 30,
      bold: false,
      maxChars: narrowMode ? 8 : 12,
    });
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
      const zoomPoints = segment.map((point) => {
        const value = item.values[point.index];
        const pointLabel = labels[point.index];
        const detail =
          value === null
            ? undefined
            : `${item.name}${pointLabel ? `, ${pointLabel}` : ''}: ${format(value)}`;
        return {
          pos: new THREE.Vector3(point.x, point.y, z + 0.01),
          meta: {
            seriesIndex,
            itemIndex: point.index,
            value: value ?? undefined,
            detail,
          } as ZoomMeta,
        };
      });
      // Garis dan area di bawahnya ikut bisa diklik → zoom ke titik terdekat.
      const linePick = { points: zoomPoints };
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
        const tubeMesh = new THREE.Mesh(tube, material);
        tubeMesh.userData.zoomLine = linePick;
        content.add(tubeMesh);

        // Tabung klik tak terlihat yang lebih tebal agar garis mudah dikenai.
        const pickTube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, Math.max(24, points.length * 12), 0.22, 6, false),
          new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
            colorWrite: false,
          }),
        );
        pickTube.userData.zoomLine = linePick;
        content.add(pickTube);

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
          const ribbonMesh = new THREE.Mesh(ribbon, ribbonMat);
          ribbonMesh.userData.zoomLine = linePick;
          content.add(ribbonMesh);
        }
      }

      segment.forEach((point, pointOrder) => {
        const value = item.values[point.index];
        const meta = zoomPoints[pointOrder].meta;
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
        dot.userData.zoom = meta;
        content.add(dot);

        // Area klik tak terlihat agar titik mudah dikenai klik/sentuhan.
        const hitArea = new THREE.Mesh(
          new THREE.SphereGeometry(0.27, 10, 8),
          new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
            colorWrite: false,
          }),
        );
        hitArea.position.copy(dot.position);
        hitArea.userData.zoom = meta;
        content.add(hitArea);

        if (value !== null && ((series.length === 1 && segment.length <= 8) || spec.kind === 'diff')) {
          // Di layar sempit, label diff ditampilkan tiap dua titik agar tidak berdesakan.
          const sparseNarrow =
            narrowMode &&
            spec.kind === 'diff' &&
            point.index % 2 !== 0 &&
            point.index !== labels.length - 1;
          if (!sparseNarrow && segment.length <= 9) {
            // Pada chart diff, label seri kedua diletakkan di bawah titik supaya
            // tidak menimpa label seri pertama saat nilainya berdekatan.
            const below = spec.kind === 'diff' && seriesIndex > 0;
            const valueLabel = makeLabel(format(value), {
              color: '#e2e8f0',
              size: 28,
              bold: false,
              maxChars: narrowMode ? 9 : 14,
              height: 0.34,
              zoom: meta,
            });
            valueLabel.position.set(point.x, point.y + (below ? -0.42 : 0.34), z + 0.05);
            content.add(valueLabel);
          }
        }
      });
    });

    // Bila label per titik disembunyikan (banyak titik/seri), tampilkan nominal di
    // titik puncak agar tetap ada angka yang bisa diklik untuk zoom in.
    let peakIndex = -1;
    item.values.forEach((value, index) => {
      if (value === null) return;
      if (peakIndex < 0 || value > (item.values[peakIndex] as number)) peakIndex = index;
    });
    if (peakIndex >= 0) {
      let start = peakIndex;
      let end = peakIndex;
      while (start > 0 && item.values[start - 1] !== null) start -= 1;
      while (end < item.values.length - 1 && item.values[end + 1] !== null) end += 1;
      const segmentLength = end - start + 1;
      const labeled =
        ((series.length === 1 && segmentLength <= 8) || spec.kind === 'diff') &&
        segmentLength <= 9;
      if (!labeled) {
        const value = item.values[peakIndex] as number;
        const pointLabel = labels[peakIndex];
        const meta: ZoomMeta = {
          seriesIndex,
          itemIndex: peakIndex,
          value,
          detail: `${item.name}${pointLabel ? `, ${pointLabel}` : ''}: ${format(value)}`,
        };
        const peakLabel = makeLabel(format(value), {
          color: '#e2e8f0',
          size: 28,
          bold: false,
          maxChars: 14,
          height: 0.34,
          zoom: meta,
        });
        peakLabel.position.set(xOf(peakIndex), yOf(value) + 0.36, z + 0.06);
        // Jangan ubah bingkai skala chart; label puncak cukup mengambang di atas titik.
        peakLabel.userData.noBounds = true;
        content.add(peakLabel);
      }
    }
  });

  // Label sumbu X di depan chart. Pilih indeks merata dan pastikan label
  // terakhir tidak berdesakan dengan label sebelumnya.
  const step = Math.max(1, Math.ceil(labels.length / (narrowMode ? 4 : 7)));
  const tickIndices: number[] = [];
  for (let index = 0; index < labels.length; index += step) tickIndices.push(index);
  const lastIndex = labels.length - 1;
  if (lastIndex >= 0 && tickIndices[tickIndices.length - 1] !== lastIndex) {
    if (lastIndex - tickIndices[tickIndices.length - 1] < Math.max(1, step * 0.6)) {
      tickIndices.pop();
    }
    tickIndices.push(lastIndex);
  }
  tickIndices.forEach((index) => {
    const axisLabel = makeLabel(labels[index], {
      color: '#94a3b8',
      size: 28,
      bold: false,
      maxChars: narrowMode ? 7 : 10,
      height: 0.34,
    });
    axisLabel.position.set(xOf(index), baseline - 0.65, series.length > 1 ? 0.7 : 0.2);
    content.add(axisLabel);
  });
}

function buildPie(
  spec: Extract<Chart3DSpec, { kind: 'pie' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const slices = spec.slices
    .map((slice, index) => ({ ...slice, index }))
    .filter((slice) => slice.value > 0);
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
    const sliceDetail = `${slice.label}: ${(share * 100).toFixed(1)}% (${format(slice.value)})`;
    const sliceMesh = new THREE.Mesh(geometry, material);
    sliceMesh.userData.zoom = { itemIndex: slice.index, value: slice.value, detail: sliceDetail };
    content.add(sliceMesh);

    if (slices.length <= 8 || share >= 0.06) {
      const mid = (cursor + endAngle) / 2;
      const label = makeLabel(`${slice.label} ${(share * 100).toFixed(0)}%`, {
        color: '#e2e8f0',
        size: 30,
        bold: false,
        maxChars: 16,
        height: 0.36,
        zoom: { itemIndex: slice.index, value: slice.value, detail: sliceDetail },
      });
      // Letakkan label di atas permukaan donat agar tidak tertutup balok 3D.
      label.position.set(Math.cos(mid) * (outer + 0.75), 0.95, -Math.sin(mid) * (outer + 0.75));
      content.add(label);
    }
    cursor = endAngle;
  });

  // Total ditempatkan lebih tinggi dari label potongan agar tidak bertumpuk
  // dengan label yang berada di sisi atas donat.
  const totalLabel = makeLabel(format(total), {
    color: '#f8fafc',
    size: 44,
    bold: true,
    maxChars: 16,
    height: 0.48,
    zoom: { value: total, detail: `Total: ${format(total)}` },
  });
  totalLabel.position.set(0, 2.55, 0);
  content.add(totalLabel);
  const captionLabel = makeLabel('TOTAL', {
    color: '#94a3b8',
    size: 26,
    bold: true,
    maxChars: 10,
    height: 0.32,
  });
  captionLabel.position.set(0, 3.1, 0);
  content.add(captionLabel);
}

function buildRadial(
  spec: Extract<Chart3DSpec, { kind: 'radial' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const slices = spec.slices
    .map((slice, index) => ({ ...slice, index }))
    .filter((slice) => slice.value > 0);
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
    const arcDetail = `${slice.label}: ${(share * 100).toFixed(1)}% (${format(slice.value)})`;
    const arcMesh = new THREE.Mesh(arcGeometry, arcMaterial);
    arcMesh.position.y = 0.18;
    arcMesh.userData.zoom = { itemIndex: slice.index, value: slice.value, detail: arcDetail };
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
        zoom: { itemIndex: slice.index, value: slice.value, detail: arcDetail },
      });
      label.position.set(
        Math.cos(mid) * (radius + 0.55),
        0.42,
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
    zoom: { value: total, detail: `Total: ${format(total)}` },
  });
  totalLabel.position.set(0, 2.4, 0);
  content.add(totalLabel);
}

function buildRadar(
  spec: Extract<Chart3DSpec, { kind: 'radar' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const axes = spec.axes
    .map((axis, index) => ({ ...axis, index, value: Math.max(0, axis.value) }))
    .filter((axis) => axis.label.trim().length > 0);
  const count = axes.length;
  if (count < 3) return;
  const max = Math.max(1, spec.maxValue ?? 0, ...axes.map((axis) => axis.value));
  const R = 2.75;
  const y = 0.1;
  const total = axes.reduce((sum, axis) => sum + axis.value, 0);
  const angleOf = (index: number) => -Math.PI / 2 + (index / count) * Math.PI * 2;
  const pointOf = (index: number, ratio: number) =>
    new THREE.Vector3(
      Math.cos(angleOf(index)) * R * Math.max(0, Math.min(1, ratio)),
      y,
      Math.sin(angleOf(index)) * R * Math.max(0, Math.min(1, ratio)),
    );
  const gridColor = 0x64748b;
  // Bidang radar dimiringkan agar menghadap kamera dan bentuknya mudah dibaca.
  const plane = new THREE.Group();
  plane.rotation.x = 0.42;
  content.add(plane);

  // Cincin grid dan jari-jari sumbu.
  [0.3, 0.55, 0.8, 1].forEach((ratio, ringIndex) => {
    const points = axes.map((_, index) => pointOf(index, ratio).setY(0.02));
    const geometry = new THREE.BufferGeometry().setFromPoints([...points, points[0]]);
    const ring = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({
        color: gridColor,
        transparent: true,
        opacity: ringIndex === 3 ? 0.8 : 0.42,
      }),
    );
    plane.add(ring);
  });
  axes.forEach((_, index) => {
    const outer = pointOf(index, 1).setY(0.02);
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.02, 0),
      outer,
    ]);
    plane.add(
      new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({ color: gridColor, transparent: true, opacity: 0.35 }),
      ),
    );
  });

  const outlineColor = toColor(axes[0]?.color, '#2563eb');

  // Bidang data: poligon datar yang menyala lembut.
  const shape = new THREE.Shape();
  axes.forEach((axis, index) => {
    const p = pointOf(index, axis.value / max);
    if (index === 0) shape.moveTo(p.x, p.z);
    else shape.lineTo(p.x, p.z);
  });
  shape.closePath();
  const areaGeometry = new THREE.ShapeGeometry(shape);
  areaGeometry.rotateX(Math.PI / 2);
  const areaMesh = new THREE.Mesh(
    areaGeometry,
    new THREE.MeshStandardMaterial({
      color: outlineColor,
      emissive: outlineColor.clone().multiplyScalar(0.35),
      roughness: 0.3,
      metalness: 0.15,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  areaMesh.position.y = 0.14;
  areaMesh.userData.zoom = { value: total, detail: `Total ${format(total)}` };
  plane.add(areaMesh);

  // Garis tepi poligon (tabung) agar terlihat tebal dan 3D.
  const rimPoints = axes.map((axis, index) =>
    pointOf(index, axis.value / max).setY(0.2),
  );
  const rimCurve = new THREE.CatmullRomCurve3(rimPoints, true, 'catmullrom', 0.06);
  const rim = new THREE.Mesh(
    new THREE.TubeGeometry(rimCurve, Math.max(48, count * 14), 0.055, 8, true),
    new THREE.MeshStandardMaterial({
      color: outlineColor,
      emissive: outlineColor.clone().multiplyScalar(0.4),
      roughness: 0.25,
      metalness: 0.25,
    }),
  );
  rim.userData.zoom = { value: total, detail: `Total ${format(total)}` };
  plane.add(rim);

  // Titik puncak tiap sumbu dan label nama + nominal.
  const dots: THREE.Mesh[] = [];
  axes.forEach((axis, index) => {
    const point = pointOf(index, axis.value / max).setY(0.2);
    const color = toColor(axis.color, '#2563eb');
    const detail = `${axis.label}: ${format(axis.value)}`;
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 16, 14),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color.clone().multiplyScalar(0.45),
        roughness: 0.25,
        metalness: 0.2,
      }),
    );
    dot.position.copy(point);
    dot.userData.zoom = { itemIndex: axis.index, value: axis.value, detail };
    plane.add(dot);
    dots.push(dot);

    const label = makeLabel(`${axis.label} • ${format(axis.value)}`, {
      color: '#e2e8f0',
      size: 28,
      bold: false,
      maxChars: 26,
      height: 0.34,
      zoom: { itemIndex: axis.index, value: axis.value, detail },
    });
    const angle = angleOf(index);
    label.position.set(
      Math.cos(angle) * (R + 0.82),
      0.78,
      Math.sin(angle) * (R + 0.82),
    );
    plane.add(label);
  });

  // Sapuan radar berputar dan gelombang denyut dari pusat (animasi live).
  const sweep = new THREE.Group();
  sweep.position.y = 0.34;
  const sweepSector = new THREE.Mesh(
    new THREE.RingGeometry(0.2, R, 48, 1, 0, Math.PI / 3),
    new THREE.MeshBasicMaterial({
      color: outlineColor,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  sweepSector.rotation.x = -Math.PI / 2;
  sweep.add(sweepSector);
  const sweepLine = new THREE.Mesh(
    new THREE.BoxGeometry(R - 0.2, 0.025, 0.035),
    new THREE.MeshBasicMaterial({ color: outlineColor, transparent: true, opacity: 0.75 }),
  );
  sweepLine.position.set((R + 0.2) / 2, 0.01, 0);
  sweep.add(sweepLine);
  plane.add(sweep);

  const pulses: THREE.Mesh[] = [];
  [0, 0.5].forEach((offset) => {
    const pulse = new THREE.Mesh(
      new THREE.RingGeometry(R * 0.96, R, 64),
      new THREE.MeshBasicMaterial({
        color: outlineColor,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    pulse.rotation.x = -Math.PI / 2;
    pulse.position.y = 0.06;
    pulse.scale.setScalar(0.18);
    pulse.userData.phase = offset;
    plane.add(pulse);
    pulses.push(pulse);
  });

  content.userData.liveTick = (time: number) => {
    sweep.rotation.y = -time * 1.1;
    pulses.forEach((pulse) => {
      const phase = (((time * 0.36 + (pulse.userData.phase as number)) % 1) + 1) % 1;
      const scale = 0.18 + phase * 0.86;
      pulse.scale.setScalar(scale);
      (pulse.material as THREE.MeshBasicMaterial).opacity = 0.34 * (1 - phase);
    });
    dots.forEach((dot, index) => {
      const scale = 1 + Math.sin(time * 2.4 + index * 0.9) * 0.16;
      dot.scale.setScalar(scale);
    });
  };
}

function buildGauge(
  spec: Extract<Chart3DSpec, { kind: 'gauge' }>,
  content: THREE.Group,
): void {
  const format = spec.format ?? defaultFormat;
  const slices = spec.slices;
  if (!slices.length) return;
  const max = Math.max(...slices.map((slice) => Math.max(0, slice.value)), 1);
  const ticksPer = 7;
  const span = Math.PI;
  const slot = span / slices.length;
  const radius = 2.75;
  const activeCount = slices.filter((slice) => slice.value > 0).length;
  let bestIndex = 0;
  slices.forEach((slice, index) => {
    if (slice.value > slices[bestIndex].value) bestIndex = index;
  });

  slices.forEach((slice, sliceIndex) => {
    const share = Math.max(0, slice.value) / max;
    const filledCount = share > 0 ? Math.max(1, Math.round(share * ticksPer)) : 0;
    const color = toColor(slice.color, '#a84e1c');
    const sliceDetail = `${slice.label}: ${format(slice.value)}`;
    for (let tick = 0; tick < ticksPer; tick += 1) {
      const filled = tick < filledCount;
      const angle = sliceIndex * slot + ((tick + 0.5) / ticksPer) * slot;
      const x = -Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const height = filled ? 0.4 + share * 1.35 : 0.3;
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
      if (filled) mesh.userData.zoom = { itemIndex: sliceIndex, value: slice.value, detail: sliceDetail };
      content.add(mesh);
    }
    // Label kategori disusun dalam satu baris di depan gauge supaya tidak
    // saling menimpa saat gauge berputar otomatis.
    const skipLabel =
      narrowMode &&
      slices.length > 4 &&
      sliceIndex !== bestIndex &&
      (slice.value <= 0 || (activeCount > 4 && sliceIndex % 2 !== bestIndex % 2));
    if (skipLabel) return;
    const label = makeLabel(slice.label, {
      color: sliceIndex === bestIndex ? '#f8fafc' : '#94a3b8',
      size: sliceIndex === bestIndex ? 32 : 28,
      bold: sliceIndex === bestIndex,
      maxChars: 12,
      height: 0.36,
      zoom: { itemIndex: sliceIndex, value: slice.value, detail: sliceDetail },
    });
    const rowWidth = 8.2;
    const labelX =
      slices.length > 1
        ? -rowWidth / 2 + (sliceIndex / (slices.length - 1)) * rowWidth
        : 0;
    // Tetap di bidang tengah (z = 0) agar tidak terlempar ke tepi panggung
    // ketika gauge berputar otomatis.
    label.position.set(labelX, -1.75, 0);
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

  // Nominal hari tertinggi di tengah gauge agar angkanya bisa diklik untuk zoom in.
  const bestSlice = slices[bestIndex];
  const bestLabel = makeLabel(format(Math.max(0, bestSlice.value)), {
    color: '#f8fafc',
    size: 36,
    bold: true,
    maxChars: 14,
    height: 0.46,
    zoom: {
      itemIndex: bestIndex,
      value: bestSlice.value,
      detail: `${bestSlice.label}: ${format(bestSlice.value)}`,
    },
  });
  bestLabel.position.set(0, 1.9, 0);
  content.add(bestLabel);
  const bestCaption = makeLabel(bestSlice.label, {
    color: '#93c5fd',
    size: 26,
    bold: true,
    maxChars: 18,
    height: 0.32,
  });
  bestCaption.position.set(0, 1.45, 0);
  content.add(bestCaption);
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

  type Node = { item: Chart3DSlice; x: number; y: number; h: number; index: number };
  let nodeCounter = 0;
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
      const node: Node = { item, x, y: cursor, h, index: nodeCounter };
      nodeCounter += 1;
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
    const nodeDetail = `${node.item.label}: ${format(node.item.value)}`;
    mesh.userData.zoom = { itemIndex: node.index, value: node.item.value, detail: nodeDetail };
    content.add(mesh);

    // Di layar sempit cukup nama node; nominalnya sudah ada di rincian data.
    const text = narrowMode
      ? node.item.label
      : `${node.item.label} • ${format(node.item.value)}`;
    const label = makeLabel(text, {
      color: '#e2e8f0',
      size: 30,
      bold: false,
      maxChars: narrowMode ? 18 : 32,
      height: 0.38,
      zoom: { itemIndex: node.index, value: node.item.value, detail: nodeDetail },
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

function buildChart(spec: Chart3DSpec, narrow = false): THREE.Group {
  narrowMode = narrow;
  labelBoost = narrow ? 1.65 : 1;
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
    case 'radar':
      buildRadar(spec, content);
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
  if (spec.kind === 'radar') {
    // Radar bidangnya lebar dan miring, jadi beri ruang lebih lebar & dalam.
    fitContent(content, { width: 11, height: 7, depth: 10.5, max: 2.4 });
  } else if (spec.kind === 'pie' || spec.kind === 'radial' || spec.kind === 'gauge') {
    // Chart melingkar punya kedalaman & tinggi label lebih besar; beri ruang
    // agar ukurannya tidak mengecil di tengah panggung.
    fitContent(content, { width: 11, height: 7.5, depth: 9, max: 2.4 });
  } else {
    fitContent(content);
  }
  narrowMode = false;
  labelBoost = 1;
  const root = new THREE.Group();
  root.add(content);
  // Animasi live khusus chart (mis. sapuan radar) dipanggil dari loop render.
  if (typeof content.userData.liveTick === 'function') {
    root.userData.liveTick = content.userData.liveTick;
  }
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
  const closeRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  const [flip, setFlip] = useState(0);
  const [detail, setDetail] = useState('');
  const [autoRotate, setAutoRotate] = useState(true);
  const autoRotateRef = useRef(true);
  const zoomApiRef = useRef<{
    zoomSeries: (index: number) => void;
    zoomItem: (index: number) => void;
  } | null>(null);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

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
    // Simpan posisi gulir halaman sebelum modal dikunci. Di sebagian browser
    // (terutama ponsel) mengubah overflow body dapat mengembalikan halaman ke
    // atas; posisi itu dipulihkan saat modal ditutup agar tidak meloncat.
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (window.scrollX !== scrollX || window.scrollY !== scrollY) {
      window.scrollTo(scrollX, scrollY);
    }
    closeRef.current?.focus({ preventScroll: true });
    let restoreFrame = 0;
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      const restore = () => {
        if (window.scrollX !== scrollX || window.scrollY !== scrollY) {
          window.scrollTo(scrollX, scrollY);
        }
      };
      restore();
      restoreFrame = window.requestAnimationFrame(restore);
      window.setTimeout(() => {
        window.cancelAnimationFrame(restoreFrame);
        restore();
      }, 60);
    };
  }, [onClose]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return undefined;
    setError('');
    setDetail('');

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
    const cameraBase = new THREE.Vector3(0, 3.6, 12.5);
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 120);
    camera.position.copy(cameraBase);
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
    const chart = buildChart(spec, width < 520);
    fitGroup.add(chart);
    dragGroup.add(fitGroup);
    scene.add(dragGroup);

    // Semua angka/nominal di chart bisa diklik untuk zoom in; garis dan area
    // chart garis/diff memakai userData.zoomLine (zoom ke titik terdekat).
    const zoomObjects: THREE.Object3D[] = [];
    const pickObjects: THREE.Object3D[] = [];
    chart.traverse((child) => {
      if (child.userData?.zoom) {
        zoomObjects.push(child);
        pickObjects.push(child);
      }
      if (child.userData?.zoomLine) pickObjects.push(child);
    });

    const reduceMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const zoomDuration = () => (reduceMotion ? 0.01 : 0.95);
    const view = {
      px: cameraBase.x,
      py: cameraBase.y,
      pz: cameraBase.z,
      lx: 0,
      ly: 0.1,
      lz: 0,
      fov: 40,
    };
    let zoomed = false;
    let zoomTween: gsap.core.Tween | null = null;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const zoomToPoint = (target: THREE.Vector3, meta?: ZoomMeta) => {
      chart.updateMatrixWorld(true);
      const direction = target.clone().sub(cameraBase);
      const distance = direction.length();
      if (distance < 0.001) return;
      direction.normalize();
      const zoomDistance = Math.max(3.2, Math.min(6.2, distance * 0.42));
      const nextPos = target.clone().sub(direction.multiplyScalar(zoomDistance));
      if (meta?.detail) {
        setDetail(meta.detail);
        announce(`Rincian: ${meta.detail}`, { force: true });
      }
      zoomed = true;
      host.classList.add('zoomed');
      zoomTween?.kill();
      zoomTween = gsap.to(view, {
        px: nextPos.x,
        py: nextPos.y + 0.25,
        pz: nextPos.z,
        lx: target.x,
        ly: target.y,
        lz: target.z,
        fov: 34,
        duration: zoomDuration(),
        ease: 'power3.inOut',
        overwrite: true,
      });
    };

    const zoomTo = (object: THREE.Object3D) => {
      chart.updateMatrixWorld(true);
      const target = object.getWorldPosition(new THREE.Vector3());
      const meta = object.userData.zoom as ZoomMeta | undefined;
      zoomToPoint(target, meta);
    };

    const zoomOut = () => {
      if (!zoomed) return;
      zoomed = false;
      setDetail('');
      host.classList.remove('zoomed');
      zoomTween?.kill();
      zoomTween = gsap.to(view, {
        px: cameraBase.x,
        py: cameraBase.y,
        pz: cameraBase.z,
        lx: 0,
        ly: 0.1,
        lz: 0,
        fov: 40,
        duration: zoomDuration(),
        ease: 'power3.inOut',
        overwrite: true,
      });
    };

    zoomApiRef.current = {
      zoomSeries: (seriesIndex) => {
        let best: THREE.Object3D | null = null;
        let bestValue = -Infinity;
        zoomObjects.forEach((item) => {
          const meta = item.userData.zoom as ZoomMeta;
          if (meta.seriesIndex !== seriesIndex) return;
          const value = meta.value ?? -Infinity;
          if (value > bestValue) {
            bestValue = value;
            best = item;
          }
        });
        if (best) zoomTo(best);
      },
      zoomItem: (itemIndex) => {
        const found = zoomObjects.find((item) => {
          const meta = item.userData.zoom as ZoomMeta;
          return meta.itemIndex === itemIndex && meta.seriesIndex === undefined;
        });
        if (found) zoomTo(found);
      },
    };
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

    const liveTick = chart.userData.liveTick as ((time: number) => void) | undefined;
    const initialRotY = baseRotY;
    let yaw = 0;
    let pitch = 0;
    let targetYaw = 0;
    let targetPitch = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;
    let moved = false;

    const canvas = renderer.domElement;
    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      downX = event.clientX;
      downY = event.clientY;
      moved = false;
      host.classList.add('dragging');
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture opsional */
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      if (Math.abs(event.clientX - downX) > 5 || Math.abs(event.clientY - downY) > 5) {
        moved = true;
      }
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      if (zoomed) return;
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
      if (moved) return;
      // Klik (bukan tarik): cek apakah mengenai angka/nominal, lalu zoom in.
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -(((event.clientY - rect.top) / rect.height) * 2 - 1),
      );
      camera.updateMatrixWorld();
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickObjects, false);
      const hit = hits.find(
        (entry) => entry.object.userData?.zoom || entry.object.userData?.zoomLine,
      );
      if (!hit) {
        zoomOut();
        return;
      }
      const linePick = hit.object.userData.zoomLine as
        | { points: { pos: THREE.Vector3; meta: ZoomMeta }[] }
        | undefined;
      if (linePick && linePick.points.length && hit.point) {
        // Klik pada garis/kurva: cari titik data terdekat dari posisi klik.
        const localPoint = hit.object.worldToLocal(hit.point.clone());
        let nearest = linePick.points[0];
        let bestDistance = Infinity;
        linePick.points.forEach((point) => {
          const distance = point.pos.distanceToSquared(localPoint);
          if (distance < bestDistance) {
            bestDistance = distance;
            nearest = point;
          }
        });
        chart.updateMatrixWorld(true);
        const worldTarget = hit.object.localToWorld(nearest.pos.clone());
        zoomToPoint(worldTarget, nearest.meta);
      } else {
        zoomTo(hit.object);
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
    let lastFrame = performance.now();
    const animate = (now: number) => {
      const delta = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;
      // Auto putar halus selama tidak ditarik dan tidak sedang zoom in.
      if (autoRotateRef.current && !dragging && !zoomed && !reduceMotion) {
        targetYaw += delta * 0.24;
      }
      yaw += (targetYaw - yaw) * 0.08;
      pitch += (targetPitch - pitch) * 0.08;
      dragGroup.rotation.y = initialRotY + yaw;
      dragGroup.rotation.x = baseRotX + pitch;
      camera.position.set(view.px, view.py, view.pz);
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
      camera.lookAt(view.lx, view.ly, view.lz);
      // Sesuaikan skala dengan lebar kamera agar label tidak terpotong di layar sempit.
      const visibleHeight =
        2 * cameraBase.z * Math.tan(THREE.MathUtils.degToRad(40 / 2));
      const visibleWidth = visibleHeight * camera.aspect;
      // Sisakan margin agar chart tidak terpotong saat berputar otomatis.
      const fitScale = Math.min(
        1.12,
        (visibleWidth * 0.86) / 11,
        (visibleHeight * 0.74) / 6.4,
      );
      fitGroup.scale.setScalar(fitScale);
      if (liveTick && !reduceMotion) liveTick(now / 1000);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      intro.kill();
      idleTweens.forEach((tween) => tween.kill());
      zoomTween?.kill();
      zoomApiRef.current = null;
      gsap.killTweensOf(view);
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
      const format = spec.format ?? defaultFormat;
      return spec.series.map((item, index) => {
        const values = item.values.filter((value): value is number => value !== null);
        const highest = values.length ? Math.max(...values) : null;
        const last = values.length ? values[values.length - 1] : null;
        return {
          label: item.name,
          value:
            highest === null
              ? undefined
              : `tertinggi ${format(highest)}${last !== null && last !== highest ? ` • terakhir ${format(last)}` : ''}`,
          color: chartCssColor(item.color, '#2563eb'),
          target: { type: 'series' as const, index },
        };
      });
    }
    if (spec.kind === 'sankey') {
      let nodeIndex = 0;
      return [...spec.sources, spec.middle, ...spec.targets]
        .filter((item) => item.value > 0)
        .map((item) => {
          const index = nodeIndex;
          nodeIndex += 1;
          return {
            label: item.label,
            value: (spec.format ?? defaultFormat)(item.value),
            color: chartCssColor(item.color, '#3b82f6'),
            target: { type: 'item' as const, index },
          };
        });
    }
    if (spec.kind === 'bar') {
      const format = spec.format ?? defaultFormat;
      return spec.data.map((item, index) => ({
        label: item.label,
        value: format(item.value),
        color: chartCssColor(item.muted ? '#64748b' : item.color, '#a84e1c'),
        target: { type: 'item' as const, index },
      }));
    }
    if (spec.kind === 'radar') {
      const format = spec.format ?? defaultFormat;
      return spec.axes.map((item, index) => ({
        label: item.label,
        value: format(Math.max(0, item.value)),
        color: chartCssColor(item.color, '#2563eb'),
        target: { type: 'item' as const, index },
      }));
    }
    const format = spec.format ?? defaultFormat;
    const total = spec.slices.reduce((sum, item) => sum + Math.max(0, item.value), 0);
    const percentKinds = spec.kind === 'pie' || spec.kind === 'radial';
    return spec.slices
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.value > 0)
      .map(({ item, index }) => ({
        label: item.label,
        value: percentKinds
          ? `${total > 0 ? ((item.value / total) * 100).toFixed(1) : '0'}% • ${format(item.value)}`
          : format(item.value),
        color: chartCssColor(item.color, '#a84e1c'),
        target: { type: 'item' as const, index },
      }));
  }, [spec]);

  // Penjelasan cara membaca data untuk tiap jenis chart.
  const explanation = useMemo(() => {
    switch (spec.kind) {
      case 'bar':
        return 'Setiap batang mewakili satu kategori. Angka di atas batang adalah nilai data; batang lebih tinggi berarti nilainya lebih besar.';
      case 'line':
        return 'Garis menghubungkan nilai tiap periode untuk menunjukkan arah naik atau turun. Angka di titik adalah nilai pada periode itu.';
      case 'diff':
        return 'Dua garis dibandingkan pada periode yang sama. Jarak di antara keduanya menunjukkan selisih nilai masing-masing periode.';
      case 'pie':
        return 'Setiap potongan mewakili satu kategori. Persentase dan nominal pada label menunjukkan porsi kategori terhadap total.';
      case 'radial':
        return 'Setiap cincin mewakili satu kategori. Busur yang makin panjang menunjukkan porsi yang makin besar terhadap total.';
      case 'radar':
        return 'Setiap titik di sumbu mewakili satu kategori. Makin jauh titik dari pusat, makin besar nilainya. Bidang berwarna menghubungkan semua nilai, sedangkan sapuan berputar dan gelombang denyut menunjukkan data live.';
      case 'gauge':
        return 'Setiap kelompok tick mewakili satu kategori. Makin banyak tick yang terisi, makin besar nilai kategori itu dibanding nilai tertinggi.';
      case 'sankey':
        return 'Aliran dana dari sumber menuju dana masuk, lalu terbagi ke HPP, pengeluaran, dan laba kotor. Nominal tiap node tampil di label.';
      default:
        return '';
    }
  }, [spec.kind]);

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
            {explanation && <p className="chart3d-explain">{explanation}</p>}
          </div>
          <div className="chart3d-actions">
            <button
              type="button"
              className={`chart3d-btn${autoRotate ? ' active' : ''}`}
              aria-pressed={autoRotate}
              title={autoRotate ? 'Matikan putar otomatis' : 'Nyalakan putar otomatis'}
              onClick={() => setAutoRotate((value) => !value)}
            >
              Auto putar {autoRotate ? 'ON' : 'OFF'}
            </button>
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
              ref={closeRef}
              onClick={onClose}
              aria-label="Tutup chart 3D"
            >
              ×
            </button>
          </div>
        </div>

        <div className="chart3d-stage-wrap" key={flip}>
          <div className="chart3d-stage" ref={mountRef}>
            {error && <div className="chart3d-fallback">{error}</div>}
            {detail && (
              <div className="chart3d-detail" role="status" aria-live="polite">
                <span>Rincian</span> {detail}
              </div>
            )}
          </div>
        </div>
        {!error && (
          <div className="chart3d-hint">
            Tarik untuk memutar • Klik angka/nominal untuk zoom in • Klik area kosong untuk zoom out
          </div>
        )}

        {legend.length > 0 && (
          <div className="chart3d-legend-wrap">
            <div className="chart3d-legend-title">Rincian data</div>
            <div className="chart3d-legend">
              {legend.map((item, index) => (
                <button
                  type="button"
                  className="chart3d-legend-item"
                  key={`${item.label}-${index}`}
                  title="Klik untuk zoom in ke angka ini"
                  onClick={() => {
                    const api = zoomApiRef.current;
                    if (!api || !item.target) return;
                    if (item.target.type === 'series') api.zoomSeries(item.target.index);
                    else api.zoomItem(item.target.index);
                  }}
                >
                  <span className="chart3d-dot" style={{ background: item.color }} />
                  <span className="chart3d-legend-label">{item.label}</span>
                  {item.value && <strong>{item.value}</strong>}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
