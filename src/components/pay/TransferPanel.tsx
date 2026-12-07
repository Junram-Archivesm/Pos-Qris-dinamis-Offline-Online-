import type { StoreSettings } from '../../types';
import { rupiah } from '../../lib/format';
import { Icon } from '../Icons';

/**
 * Panel pembayaran transfer bank: menampilkan rekening tujuan, nominal yang
 * harus ditransfer, dan tombol konfirmasi setelah dana masuk.
 */
export function TransferPanel({
  settings,
  amount,
  error,
  notice,
  onCopy,
  onGoSettings,
}: {
  settings: StoreSettings;
  amount: number;
  error: string;
  notice: string;
  onCopy: () => void;
  onGoSettings: () => void;
}) {
  const ready =
    Boolean(settings.transferBank.trim()) &&
    Boolean(settings.transferNumber.trim()) &&
    Boolean(settings.transferName.trim());

  if (!ready) {
    return (
      <div className="pay-panel">
        <div className="alert alert-warn">
          <Icon name="alert" size={16} />
          <div>
            <strong>Rekening transfer belum lengkap</strong>
            <p>Isi nama penerima, nama bank, dan nomor rekening di Pengaturan → Pembayaran Transfer.</p>
          </div>
        </div>
        <button className="btn btn-ghost btn-block" onClick={onGoSettings}>
          <Icon name="settings" size={16} /> Buka Pengaturan Transfer
        </button>
      </div>
    );
  }

  return (
    <div className="pay-panel">
      <div className="transfer-card">
        <div className="transfer-head">
          <span className="transfer-bank">{settings.transferBank.trim()}</span>
          <span className="badge badge-transfer">Transfer bank</span>
        </div>
        <div className="transfer-account mono">{settings.transferNumber.trim()}</div>
        <div className="transfer-name">
          <span>Atas nama</span>
          <strong>{settings.transferName.trim()}</strong>
        </div>
        <div className="transfer-amount">
          <span>Nominal transfer</span>
          <strong>{rupiah(amount)}</strong>
        </div>
        <button className="btn btn-soft btn-block btn-sm" type="button" onClick={onCopy}>
          <Icon name="copy" size={14} /> Salin nomor rekening
        </button>
      </div>

      <div className="hint-box">
        <Icon name="info" size={14} /> Minta pelanggan mentransfer sesuai nominal di atas. Rekening tujuan
        juga tampil di layar pelanggan. Tekan tombol konfirmasi setelah dana benar-benar masuk.
      </div>

      {error && (
        <div className="alert alert-danger">
          <Icon name="alert" size={16} /> {error}
        </div>
      )}
      {notice && (
        <div className="alert alert-success">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}
    </div>
  );
}
