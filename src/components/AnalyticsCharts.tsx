/**
 * Grafik kecil tanpa dependensi: batang (transaksi per minggu), garis (rata-rata
 * nilai transaksi & prediksi laba), pie setengah lingkaran dengan jarum, dan
 * grafik motion smooth (kurva halus dengan animasi gambar & angka berjalan).
 */
import { useEffect, useId, useState } from 'react';
import type { Chart3DSpec } from '../lib/chart3d';
import { ChartZoomFrame } from './ChartZoom';
export type BarDatum = { label: string; value: number; hint?: string; muted?: boolean };

export function BarChart({
  data,
  format,
  height = 150,
  ariaLabel,
  animate = true,
}: {
  data: BarDatum[];
  format: (value: number) => string;
  height?: number;
  ariaLabel: string;
  animate?: boolean;
}) {
  const max = Math.max(...data.map((item) => Math.abs(item.value)), 1);
  const showValues = data.length <= 8;
  const labelStep = Math.ceil(data.length / 12);
  const spec: Chart3DSpec = {
    kind: 'bar',
    title: ariaLabel,
    data: data.map((item) => ({
      label: item.label,
      value: item.value,
      muted: item.muted,
      color: item.muted ? '#64748b' : 'var(--brand)',
    })),
    format,
  };
  return (
    <ChartZoomFrame spec={spec}>
      <div
        className={`bar-chart${animate ? ' animated' : ''}`}
        style={{ height }}
        role="img"
        aria-label={ariaLabel}
      >
      {data.map((item, index) => (
        <div
          className="bar-col"
          key={item.label}
          title={`${item.label}: ${format(item.value)}`}
          aria-label={`${item.label}: ${format(item.value)}`}
        >
          {showValues && <span className="bar-value">{format(item.value)}</span>}
          <div className="bar-track">
            <div
              className={`bar-fill${item.muted ? ' muted' : ''}`}
              style={{
                height: `${Math.max(2, (Math.abs(item.value) / max) * 100)}%`,
                animationDelay: `${Math.min(420, index * 45)}ms`,
              }}
            />
          </div>
            <span className="bar-label">{index % labelStep === 0 ? item.label : ''}</span>
          </div>
        ))}
      </div>
    </ChartZoomFrame>
  );
}

export type LineSeries = {
  name: string;
  color: string;
  dashed?: boolean;
  values: (number | null)[];
};

export function LineChart({
  labels,
  series,
  format,
  height = 170,
  ariaLabel,
  animate = true,
}: {
  labels: string[];
  series: LineSeries[];
  format: (value: number) => string;
  height?: number;
  ariaLabel: string;
  animate?: boolean;
}) {
  const width = 320;
  const padX = 6;
  const padY = 12;
  const all = series.flatMap((item) => item.values.filter((value): value is number => value !== null));
  const max = Math.max(1, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const xOf = (index: number) =>
    padX + (index / Math.max(1, labels.length - 1)) * (width - padX * 2);
  const yOf = (value: number) => height - padY - ((value - min) / span) * (height - padY * 2);
  const spec: Chart3DSpec = {
    kind: 'line',
    title: ariaLabel,
    labels,
    series,
    format,
  };

  return (
    <ChartZoomFrame spec={spec}>
      <div className={`line-chart${animate ? ' animated' : ''}`}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={ariaLabel}
        className="line-svg"
      >
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1={padX}
            x2={width - padX}
            y1={padY + ratio * (height - padY * 2)}
            y2={padY + ratio * (height - padY * 2)}
            className="line-grid"
          />
        ))}
        <line x1={padX} x2={width - padX} y1={height - padY} y2={height - padY} className="line-axis" />
        {series.map((item) => {
          let path = '';
          let open = false;
          item.values.forEach((value, index) => {
            if (value === null) {
              open = false;
              return;
            }
            path += `${open ? 'L' : 'M'} ${xOf(index).toFixed(1)} ${yOf(value).toFixed(1)} `;
            open = true;
          });
          return (
            <g key={item.name}>
              <path
                d={path.trim()}
                fill="none"
                stroke={item.color}
                strokeWidth={item.dashed ? 2 : 2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                pathLength={item.dashed ? undefined : 1}
                className={item.dashed ? undefined : 'line-draw'}
                style={
                  item.dashed
                    ? undefined
                    : { strokeDasharray: 1, strokeDashoffset: animate ? 1 : 0 }
                }
              />
              {!item.dashed && path.trim() && (
                <path
                  d={path.trim()}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  className="flow-line"
                />
              )}
              {item.values.map((value, index) =>
                value === null ? null : (
                  <circle
                    key={index}
                    cx={xOf(index)}
                    cy={yOf(value)}
                    r={2.6}
                    fill={item.color}
                    className="line-dot"
                    style={{ animationDelay: `${Math.min(480, index * 40)}ms` }}
                  >
                    <title>{`${item.name} ${labels[index]}: ${format(value)}`}</title>
                  </circle>
                ),
              )}
            </g>
          );
        })}
      </svg>
      <div className="line-labels">
        {labels.map((label, index) => (
          <span key={`${label}-${index}`}>
            {index % Math.ceil(labels.length / 12) === 0 ? label : ''}
          </span>
        ))}
      </div>
      </div>
    </ChartZoomFrame>
  );
}

export type GaugeSlice = { label: string; value: number; color: string };

/**
 * Setengah lingkaran gaya gauge jarum: busur dibentuk dari rel-rel radial tipis
 * seperti gambar acuan. Tiap hari punya jatah busur sendiri; rel yang terisi
 * sebanyak omzet hari itu terhadap omzet tertinggi, dengan warna hari tersebut.
 * Hari tanpa omzet hanya menampilkan rel redup.
 */
export function HalfPieGauge({
  slices,
  activeIndex,
  onActiveChange,
  caption,
  value,
  ariaLabel,
  animate = true,
  format,
}: {
  slices: GaugeSlice[];
  activeIndex: number;
  onActiveChange?: (index: number) => void;
  caption: string;
  value: string;
  ariaLabel: string;
  animate?: boolean;
  format?: (value: number) => string;
}) {
  const width = 320;
  // Ruang bawah ekstra untuk nilai & keterangan di bawah poros jarum.
  const height = 232;
  const cx = width / 2;
  const cy = 164;
  const outer = 134;
  const inner = 86;
  const pad = 1.6;
  const span = 180 - pad * 2;
  const count = Math.max(slices.length, 1);
  const slot = span / count;
  const dayGap = Math.min(2.4, slot * 0.14);
  const ticksPerDay = 7;
  const max = slices.reduce((top, slice) => Math.max(top, Math.max(0, slice.value)), 0);
  const active = slices.length ? Math.min(Math.max(activeIndex, 0), slices.length - 1) : -1;
  const activeSlice = active >= 0 ? slices[active] : undefined;

  // Sudut 0° = ujung kiri, 180° = ujung kanan; busur atas digambar dari kiri ke kanan.
  const point = (deg: number, radius: number) => {
    const rad = (deg * Math.PI) / 180;
    return { x: cx - radius * Math.cos(rad), y: cy - radius * Math.sin(rad) };
  };

  // Tiap hari mendapat jatah busur yang sama; rel radial terisi sebanyak omzet
  // hari itu terhadap omzet tertinggi, sisanya rel redup seperti gauge acuan.
  const ticks: { index: number; day: number; filled: boolean; x1: number; y1: number; x2: number; y2: number; color: string }[] = [];
  slices.forEach((slice, day) => {
    const start = pad + day * slot + dayGap / 2;
    const step = (slot - dayGap) / ticksPerDay;
    const share = max > 0 ? Math.max(0, slice.value) / max : 0;
    const filledCount = share > 0 ? Math.max(1, Math.round(share * ticksPerDay)) : 0;
    for (let k = 0; k < ticksPerDay; k += 1) {
      const deg = start + (k + 0.5) * step;
      const a = point(deg, inner);
      const b = point(deg, outer);
      ticks.push({
        index: day * ticksPerDay + k,
        day,
        filled: k < filledCount,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        color: slice.color,
      });
    }
  });

  // Jarum menunjuk tengah jatah hari aktif.
  const needleDeg = active >= 0 ? pad + (active + 0.5) * slot : 90;
  const needleTip = point(needleDeg, inner - 4);
  const spec: Chart3DSpec = { kind: 'gauge', title: ariaLabel, slices, format };

  return (
    <ChartZoomFrame spec={spec}>
      <div className={`gauge-chart${animate ? ' animated' : ''}`}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
        {slices.map((slice, day) => (
          <g
            key={`day-${slice.label}`}
            onClick={() => onActiveChange?.(day)}
            style={{ cursor: 'pointer' }}
          >
            <title>{slice.label}</title>
            {ticks.map((tick) => {
              if (tick.day !== day) return null;
              return (
                <line
                  key={`tick-${tick.index}`}
                  className="gauge-tick"
                  x1={tick.x1}
                  y1={tick.y1}
                  x2={tick.x2}
                  y2={tick.y2}
                  stroke={tick.filled ? tick.color : 'var(--line)'}
                  strokeWidth={4.4}
                  strokeLinecap="butt"
                  strokeOpacity={tick.filled ? (day === active ? 1 : 0.78) : 0.7}
                  style={{ animationDelay: `${Math.min(420, tick.index * 8)}ms` }}
                />
              );
            })}
          </g>
        ))}
        <line
          x1={cx}
          y1={cy}
          x2={needleTip.x}
          y2={needleTip.y}
          stroke="var(--ink, #111827)"
          strokeWidth={2.6}
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r={8} fill="#fff" stroke="var(--ink, #111827)" strokeWidth={2.6} />
        <circle cx={cx} cy={cy} r={2.6} fill="var(--ink, #111827)" />
        <text x={cx} y={cy + 32} textAnchor="middle" className="gauge-value">
          {value}
        </text>
        <text x={cx} y={cy + 52} textAnchor="middle" className="gauge-caption">
          {activeSlice ? activeSlice.label : caption}
        </text>
      </svg>
      </div>
    </ChartZoomFrame>
  );
}

export type SmoothSeries = {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  /** Isi area di bawah kurva dengan gradien warna seri. */
  area?: boolean;
};

/** Kurva halus (cardinal spline) dari deretan titik; segmen kosong dilewati. */
function smoothSegments(points: { x: number; y: number; index: number }[]): { d: string; from: number }[] {
  const segments: { d: string; from: number }[] = [];
  let current: { x: number; y: number; index: number }[] = [];
  const flush = () => {
    if (current.length === 0) return;
    if (current.length < 3) {
      segments.push({
        d: current.map((point, i) => `${i === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' '),
        from: current[0].index,
      });
    } else {
      const tension = 0.18;
      let d = `M ${current[0].x.toFixed(1)} ${current[0].y.toFixed(1)}`;
      for (let i = 0; i < current.length - 1; i += 1) {
        const p0 = current[i - 1] ?? current[i];
        const p1 = current[i];
        const p2 = current[i + 1];
        const p3 = current[i + 2] ?? p2;
        const c1x = p1.x + (p2.x - p0.x) * tension;
        const c1y = p1.y + (p2.y - p0.y) * tension;
        const c2x = p2.x - (p3.x - p1.x) * tension;
        const c2y = p2.y - (p3.y - p1.y) * tension;
        d +=
          ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ` +
          `${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      }
      segments.push({ d, from: current[0].index });
    }
    current = [];
  };
  points.forEach((point) => {
    if (current.length === 0 || point.index === current[current.length - 1].index + 1) {
      current.push(point);
    } else {
      flush();
      current.push(point);
    }
  });
  flush();
  return segments;
}

/**
 * Grafik garis motion smooth: kurva halus yang tergambar bertahap, area gradien,
 * dan titik yang muncul berurutan. Dipakai untuk grafik jadwal & akurasi.
 */
export function SmoothLineChart({
  labels,
  series,
  format,
  height = 190,
  ariaLabel,
  animate = true,
  maxValue,
}: {
  labels: string[];
  series: SmoothSeries[];
  format: (value: number) => string;
  height?: number;
  ariaLabel: string;
  animate?: boolean;
  /** Batas atas tetap (mis. 100 untuk persen). */
  maxValue?: number;
}) {
  const gradientPrefix = useId().replace(/:/g, '');
  const width = 360;
  const padX = 12;
  const padY = 16;
  const all = series.flatMap((item) => item.values.filter((value): value is number => value !== null));
  const max = Math.max(1, maxValue ?? 0, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const xOf = (index: number) => padX + (index / Math.max(1, labels.length - 1)) * (width - padX * 2);
  const yOf = (value: number) => height - padY - ((value - min) / span) * (height - padY * 2);
  const spec: Chart3DSpec = { kind: 'line', title: ariaLabel, labels, series, format, maxValue };

  return (
    <ChartZoomFrame spec={spec}>
      <div className={`smooth-chart${animate ? ' animated' : ''}`} style={{ height }}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={ariaLabel}>
        <defs>
          {series.map((item, index) => (
            <linearGradient key={item.name} id={`${gradientPrefix}-${index}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={item.color} stopOpacity="0.34" />
              <stop offset="100%" stopColor={item.color} stopOpacity="0.02" />
            </linearGradient>
          ))}
        </defs>
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1={padX}
            x2={width - padX}
            y1={padY + ratio * (height - padY * 2)}
            y2={padY + ratio * (height - padY * 2)}
            className="line-grid"
          />
        ))}
        <line x1={padX} x2={width - padX} y1={height - padY} y2={height - padY} className="line-axis" />
        {series.map((item, seriesIndex) => {
          const points = item.values
            .map((value, index) => (value === null ? null : { x: xOf(index), y: yOf(value), index }))
            .filter((point): point is { x: number; y: number; index: number } => point !== null);
          const segments = smoothSegments(points);
          return (
            <g key={item.name}>
              {item.area &&
                segments.map((segment, index) => (
                  <path
                    key={`area-${index}`}
                    d={`${segment.d} L ${points[points.length - 1].x.toFixed(1)} ${height - padY} L ${points[0].x.toFixed(
                      1,
                    )} ${height - padY} Z`}
                    fill={`url(#${gradientPrefix}-${seriesIndex})`}
                    className="smooth-area"
                  />
                ))}
              {!item.dashed &&
                segments.map((segment, index) => (
                  <path
                    key={`flow-${index}`}
                    d={segment.d}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    className="flow-line"
                  />
                ))}
              {segments.map((segment, index) => (
                <path
                  key={`line-${index}`}
                  d={segment.d}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={item.dashed ? 2 : 2.6}
                  strokeDasharray={item.dashed ? '5 5' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  pathLength={item.dashed ? undefined : 1}
                  className={item.dashed ? undefined : 'smooth-line'}
                  style={
                    item.dashed
                      ? undefined
                      : { strokeDasharray: 1, strokeDashoffset: animate ? 1 : 0 }
                  }
                />
              ))}
              {points.map((point) => (
                <circle
                  key={point.index}
                  cx={point.x}
                  cy={point.y}
                  r={2.8}
                  fill={item.color}
                  className="smooth-dot"
                  style={{ animationDelay: `${Math.min(700, point.index * 45)}ms` }}
                >
                  <title>{`${item.name} ${labels[point.index]}: ${format(item.values[point.index] as number)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="line-labels">
        {labels.map((label, index) => (
          <span key={`${label}-${index}`}>{index % Math.ceil(labels.length / 10) === 0 ? label : ''}</span>
        ))}
      </div>
      </div>
    </ChartZoomFrame>
  );
}

/** Sampling padat kurva halus supaya batas area arsiran menempel persis di garis. */
function splineSamples(points: { x: number; y: number }[], steps = 14): { x: number; y: number }[] {
  if (points.length === 0) return [];
  if (points.length < 3) return points.map((point) => ({ x: point.x, y: point.y }));
  const tension = 0.18;
  const samples: { x: number; y: number }[] = [{ x: points[0].x, y: points[0].y }];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const mt = 1 - t;
      samples.push({
        x: mt * mt * mt * p1.x + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * p2.x,
        y: mt * mt * mt * p1.y + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * p2.y,
      });
    }
  }
  return samples;
}

/** Kilau arsiran: hijau muda saat kurva utama di atas pembanding, oranye muda saat di bawah. */
const DIFF_UP = { hatch: '#5aa86e', fill: '#8ecb9b', fillOpacity: 0.18 };
const DIFF_DOWN = { hatch: '#e09042', fill: '#f4bd84', fillOpacity: 0.22 };

/**
 * Difference Spline Chart: dua kurva melengkung halus dengan area di antaranya
 * diarsir diagonal tipis — hijau muda saat garis utama di atas garis pembanding,
 * oranye muda saat di bawah. Dipakai untuk omzet vs laba kotor.
 */
export function DifferenceSplineChart({
  labels,
  upper,
  lower,
  format,
  height = 232,
  ariaLabel,
  animate = true,
}: {
  labels: string[];
  upper: { name: string; color: string; values: number[] };
  lower: { name: string; color: string; values: number[] };
  format: (value: number) => string;
  height?: number;
  ariaLabel: string;
  animate?: boolean;
}) {
  const prefix = useId().replace(/:/g, '');
  const width = 380;
  const padX = 14;
  const padY = 18;
  const all = [...upper.values, ...lower.values];
  const max = Math.max(1, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const xOf = (index: number) => padX + (index / Math.max(1, labels.length - 1)) * (width - padX * 2);
  const yOf = (value: number) => height - padY - ((value - min) / span) * (height - padY * 2);

  const upperPoints = upper.values.map((value, index) => ({ x: xOf(index), y: yOf(value), index }));
  const lowerPoints = lower.values.map((value, index) => ({ x: xOf(index), y: yOf(value), index }));
  const baseline = height - padY;
  const upperPath = smoothSegments(upperPoints)[0]?.d ?? '';
  const lowerPath = smoothSegments(lowerPoints)[0]?.d ?? '';

  // Area antar kurva dipotong per titik potong, lalu diarsir sesuai arah selisihnya.
  const diffRegions = (() => {
    const upperSamples = splineSamples(upperPoints);
    const lowerSamples = splineSamples(lowerPoints);
    if (upperSamples.length < 2 || upperSamples.length !== lowerSamples.length) return [];
    const diffAt = (index: number) => lowerSamples[index].y - upperSamples[index].y;
    const buildPath = (upperRun: { x: number; y: number }[], lowerRun: { x: number; y: number }[]) => {
      const forward = upperRun.map((point) => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' L ');
      const backward = [...lowerRun]
        .reverse()
        .map((point) => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
        .join(' L ');
      return `M ${forward} L ${backward} Z`;
    };
    const regions: { positive: boolean; d: string }[] = [];
    let positive = diffAt(0) >= 0;
    let runUpper = [upperSamples[0]];
    let runLower = [lowerSamples[0]];
    for (let i = 1; i < upperSamples.length; i += 1) {
      const nextPositive = diffAt(i) >= 0;
      if (nextPositive === positive) {
        runUpper.push(upperSamples[i]);
        runLower.push(lowerSamples[i]);
        continue;
      }
      const d0 = Math.abs(diffAt(i - 1));
      const d1 = Math.abs(diffAt(i));
      const t = d0 + d1 === 0 ? 0 : d0 / (d0 + d1);
      const cross = {
        x: upperSamples[i - 1].x + (upperSamples[i].x - upperSamples[i - 1].x) * t,
        y: upperSamples[i - 1].y + (upperSamples[i].y - upperSamples[i - 1].y) * t,
      };
      runUpper.push(cross);
      runLower.push(cross);
      regions.push({ positive, d: buildPath(runUpper, runLower) });
      runUpper = [cross, upperSamples[i]];
      runLower = [cross, lowerSamples[i]];
      positive = nextPositive;
    }
    regions.push({ positive, d: buildPath(runUpper, runLower) });
    return regions;
  })();

  const spec: Chart3DSpec = {
    kind: 'diff',
    title: ariaLabel,
    labels,
    series: [
      { name: upper.name, color: upper.color, values: upper.values, area: true },
      { name: lower.name, color: lower.color, values: lower.values },
    ],
    format,
  };

  return (
    <ChartZoomFrame spec={spec}>
      <div className={`diff-spline${animate ? ' animated' : ''}`} style={{ height }}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={ariaLabel}>
        <defs>
          <pattern id={`${prefix}-up`} patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke={DIFF_UP.hatch} strokeWidth="1.1" strokeOpacity="0.6" />
          </pattern>
          <pattern id={`${prefix}-down`} patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke={DIFF_DOWN.hatch} strokeWidth="1.1" strokeOpacity="0.65" />
          </pattern>
        </defs>
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1={padX}
            x2={width - padX}
            y1={padY + ratio * (height - padY * 2)}
            y2={padY + ratio * (height - padY * 2)}
            className="line-grid"
          />
        ))}
        <line x1={padX} x2={width - padX} y1={baseline} y2={baseline} className="line-axis" />

        {/* Arsiran diagonal: hijau muda saat garis utama di atas, oranye muda saat di bawah. */}
        {diffRegions.map((region, index) => (
          <g
            key={`band-${index}`}
            className="diff-region"
            style={{ animationDelay: `${Math.min(360, index * 70)}ms` }}
          >
            <path
              d={region.d}
              fill={region.positive ? DIFF_UP.fill : DIFF_DOWN.fill}
              fillOpacity={region.positive ? DIFF_UP.fillOpacity : DIFF_DOWN.fillOpacity}
              stroke="none"
            />
            <path d={region.d} fill={`url(#${prefix}-${region.positive ? 'up' : 'down'})`} stroke="none" />
            <path
              d={region.d}
              fill="none"
              stroke={region.positive ? DIFF_UP.hatch : DIFF_DOWN.hatch}
              strokeOpacity="0.2"
              strokeWidth="0.8"
            />
          </g>
        ))}

        {[
          { key: 'upper', series: upper, path: upperPath, points: upperPoints },
          { key: 'lower', series: lower, path: lowerPath, points: lowerPoints },
        ].map(({ key, series, path, points }) => (
          <g key={key}>
            {path && (
              <path
                d={path}
                fill="none"
                stroke={series.color}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="flow-line"
              />
            )}
            {path && (
              <path
                d={path}
                fill="none"
                stroke={series.color}
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                pathLength={1}
                className="smooth-line"
                style={{ strokeDasharray: 1, strokeDashoffset: animate ? 1 : 0 }}
              />
            )}
            {points.map((point) => (
              <circle
                key={point.index}
                cx={point.x}
                cy={point.y}
                r={2.9}
                fill={series.color}
                className="smooth-dot"
                style={{ animationDelay: `${Math.min(700, point.index * 45)}ms` }}
              >
                <title>{`${series.name} ${labels[point.index]}: ${format(series.values[point.index])}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <div className="line-labels">
        {labels.map((label, index) => {
          const step = Math.max(1, Math.ceil(labels.length / 6));
          const last = labels.length - 1;
          const show = index === last || (index % step === 0 && last - index >= step);
          return <span key={`${label}-${index}`}>{show ? label : ''}</span>;
        })}
      </div>
      </div>
    </ChartZoomFrame>
  );
}

/** Sparkline mini: kurva halus + area tipis, tergambar lalu alirannya berdenyut halus. */
export function Sparkline({
  values,
  color = 'var(--brand)',
  height = 34,
  ariaLabel,
  animate = true,
}: {
  values: number[];
  color?: string;
  height?: number;
  ariaLabel: string;
  animate?: boolean;
}) {
  const prefix = useId().replace(/:/g, '');
  const width = 132;
  const padY = 4;
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const xOf = (index: number) => (index / Math.max(1, values.length - 1)) * width;
  const yOf = (value: number) => height - padY - ((value - min) / span) * (height - padY * 2);
  const points = values.map((value, index) => ({ x: xOf(index), y: yOf(value), index }));
  const path = smoothSegments(points)[0]?.d ?? '';
  const area = path ? `${path} L ${width} ${height} L 0 ${height} Z` : '';
  const spec: Chart3DSpec = {
    kind: 'line',
    title: ariaLabel,
    labels: values.map((_, index) => String(index + 1)),
    series: [{ name: ariaLabel, color, values, area: true }],
  };

  return (
    <ChartZoomFrame spec={spec}>
      <div className={`sparkline${animate ? ' animated' : ''}`} style={{ height, color }}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={ariaLabel}>
        <defs>
          <linearGradient id={`${prefix}-spark`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {area && <path d={area} fill={`url(#${prefix}-spark)`} className="spark-area" />}
        {path && (
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            pathLength={1}
            className="spark-line"
            style={{ strokeDasharray: 1, strokeDashoffset: animate ? 1 : 0 }}
          />
        )}
        {path && (
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            className="flow-line"
          />
        )}
      </svg>
      </div>
    </ChartZoomFrame>
  );
}

/** Angka yang berjalan mulus dari 0 ke nilai akhir (untuk kartu count). */
export function CountUp({
  value,
  format,
  animate = true,
  duration = 820,
}: {
  value: number;
  format: (value: number) => string;
  animate?: boolean;
  duration?: number;
}) {
  const [display, setDisplay] = useState(animate ? 0 : value);
  useEffect(() => {
    if (!animate || value === 0) {
      setDisplay(value);
      return undefined;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(value * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, animate, duration]);
  return <>{format(display)}</>;
}
