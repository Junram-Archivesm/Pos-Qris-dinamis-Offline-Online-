import { useId } from 'react';
import type { Chart3DSpec } from '../lib/chart3d';
import { ChartZoomFrame } from './ChartZoom';

/**
 * Sankey diagram tiga kolom bergaya "flow" gelap: pita aliran bergradien,
 * kilatan cahaya yang bergerak sepanjang aliran, dan transisi hover halus.
 * Dibuat dengan SVG murni + CSS supaya tidak menambah dependensi berat
 * (D3/ECharts/Framer Motion) ke bundel offline-first.
 */
export type SankeyDatum = { name: string; value: number; color: string };

type PositionedNode = SankeyDatum & { x: number; y: number; h: number };

export function SankeyChart({
  sources,
  middle,
  targets,
  format,
  animate = true,
  ariaLabel,
}: {
  sources: SankeyDatum[];
  middle: SankeyDatum;
  targets: SankeyDatum[];
  format: (value: number) => string;
  animate?: boolean;
  ariaLabel: string;
}) {
  const prefix = useId().replace(/:/g, '');
  const width = 960;
  const height = 344;
  const colX = [26, 360, 692];
  const nodeW = 22;
  const gap = 16;
  const top = 62;
  const avail = height - top - 26;
  const total = Math.max(1, middle.value);
  const scale = (avail - gap) / total;
  const columns: SankeyDatum[][] = [sources, [middle], targets];

  const layout: PositionedNode[][] = columns.map((items, column) => {
    let y = top;
    return items.map((item) => {
      const node: PositionedNode = {
        ...item,
        x: colX[column],
        y,
        h: Math.max(14, item.value * scale),
      };
      y += node.h + gap;
      return node;
    });
  });

  const allNodes = layout.flat();
  const outCursor = new Map(allNodes.map((node) => [node.name, node.y]));
  const inCursor = new Map(allNodes.map((node) => [node.name, node.y]));
  const links: {
    key: string;
    from: PositionedNode;
    to: PositionedNode;
    thickness: number;
    d: string;
    center: string;
    grad: string;
    percent: number;
    value: number;
  }[] = [];

  const addLink = (from: PositionedNode, to: PositionedNode, value: number, key: string) => {
    const thickness = Math.max(2, value * scale);
    const y1 = outCursor.get(from.name) ?? from.y;
    const y2 = inCursor.get(to.name) ?? to.y;
    outCursor.set(from.name, y1 + thickness);
    inCursor.set(to.name, y2 + thickness);
    const x1 = from.x + nodeW;
    const x2 = to.x;
    const cx = (x1 + x2) / 2;
    links.push({
      key,
      from,
      to,
      thickness,
      value,
      percent: (value / total) * 100,
      grad: `${prefix}-grad-${links.length}`,
      d: [
        `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
        `C ${cx.toFixed(1)} ${y1.toFixed(1)}, ${cx.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        `L ${x2.toFixed(1)} ${(y2 + thickness).toFixed(1)}`,
        `C ${cx.toFixed(1)} ${(y2 + thickness).toFixed(1)}, ${cx.toFixed(1)} ${(y1 + thickness).toFixed(1)}, ${x1.toFixed(1)} ${(y1 + thickness).toFixed(1)}`,
        'Z',
      ].join(' '),
      center: `M ${x1.toFixed(1)} ${(y1 + thickness / 2).toFixed(1)} C ${cx.toFixed(1)} ${(y1 + thickness / 2).toFixed(1)}, ${cx.toFixed(1)} ${(y2 + thickness / 2).toFixed(1)}, ${x2.toFixed(1)} ${(y2 + thickness / 2).toFixed(1)}`,
    });
  };

  const middleNode = layout[1][0];
  layout[0].forEach((node) => addLink(node, middleNode, node.value, `in-${node.name}`));
  layout[2].forEach((node) => addLink(middleNode, node, node.value, `out-${node.name}`));

  const headings = ['1. Sumber', '2. Dana masuk', '3. Alokasi'];
  const spec: Chart3DSpec = {
    kind: 'sankey',
    title: ariaLabel,
    sources: sources.map((item) => ({ label: item.name, value: item.value, color: item.color })),
    middle: { label: middle.name, value: middle.value, color: middle.color },
    targets: targets.map((item) => ({ label: item.name, value: item.value, color: item.color })),
    format,
  };

  return (
    <ChartZoomFrame spec={spec}>
      <div className={`sankey-dark${animate ? ' animated' : ''}`}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
        <defs>
          {links.map((link) => (
            <linearGradient key={link.grad} id={link.grad} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={link.from.color} stopOpacity="0.85" />
              <stop offset="100%" stopColor={link.to.color} stopOpacity="0.85" />
            </linearGradient>
          ))}
          <filter id={`${prefix}-glow`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>

        {headings.map((heading, index) => (
          <text key={heading} x={colX[index]} y={28} className="sankey-heading">
            {heading}
          </text>
        ))}

        {/* Pita aliran */}
        {links.map((link, index) => (
          <g
            key={link.key}
            className="sankey-link"
            style={{ animationDelay: `${Math.min(480, index * 90)}ms` }}
          >
            <path
              d={link.d}
              fill={`url(#${link.grad})`}
              opacity="0.32"
              filter={`url(#${prefix}-glow)`}
              className="sankey-glow"
            />
            <path d={link.d} fill={`url(#${link.grad})`} opacity="0.34" className="sankey-ribbon" />
            <path d={link.d} fill="none" stroke={link.to.color} strokeOpacity="0.35" strokeWidth="1" />
            <path d={link.center} className="sankey-streak" />
            <path
              d={link.center}
              className="sankey-streak sankey-streak-b"
              style={{ animationDelay: `${900 + index * 420}ms` }}
            />
            <title>{`${link.from.name} → ${link.to.name}: ${format(link.value)} (${link.percent.toFixed(
              1,
            )}%)`}</title>
          </g>
        ))}

        {/* Node */}
        {layout.map((column) =>
          column.map((node, index) => (
            <g
              key={node.name}
              className="sankey-node"
              style={{ animationDelay: `${Math.min(420, index * 80)}ms` }}
            >
              <rect
                x={node.x}
                y={node.y}
                width={nodeW}
                height={node.h}
                rx={11}
                fill={node.color}
                fillOpacity="0.92"
              />
              <rect
                x={node.x}
                y={node.y}
                width={nodeW}
                height={node.h}
                rx={11}
                fill="none"
                stroke={node.color}
                strokeOpacity="0.6"
              />
              <text x={node.x + nodeW + 12} y={node.y + 16} className="sankey-name">
                {node.name}
              </text>
              <text x={node.x + nodeW + 12} y={node.y + 32} className="sankey-meta">
                {`${((node.value / total) * 100).toFixed(0)}% • ${format(node.value)}`}
              </text>
            </g>
          )),
        )}
      </svg>
      </div>
    </ChartZoomFrame>
  );
}
