import { useEffect, useState } from 'react';
import type { Chart3DSpec } from '../lib/chart3d';
import { ChartZoomFrame } from './ChartZoom';

export type PieSlice = { label: string; value: number; color: string };

/** Donut chart with a needle that points at the active slice. */
export function PieChart({
  slices,
  size = 228,
  thickness = 36,
  activeIndex = 0,
  onActiveChange,
  animate = true,
  title,
  format,
}: {
  slices: PieSlice[];
  size?: number;
  thickness?: number;
  activeIndex?: number;
  onActiveChange?: (index: number) => void;
  animate?: boolean;
  title?: string;
  format?: (value: number) => string;
}) {
  // Jarum menyapu dari posisi atas ke slice aktif saat chart pertama tampil.
  const [swept, setSwept] = useState(!animate);
  useEffect(() => {
    if (!animate) {
      setSwept(true);
      return;
    }
    setSwept(false);
    const id = window.setTimeout(() => setSwept(true), 60);
    return () => window.clearTimeout(id);
  }, [animate]);
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
  const center = size / 2;
  // Leave room so the active slice's thicker stroke stays inside the viewBox.
  const radius = (size - thickness - 4) / 2;
  const hole = radius - thickness / 2;
  const circumference = 2 * Math.PI * radius;
  const active = slices.length ? Math.min(Math.max(activeIndex, 0), slices.length - 1) : -1;

  // Needle angle measured clockwise from 12 o'clock, at the middle of the active slice.
  let angle = 0;
  let walked = 0;
  slices.forEach((slice, index) => {
    const share = total > 0 ? Math.max(0, slice.value) / total : 0;
    if (index === active) angle = (walked + share / 2) * 360;
    walked += share;
  });

  const needleLength = Math.max(hole - 6, 12);
  const activeSlice = active >= 0 ? slices[active] : undefined;
  const activeShare = activeSlice && total > 0 ? (Math.max(0, activeSlice.value) / total) * 100 : 0;
  let offset = 0;
  const spec: Chart3DSpec = {
    kind: 'pie',
    title: title ?? 'Diagram Lingkaran',
    slices: slices.map((slice) => ({ label: slice.label, value: slice.value, color: slice.color })),
    format,
  };

  return (
    <ChartZoomFrame spec={spec} layout="inline">
      <div className={`pie-chart${animate ? ' animated' : ''}`} style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        role="img"
        aria-label={
          activeSlice
            ? `Diagram lingkaran penjualan, ${activeSlice.label} ${activeShare.toFixed(1)} persen`
            : 'Diagram lingkaran penjualan'
        }
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--line)"
          strokeWidth={thickness}
        />
        {total > 0 &&
          slices.map((slice, index) => {
            const value = Math.max(0, slice.value);
            if (!value) return null;
            const dash = (value / total) * circumference;
            const element = (
              <circle
                key={slice.label}
                className="pie-slice"
                style={{ animationDelay: `${Math.min(360, index * 70)}ms` }}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={index === active ? thickness + 3 : thickness}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
                transform={`rotate(-90 ${center} ${center})`}
                onMouseEnter={() => onActiveChange?.(index)}
                onClick={() => onActiveChange?.(index)}
              />
            );
            offset += dash;
            return element;
          })}
        <g
          className="pie-needle"
          style={{
            transform: `rotate(${swept ? angle : 0}deg)`,
            transformOrigin: 'center',
            transformBox: 'view-box',
            transition: animate ? 'transform 0.9s cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
          }}
        >
          <path
            d={`M ${center} ${center - needleLength} L ${center - 3.6} ${center - 4} L ${center} ${center + 9} L ${center + 3.6} ${center - 4} Z`}
            fill="var(--ink)"
          />
        </g>
        <circle
          cx={center}
          cy={center}
          r={9}
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth={2.5}
        />
        <circle cx={center} cy={center} r={2.6} fill="var(--ink)" />
      </svg>
      </div>
    </ChartZoomFrame>
  );
}
