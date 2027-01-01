import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { Chart3DSpec } from '../lib/chart3d';

// Three.js dimuat malas supaya bundle awal aplikasi tetap ringan.
const Chart3DModal = lazy(() => import('./Chart3DModal'));

type ChartZoomApi = { openChart3D: (spec: Chart3DSpec) => void };

const ChartZoomContext = createContext<ChartZoomApi | null>(null);
const fallbackApi: ChartZoomApi = { openChart3D: () => undefined };

/** Provider global: satu modal chart 3D untuk seluruh halaman. */
export function Chart3DProvider({ children }: { children: ReactNode }) {
  const [spec, setSpec] = useState<Chart3DSpec | null>(null);
  const openChart3D = useCallback((next: Chart3DSpec) => setSpec(next), []);
  const closeChart3D = useCallback(() => setSpec(null), []);
  const api = useMemo(() => ({ openChart3D }), [openChart3D]);
  return (
    <ChartZoomContext.Provider value={api}>
      {children}
      {spec && (
        <Suspense
          fallback={
            <div className="chart3d-loading" role="status">
              Menyiapkan chart 3D…
            </div>
          }
        >
          <Chart3DModal spec={spec} onClose={closeChart3D} />
        </Suspense>
      )}
    </ChartZoomContext.Provider>
  );
}

export function useChart3D(): ChartZoomApi {
  return useContext(ChartZoomContext) ?? fallbackApi;
}

/**
 * Pembungkus semua chart: klik chart membuka modal zoom-in 3D dengan animasi
 * flip. Keyboard Enter/Space juga membuka modal.
 */
export function ChartZoomFrame({
  spec,
  children,
  layout = 'block',
  className = '',
}: {
  spec: Chart3DSpec;
  children: ReactNode;
  layout?: 'block' | 'inline';
  className?: string;
}) {
  const { openChart3D } = useChart3D();
  const open = () => openChart3D(spec);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };
  return (
    <div
      className={`chart-zoom-frame chart-zoom-${layout}${className ? ` ${className}` : ''}`}
      role="button"
      tabIndex={0}
      title="Klik chart untuk zoom in & lihat versi 3D"
      aria-label={`${spec.title}. Klik untuk zoom in dan melihat chart 3D.`}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      {children}
      <span className="chart-zoom-hint" aria-hidden="true">
        3D
      </span>
    </div>
  );
}
