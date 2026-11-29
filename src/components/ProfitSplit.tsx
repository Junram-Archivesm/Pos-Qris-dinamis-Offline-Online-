import type { FinanceSummary } from '../lib/finance';
import { profitSplit } from '../lib/finance';
import { formatPercent, rupiah } from '../lib/format';

const tone = (value: number) => (value < 0 ? 'text-amber' : 'text-green');
const meterWidth = (percent: number) => `${Math.min(100, Math.max(0, Math.abs(percent)))}%`;

/**
 * Laba dipecah menjadi tiga angka: laba kotor (setelah HPP), laba bersih
 * (setelah beban), dan laba/rugi sebagai status akhir. Dipakai di halaman
 * Laporan dan Keuangan agar angkanya selalu sama.
 */
export function ProfitSplit({
  summary,
  today,
  compact = false,
}: {
  summary: FinanceSummary;
  today?: FinanceSummary;
  compact?: boolean;
}) {
  const split = profitSplit(summary);
  const todaySplit = today ? profitSplit(today) : null;

  return (
    <div className={`profit-split${compact ? ' compact' : ''}`}>
      <div className="profit-tile">
        <div className="profit-tile-head">
          <span className="profit-tile-label">Laba kotor</span>
          <span className="profit-tile-tag">Penjualan − HPP</span>
        </div>
        <strong className={`profit-value ${tone(split.grossProfit)}`}>{rupiah(split.grossProfit)}</strong>
        <div className="profit-meter">
          <span style={{ width: meterWidth(split.grossMargin) }} />
        </div>
        <small>
          Margin kotor {formatPercent(split.grossMargin)}% • HPP {rupiah(summary.cogs)}
        </small>
        {todaySplit && <small className="profit-today">Hari ini {rupiah(todaySplit.grossProfit)}</small>}
      </div>

      <div className="profit-tile">
        <div className="profit-tile-head">
          <span className="profit-tile-label">Laba bersih</span>
          <span className="profit-tile-tag">Setelah beban</span>
        </div>
        <strong className={`profit-value ${tone(split.netProfit)}`}>{rupiah(split.netProfit)}</strong>
        <div className="profit-meter">
          <span style={{ width: meterWidth(split.netMargin) }} />
        </div>
        <small>
          Margin bersih {formatPercent(split.netMargin)}% • beban {rupiah(summary.expense)}
        </small>
        {todaySplit && <small className="profit-today">Hari ini {rupiah(todaySplit.netProfit)}</small>}
      </div>

      <div className={`profit-tile result ${split.status}`}>
        <div className="profit-tile-head">
          <span className="profit-tile-label">Laba / rugi</span>
          <span className={`badge ${split.status === 'profit' ? 'badge-green' : 'badge-red'}`}>
            {split.status === 'profit' ? 'UNTUNG' : 'RUGI'}
          </span>
        </div>
        <strong className={`profit-value ${tone(split.netProfit)}`}>{rupiah(split.netProfit)}</strong>
        <small>
          {split.status === 'profit'
            ? 'Beban tertutup oleh laba kotor dan pendapatan lain.'
            : 'Beban melebihi laba kotor ditambah pendapatan lain.'}
        </small>
        <small>
          Laba kotor {rupiah(split.grossProfit)} + lain-lain {rupiah(split.otherIncome)} − beban{' '}
          {rupiah(summary.expense)}
        </small>
      </div>
    </div>
  );
}
