import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { PieSlice } from './PieChart';
import type { Chart3DSpec } from '../lib/chart3d';
import { ChartZoomFrame } from './ChartZoom';

/**
 * Diagram radial: setiap kategori jadi satu cincin. Panjang busur menunjukkan
 * porsinya, cincin terluar adalah kategori terbesar. Pusat menampilkan
 * persentase kategori yang sedang aktif.
 */
export function RadialChart({
  slices,
  activeIndex = 0,
  onActiveChange,
  animate = true,
  size = 320,
  title,
  format,
}: {
  slices: PieSlice[];
  activeIndex?: number;
  onActiveChange?: (index: number) => void;
  animate?: boolean;
  size?: number;
  title?: string;
  format?: (value: number) => string;
}) {
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
  const count = slices.length;
  const center = size / 2;

  // Cincin dibuat setipis mungkin agar lubang tengah tetap muat untuk angka.
  const outer = center - 10;
  const innerTarget = 44;
  const gap = 4;
  const ringWidth = Math.max(5, Math.min(14, (outer - innerTarget - gap * (count - 1)) / Math.max(1, count)));
  const hole = Math.max(30, outer - count * (ringWidth + gap) + gap);

  const signature = useMemo(
    () => slices.map((slice) => `${slice.label}:${slice.value}`).join('|'),
    [slices],
  );

  const [progress, setProgress] = useState(animate ? 0 : 1);
  const frame = useRef(0);

  useEffect(() => {
    if (!animate) {
      setProgress(1);
      return;
    }
    setProgress(0);
    const start = performance.now();
    const duration = 950;
    const tick = (now: number) => {
      const elapsed = now - start;
      const linear = Math.min(1, elapsed / duration);
      setProgress(1 - Math.pow(1 - linear, 3));
      if (linear < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [animate, signature]);

  if (!count) {
    return <div className="radial-empty">Belum ada data untuk diagram.</div>;
  }

  const active = Math.min(Math.max(activeIndex, 0), count - 1);
  const activeLabel = slices[active]?.label ?? '—';
  const shortLabel = activeLabel.length > 14 ? `${activeLabel.slice(0, 13)}…` : activeLabel;
  const spec: Chart3DSpec = {
    kind: 'radial',
    title: title ?? 'Diagram Radial',
    slices: slices.map((slice) => ({ label: slice.label, value: slice.value, color: slice.color })),
    format,
  };

  return (
    <ChartZoomFrame spec={spec} layout="inline">
      <div className={`radial-chart${animate ? ' animated' : ''}`} style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        role="img"
        aria-label={`Diagram radial penjualan, ${count} kategori, ${slices[active]?.label ?? ''} ${((Math.max(0, slices[active]?.value ?? 0) / (total || 1)) * 100).toFixed(1)} persen`}
      >
        {slices.map((slice, index) => {
          const radius = outer - ringWidth / 2 - index * (ringWidth + gap);
          const circumference = 2 * Math.PI * radius;
          const share = total > 0 ? Math.max(0, slice.value) / total : 0;
          const delay = (index / count) * 0.45;
          const local = Math.max(0, Math.min(1, (progress - delay) / (1 - delay || 1)));
          const dash = circumference * share * local;
          const isActive = index === active;
          return (
            <g
              key={slice.label}
              className={`radial-ring${isActive ? ' active' : ''}`}
              onMouseEnter={() => onActiveChange?.(index)}
              onClick={() => onActiveChange?.(index)}
            >
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="var(--line)"
                strokeWidth={ringWidth}
              />
              {share > 0 && (
                <circle
                  className="radial-arc"
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={isActive ? ringWidth + 2 : ringWidth}
                  strokeLinecap="round"
                  strokeDasharray={`${Math.max(0.01, dash)} ${Math.max(0.01, circumference)}`}
                  transform={`rotate(-90 ${center} ${center})`}
                />
              )}
              {animate && share > 0 && (
                <g
                  className="radial-traveler"
                  style={
                    {
                      '--arc-angle': `${share * 360}deg`,
                      '--travel-duration': `${6.5 + (index % 5) * 1.3}s`,
                    } as CSSProperties
                  }
                >
                  <circle cx={center} cy={center - radius} r={ringWidth * 0.95} fill={slice.color} opacity={0.16} />
                  <circle cx={center} cy={center - radius} r={2.1} fill={slice.color} />
                </g>
              )}
            </g>
          );
        })}

        {animate && (
          <circle
            className="radial-orbit-dash"
            cx={center}
            cy={center}
            r={Math.max(24, hole + 6)}
            fill="none"
            stroke="var(--line)"
            strokeWidth={1}
            strokeDasharray="2 7"
          />
        )}

        <text
          className="radial-center-value"
          x={center}
          y={center - 2}
          textAnchor="middle"
          dominantBaseline="middle"
        >
          {((Math.max(0, slices[active]?.value ?? 0) / (total || 1)) * 100).toFixed(1)}%
        </text>
        <text
          className="radial-center-label"
          x={center}
          y={center + 20}
          textAnchor="middle"
          dominantBaseline="middle"
        >
          {shortLabel}
        </text>
      </svg>
      </div>
    </ChartZoomFrame>
  );
}
