/**
 * Grafik kecil tanpa dependensi: batang (transaksi per minggu), garis (rata-rata
 * nilai transaksi & prediksi laba), dan pie setengah lingkaran dengan jarum.
 */
export type BarDatum = { label: string; value: number; hint?: string; muted?: boolean };

export function BarChart({
  data,
  format,
  height = 150,
  ariaLabel,
}: {
  data: BarDatum[];
  format: (value: number) => string;
  height?: number;
  ariaLabel: string;
}) {
  const max = Math.max(...data.map((item) => Math.abs(item.value)), 1);
  const showValues = data.length <= 8;
  const labelStep = Math.ceil(data.length / 12);
  return (
    <div className="bar-chart" style={{ height }} role="img" aria-label={ariaLabel}>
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
              style={{ height: `${Math.max(2, (Math.abs(item.value) / max) * 100)}%` }}
            />
          </div>
          <span className="bar-label">{index % labelStep === 0 ? item.label : ''}</span>
        </div>
      ))}
    </div>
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
}: {
  labels: string[];
  series: LineSeries[];
  format: (value: number) => string;
  height?: number;
  ariaLabel: string;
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

  return (
    <div className="line-chart">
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
                strokeDasharray={item.dashed ? '5 5' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              {item.values.map((value, index) =>
                value === null ? null : (
                  <circle key={index} cx={xOf(index)} cy={yOf(value)} r={2.6} fill={item.color}>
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
  );
}

export type GaugeSlice = { label: string; value: number; color: string };

/** Pie setengah lingkaran dengan jarum penunjuk slice aktif. */
export function HalfPieGauge({
  slices,
  activeIndex,
  onActiveChange,
  caption,
  value,
  ariaLabel,
}: {
  slices: GaugeSlice[];
  activeIndex: number;
  onActiveChange?: (index: number) => void;
  caption: string;
  value: string;
  ariaLabel: string;
}) {
  const width = 300;
  const height = 176;
  const cx = width / 2;
  const cy = 158;
  const radius = 128;
  const thickness = 30;
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
  const active = slices.length ? Math.min(Math.max(activeIndex, 0), slices.length - 1) : -1;

  let midShare = 0;
  let walked = 0;
  slices.forEach((slice, index) => {
    const share = total > 0 ? Math.max(0, slice.value) / total : 0;
    if (index === active) midShare = walked + share / 2;
    walked += share;
  });
  const needle = radius - thickness - 8;
  const activeSlice = active >= 0 ? slices[active] : undefined;

  return (
    <div className="gauge-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
        <path
          d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
          fill="none"
          stroke="var(--line)"
          strokeWidth={thickness}
          strokeLinecap="butt"
          pathLength={100}
        />
        {total > 0 &&
          slices.map((slice, index) => {
            const share = (Math.max(0, slice.value) / total) * 100;
            if (share <= 0) return null;
            const before = slices
              .slice(0, index)
              .reduce((sum, item) => sum + (Math.max(0, item.value) / total) * 100, 0);
            return (
              <path
                key={slice.label}
                className="gauge-slice"
                d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
                fill="none"
                stroke={slice.color}
                strokeWidth={index === active ? thickness + 5 : thickness}
                strokeDasharray={`${share} ${100 - share}`}
                strokeDashoffset={-before}
                pathLength={100}
                onMouseEnter={() => onActiveChange?.(index)}
                onClick={() => onActiveChange?.(index)}
              >
                <title>{`${slice.label}: ${slice.value}`}</title>
              </path>
            );
          })}
        <g
          className="gauge-needle"
          style={{
            // Jarum dasar mengarah ke kiri (180°); putaran searah jarum jam
            // sebesar midShare*180° membawanya menyusuri busur atas.
            transform: `rotate(${midShare * 180}deg)`,
            transformOrigin: `${cx}px ${cy}px`,
            transition: 'transform 0.25s ease',
          }}
        >
          <line x1={cx} y1={cy} x2={cx - needle} y2={cy} stroke="var(--ink)" strokeWidth={3} strokeLinecap="round" />
        </g>
        <circle cx={cx} cy={cy} r={9} fill="var(--surface)" stroke="var(--ink)" strokeWidth={2.5} />
        <circle cx={cx} cy={cy} r={2.6} fill="var(--ink)" />
        <text x={cx} y={cy - 26} textAnchor="middle" className="gauge-value">
          {value}
        </text>
        <text x={cx} y={cy - 10} textAnchor="middle" className="gauge-caption">
          {activeSlice ? activeSlice.label : caption}
        </text>
      </svg>
    </div>
  );
}
