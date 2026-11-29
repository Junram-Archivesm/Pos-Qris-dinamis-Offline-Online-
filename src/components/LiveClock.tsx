import { formatClock } from '../lib/format';
import { useNow } from '../lib/storage';

/**
 * Jam berjalan yang terisolasi: hanya komponen ini yang re-render tiap detik,
 * bukan seluruh shell/aplikasi.
 */
export function LiveClock({ withZone = false }: { withZone?: boolean }) {
  const now = useNow(1000);
  return (
    <>
      <span className="mono">{formatClock(new Date(now))}</span>
      {withZone && <span className="clock-zone">WIB</span>}
    </>
  );
}
