import type { StoreSettings } from '../../types';
import type { DynamicQris } from '../../lib/qris';
import { formatPercent, rupiah } from '../../lib/format';
import { Icon } from '../Icons';
import { QrImage } from '../QrImage';

export type QrisState = { error: string } | { data: DynamicQris };

/** Panel QRIS dinamis: QR, info merchant, unduh QR, dan catatan tip/tag. */
export function QrisPanel({
  state,
  displayAmount,
  tip,
  percentValue,
  totalsTotal,
  settings,
  error,
  notice,
  onDownload,
  onCopy,
  onGoSettings,
  onOpenFastCalc,
}: {
  state: QrisState;
  displayAmount: number;
  tip: number;
  percentValue: number;
  totalsTotal: number;
  settings: StoreSettings;
  error: string;
  notice: string;
  onDownload: () => void;
  onCopy: () => void;
  onGoSettings: () => void;
  /** Pintasan membuka kalkulator fast QRIS tanpa lewat menu kalkulator. */
  onOpenFastCalc?: () => void;
}) {
  if ('error' in state) {
    return (
      <div className="pay-panel">
        <div className="alert alert-warn">
          <Icon name="alert" size={16} />
          <div>
            <strong>QRIS belum siap</strong>
            <p>{state.error}</p>
          </div>
        </div>
        <button className="btn btn-ghost btn-block" onClick={onGoSettings}>
          <Icon name="settings" size={16} /> Buka Pengaturan QRIS
        </button>
      </div>
    );
  }

  return (
    <div className="pay-panel">
      <div className="qris-panel">
        <div className="qris-box">
          <QrImage value={state.data.payload} size={236} />
        </div>
        <div className="qris-info">
          <div className="qris-title">{state.data.info.merchantName || settings.name}</div>
          <div className="qris-city">
            {state.data.info.city}
            {state.data.info.postalCode ? ` ${state.data.info.postalCode}` : ''}
          </div>
          <div className="qris-amount">{rupiah(displayAmount)}</div>
          <div className="qris-amount-label">Total dibayar</div>
          {settings.qrisTipTags && state.data.tipAmount > 0 && (
            <div className="qris-breakdown">
              <div className="qris-breakdown-row">
                <span>Nominal uang (tag 54)</span>
                <span>{rupiah(state.data.amount)}</span>
              </div>
              <div className="qris-breakdown-row">
                <span>Tip merchant / biaya admin (tag 55 &amp; 56)</span>
                <span>{rupiah(state.data.tipAmount)}</span>
              </div>
              <div className="qris-breakdown-row total">
                <span>Total akhir</span>
                <span>{rupiah(state.data.total)}</span>
              </div>
            </div>
          )}
          <div className="qris-note">
            QRIS dinamis • CRC {state.data.payload.slice(-4)} • NMID {state.data.info.nmid || '-'}
            {tip > 0
              ? settings.qrisTipTags
                ? ` • tag 56: ${rupiah(tip)}`
                : ` • termasuk tip ${rupiah(tip)}`
              : ''}
          </div>
          <div className="qris-actions">
            {onOpenFastCalc && (
              <button type="button" className="btn btn-sm btn-soft" onClick={onOpenFastCalc}>
                <Icon name="calculator" size={14} /> Kalkulator fast QRIS
              </button>
            )}
            <button className="btn btn-sm btn-ghost motion-action motion-download" onClick={onDownload}>
              <Icon name="download" size={14} /> Unduh QR
            </button>
            <button className="btn btn-sm btn-ghost" onClick={onCopy}>
              <Icon name="copy" size={14} /> Salin payload
            </button>
          </div>
        </div>
      </div>
      <p className="hint-box">
        Nominal sudah terkunci pada QR. Pastikan notifikasi pembayaran masuk sebelum menekan konfirmasi.
        {tip > 0 &&
          (settings.qrisTipTags ? (
            <>
              {' '}
              Tip/biaya admin {rupiah(tip)} dikirim lewat tag 55 (02) dan tag 56, sedangkan tag 54 tetap sebesar
              nominal uang {rupiah('data' in state ? state.data.amount : totalsTotal)}. Sebagian aplikasi QRIS
              mengabaikan tag ini — periksa nominal di aplikasi pembayaran sebelum konfirmasi.
            </>
          ) : (
            <>
              {' '}
              Tip {formatPercent(percentValue)}% ({rupiah(tip)}) sudah termasuk di dalam nominal QRIS, jadi ikut
              terbayar di semua aplikasi bank dan e-wallet. Aktifkan “Tip lewat tag 55 &amp; 56” di Pengaturan QRIS
              bila ingin memakai tag tersebut.
            </>
          ))}
      </p>
      {notice && <div className="hint-box">{notice}</div>}
      {error && (
        <div className="alert alert-danger">
          <Icon name="alert" size={16} /> {error}
        </div>
      )}
    </div>
  );
}
