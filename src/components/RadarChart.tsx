import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Chart3DSpec } from '../lib/chart3d';
import { ChartZoomFrame } from './ChartZoom';

export type RadarAxis = {
  label: string;
  value: number;
  color?: string;
};

/** Angka ringkas untuk teks di tengah radar yang ruangnya sempit. */
function compactRadarValue(value: number, format: (value: number) => string): string {
  const abs = Math.abs(value);
  const currency = /^Rp/i.test(format(0));
  let text: string;
  if (abs >= 1_000_000_000) text = `${(value / 1_000_000_000).toFixed(1).replace('.', ',')} M`;
  else if (abs >= 1_000_000) text = `${(value / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  else if (abs >= 1_000) text = `${Math.round(value / 1_000)} rb`;
  else text = format(value).replace(/^Rp\s*/i, '');
  return currency ? `Rp ${text}` : text;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Diagram radar (spider) 2D dengan animasi live: bentuk poligon bergerak
 * mulus saat nilai berubah, titik berdenyut, sapuan radar berputar, dan cincin
 * gelombang memancar dari pusat. Klik chart membuka versi 3D (Three.js).
 */
export function RadarChart({
  axes,
  title,
  format,
  animate = true,
  size = 320,
  color = 'var(--brand, #a84e1c)',
}: {
  axes: RadarAxis[];
  title: string;
  format: (value: number) => string;
  animate?: boolean;
  size?: number;
  color?: string;
}) {
  const gradientId = useId().replace(/:/g, '');
  const count = axes.length;
  const center = size / 2;
  const radius = size * 0.33;
  const labelRadius = radius + size * 0.095;
  const targets = useMemo(() => axes.map((axis) => Math.max(0, axis.value)), [axes]);
  const valuesKey = useMemo(
    () => axes.map((axis) => `${axis.label}:${Math.max(0, axis.value)}`).join('|'),
    [axes],
  );
  const [shown, setShown] = useState<number[]>(() =>
    animate && !prefersReducedMotion() ? axes.map(() => 0) : targets,
  );
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  // Transisi mulus dari nilai yang sedang tampil menuju nilai baru.
  useEffect(() => {
    const next = targetsRef.current;
    if (!animate || prefersReducedMotion()) {
      shownRef.current = next;
      setShown(next);
      return undefined;
    }
    const from =
      shownRef.current.length === next.length ? [...shownRef.current] : next.map(() => 0);
    const startedAt = performance.now();
    const duration = 720;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = easeOutCubic(t);
      const current = next.map((value, index) => from[index] + (value - from[index]) * eased);
      shownRef.current = current;
      setShown(current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [animate, valuesKey]);

  const max = Math.max(1, ...targets);
  const total = targets.reduce((sum, value) => sum + value, 0);
  const peakIndex = targets.reduce(
    (best, value, index) => (value > targets[best] ? index : best),
    Math.max(0, count - 1),
  );
  const peakAxis = axes[peakIndex];

  const pointAt = (index: number, ratio: number) => {
    const angle = -Math.PI / 2 + (index / Math.max(1, count)) * Math.PI * 2;
    const r = radius * Math.max(0, Math.min(1, ratio));
    return { x: center + Math.cos(angle) * r, y: center + Math.sin(angle) * r, angle };
  };
  const ringPoints = (ratio: number) =>
    axes
      .map((_, index) => {
        const p = pointAt(index, ratio);
        return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
      })
      .join(' ');
  const dataPoints = shown
    .map((value, index) => {
      const p = pointAt(index, value / max);
      return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    })
    .join(' ');

  const spec: Chart3DSpec = {
    kind: 'radar',
    title,
    axes: axes.map((axis) => ({
      label: axis.label,
      value: Math.max(0, axis.value),
      color: axis.color,
    })),
    format,
  };

  if (count < 3) {
    return <div className="radar-empty">Data radar butuh minimal 3 sumbu.</div>;
  }

  return (
    <ChartZoomFrame spec={spec} layout="inline" className="radar-frame">
      <div className={`radar-chart${animate ? ' animated' : ''}`} style={{ color }}>
        <div className="radar-graphic" style={{ width: size }}>
          <svg
            viewBox={`0 0 ${size} ${size}`}
            role="img"
            aria-label={`${title}. ${count} sumbu. Nilai tertinggi ${peakAxis?.label ?? '-'} ${format(
              targets[peakIndex] ?? 0,
            )}. Total ${format(total)}.`}
          >
            <defs>
              <radialGradient id={`${gradientId}-fill`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.42" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.1" />
              </radialGradient>
              <linearGradient id={`${gradientId}-sweep`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.3" />
              </linearGradient>
            </defs>

            {[0.3, 0.55, 0.8, 1].map((ratio) => (
              <polygon key={ratio} className="radar-ring" points={ringPoints(ratio)} />
            ))}
            {axes.map((axis, index) => {
              const p = pointAt(index, 1);
              return (
                <line
                  key={`${axis.label}-spoke-${index}`}
                  className="radar-spoke"
                  x1={center}
                  y1={center}
                  x2={p.x}
                  y2={p.y}
                />
              );
            })}

            {animate && (
              <g
                className="radar-sweep"
                style={{ transformOrigin: `${center}px ${center}px` }}
              >
                <path
                  d={`M ${center} ${center} L ${center + radius} ${center} A ${radius} ${radius} 0 0 1 ${
                    center + radius * Math.cos(Math.PI / 3)
                  } ${center + radius * Math.sin(Math.PI / 3)} Z`}
                  fill={`url(#${gradientId}-sweep)`}
                />
                <line
                  className="radar-sweep-line"
                  x1={center}
                  y1={center}
                  x2={center + radius}
                  y2={center}
                />
              </g>
            )}

            {animate && (
              <>
                <circle
                  className="radar-ping radar-ping-1"
                  cx={center}
                  cy={center}
                  r={radius}
                />
                <circle
                  className="radar-ping radar-ping-2"
                  cx={center}
                  cy={center}
                  r={radius}
                />
              </>
            )}

            <polygon
              className="radar-area"
              points={dataPoints}
              fill={`url(#${gradientId}-fill)`}
              stroke="currentColor"
            />

            {shown.map((value, index) => {
              const p = pointAt(index, value / max);
              // Titik yang jatuh di area teks tengah tidak digambar agar tidak menumpuk di atas nilainya.
              if (!(value > 0) || Math.hypot(p.x - center, p.y - center) < 28) return null;
              const axisColor = axes[index]?.color ?? 'currentColor';
              return (
                <g key={`${axes[index]?.label ?? 'axis'}-dot-${index}`}>
                  <circle
                    className="radar-dot-halo"
                    cx={p.x}
                    cy={p.y}
                    r={8}
                    stroke={axisColor}
                    style={{ animationDelay: `${index * 0.2}s` }}
                  />
                  <circle
                    className="radar-dot"
                    cx={p.x}
                    cy={p.y}
                    r={4.4}
                    fill={axisColor}
                    style={{ animationDelay: `${index * 0.2}s` }}
                  />
                </g>
              );
            })}

            {axes.map((axis, index) => {
              const p = pointAt(index, 1);
              const lx = center + Math.cos(p.angle) * labelRadius;
              const ly = center + Math.sin(p.angle) * labelRadius;
              const cos = Math.cos(p.angle);
              const anchor = Math.abs(cos) < 0.25 ? 'middle' : cos > 0 ? 'start' : 'end';
              return (
                <text
                  key={`${axis.label}-label-${index}`}
                  className={`radar-axis-label${index === peakIndex && total > 0 ? ' peak' : ''}`}
                  x={lx}
                  y={ly}
                  textAnchor={anchor}
                  dominantBaseline="middle"
                >
                  {axis.label}
                </text>
              );
            })}

            <text
              className="radar-center-value"
              x={center}
              y={center - 5}
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {compactRadarValue(targets[peakIndex] ?? 0, format)}
            </text>
            <text
              className="radar-center-label"
              x={center}
              y={center + 11}
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {total > 0 && peakAxis ? `puncak ${peakAxis.label}` : 'belum ada data'}
            </text>
          </svg>
        </div>

        <div className="radar-legend">
          {axes.map((axis, index) => (
            <div
              className={`radar-legend-row${index === peakIndex && total > 0 ? ' peak' : ''}`}
              key={`${axis.label}-row-${index}`}
            >
              <span
                className="radar-legend-dot"
                style={{ background: axis.color ?? color }}
              />
              <span className="radar-legend-name">{axis.label}</span>
              <strong>{format(targets[index] ?? 0)}</strong>
            </div>
          ))}
        </div>
      </div>
    </ChartZoomFrame>
  );
}
