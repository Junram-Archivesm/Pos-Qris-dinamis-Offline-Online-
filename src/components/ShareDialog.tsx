import { useEffect, useState } from 'react';
import type { Transaction } from '../types';
import { useStore } from '../state/store';
import { buildCaption, buildReceiptImage } from '../lib/shareImage';
import { copyText, downloadDataUrl, openDataUrl } from '../lib/download';
import { PAPER_SIZES, printThermal, type PaperSize } from '../lib/thermal';
import { notifyEvent } from '../lib/notify';
import { Icon } from './Icons';
import { PrinterPanel } from './PrinterPanel';
import { printerConnectionLabel } from '../lib/printer';

export function ShareDialog({
  open,
  onClose,
  tx,
  unpaid = false,
  onCancel,
}: {
  open: boolean;
  onClose: () => void;
  tx: Transaction | null;
  /** Tagihan sebelum pembayaran: tautan giveaway diburamkan dan status belum dibayar. */
  unpaid?: boolean;
  /** Batalkan tagihan yang belum dibayar. Tanpa prop ini tombol batal tidak tampil. */
  onCancel?: () => void;
}) {
  const { settings } = useStore();
  const [image, setImage] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState<PaperSize>(58);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setImage('');
    setStatus('');
    if (!open || !tx) return;
    buildReceiptImage(settings, tx, Boolean(tx.qrisPayload), unpaid)
      .then((url) => {
        if (!cancelled) setImage(url);
      })
      .catch((error: Error) => {
        if (!cancelled) setStatus(error.message || 'Gagal membuat gambar struk.');
      });
    return () => {
      cancelled = true;
    };
  }, [open, tx, settings, unpaid]);

  if (!open || !tx) return null;

  const caption = buildCaption(settings, tx, unpaid);
  const fileName = `struk-${tx.orderNo}.png`;
  const canOpenShareSheet = typeof navigator.share === 'function';

  async function downloadImage() {
    if (!image) return;
    try {
      await downloadDataUrl(image, fileName);
      setStatus('Gambar struk diunduh.');
    } catch {
      setStatus('Unduhan diblokir di tampilan ini. Coba tombol Buka Gambar.');
    }
  }

  /** Cadangan saat share sheet tidak tersedia: simpan gambar + salin caption. */
  async function saveAndCopy() {
    const copied = await copyText(caption);
    try {
      await downloadDataUrl(image, fileName);
      setStatus(
        `Browser ini tidak bisa membagikan langsung. Gambar struk diunduh${
          copied ? ' dan caption disalin' : ''
        }, tinggal kirim lewat aplikasi chat.`,
      );
    } catch {
      setStatus(
        copied
          ? 'Caption disalin. Unduhan diblokir di tampilan ini, gunakan tombol Buka Gambar.'
          : 'Bagikan langsung dan unduhan sama-sama diblokir di tampilan ini. Buka gambarnya lewat tombol Buka Gambar.',
      );
    }
  }

  async function shareViaSheet(file: File): Promise<'shared' | 'cancelled' | 'failed' | 'timeout'> {
    const timer = new Promise<'timeout'>((resolve) => window.setTimeout(() => resolve('timeout'), 8000));
    const attempt = navigator
      .share({ files: [file], text: caption })
      .then(() => 'shared' as const)
      .catch((error: unknown): 'cancelled' | 'failed' =>
        error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'failed',
      );
    return Promise.race([attempt, timer]);
  }

  async function shareAll() {
    if (!image || busy) return;
    setBusy(true);
    try {
      if (canOpenShareSheet && typeof navigator.canShare === 'function') {
        const file = new File([await (await fetch(image)).blob()], fileName, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          const outcome = await shareViaSheet(file);
          if (outcome === 'shared') {
            setStatus('Struk dibagikan.');
            return;
          }
          if (outcome === 'cancelled') {
            setStatus('Berbagi dibatalkan.');
            return;
          }
          if (outcome === 'timeout') {
            setStatus('Menu bagikan tidak merespons di perangkat ini. Pakai Unduh Gambar atau Buka Gambar.');
            return;
          }
          /* izin share ditolak: lanjut ke cadangan di bawah */
        }
      }
      await saveAndCopy();
    } catch {
      await saveAndCopy();
    } finally {
      setBusy(false);
    }
  }

  async function openImage() {
    if (!image) return;
    try {
      const opened = await openDataUrl(image);
      setStatus(
        opened
          ? 'Gambar struk dibuka di tab baru. Simpan atau bagikan dari sana.'
          : 'Tab baru diblokir browser. Gunakan tombol Unduh Gambar.',
      );
    } catch {
      setStatus('Gagal membuka gambar struk.');
    }
  }

  async function handlePrint() {
    if (!tx || printing) return;
    setPrinting(true);
    setStatus('');
    try {
      await printThermal(settings, tx, paper);
      const label = paper === 210 ? 'A4' : `${paper} mm`;
      const via = printerConnectionLabel(settings.printerConnection);
      setStatus(`Struk ${tx.orderNo} disiapkan untuk printer ${via} • kertas ${label}.`);
      notifyEvent({
        title: 'Struk siap dicetak',
        message: `Struk ${tx.orderNo} • ${via} • kertas ${label}.`,
        tone: 'success',
        motion: 'happy',
        tag: 'kasir-print',
      });
    } catch (err) {
      setStatus((err as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  async function copyCaption() {
    const copied = await copyText(caption);
    setStatus(copied ? 'Caption transaksi disalin.' : 'Browser memblokir clipboard. Pilih teks caption lalu salin manual.');
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">{unpaid ? 'Bagikan Tagihan' : 'Bagikan Struk Transaksi'}</div>
            <div className="modal-sub">
              {unpaid
                ? 'Tagihan belum dibayar. Pelanggan diminta membayar lalu konfirmasi ke kasir; tautan hadiah terbuka setelah pembayaran berhasil.'
                : `Gambar QRIS ${tx.method === 'qris' ? 'dinamis' : 'toko'} beserta caption pembayaran yang siap dikirim.`}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body share-layout">
          <div className="share-preview">
            {image ? (
              <img src={image} alt={`Struk ${tx.orderNo}`} />
            ) : (
              <div className="share-loading">
                <div className="spinner" />
                <span>Menyiapkan gambar struk…</span>
              </div>
            )}
          </div>

          <div className="share-side">
            {unpaid && (
              <div className="alert alert-warn">
                <Icon name="alert" size={16} />
                <span>
                  Tagihan ini belum dibayar. Pembayaran harus dikonfirmasi kasir dulu sebelum pesanan dianggap
                  selesai.
                </span>
              </div>
            )}
            <div className="caption-box">
              <div className="caption-label">Caption transaksi</div>
              <pre>{caption}</pre>
            </div>

            {!canOpenShareSheet && (
              <div className="hint-box">
                Browser ini tidak punya menu bagikan langsung (butuh HTTPS dan aplikasi tujuan). Tombol Bagikan
                akan mengunduh gambar sekaligus menyalin caption.
              </div>
            )}

            <div className="share-actions">
              <button className="btn btn-primary btn-block motion-action motion-share" onClick={shareAll} disabled={!image || busy}>
                <Icon name="share" size={16} /> {busy ? 'Menyiapkan…' : 'Bagikan'}
              </button>
              <button className="btn btn-ghost btn-block motion-action motion-download" onClick={downloadImage} disabled={!image}>
                <Icon name="download" size={16} /> Unduh Gambar
              </button>

              <div className="thermal-print" hidden={unpaid}>
                <div className="thermal-print-head">
                  <span>Cetak struk thermal</span>
                  <em>58 / 80 / 112 / 37 / 44 / 57 / 100 mm &amp; A4</em>
                </div>
                <div className="thermal-sizes">
                  {PAPER_SIZES.map((size) => (
                    <button
                      key={size.value}
                      type="button"
                      className={`tip-chip ${paper === size.value ? 'active' : ''}`}
                      onClick={() => setPaper(size.value)}
                      title={size.note}
                    >
                      {size.label}
                    </button>
                  ))}
                </div>
                <PrinterPanel />
                <button className="btn btn-ghost btn-block" onClick={handlePrint} disabled={printing}>
                  <Icon name="receipt" size={16} />{' '}
                  {printing
                    ? 'Menyiapkan struk…'
                    : `Cetak struk ${paper === 210 ? 'A4' : `${paper} mm`}`}
                </button>
                <span className="field-note">
                  Default 58 mm. Pilih ukuran sesuai printer Anda, lalu atur skala 100% di dialog cetak agar
                  struk tidak terpotong.
                </span>
              </div>

              <button className="btn btn-ghost btn-block" onClick={openImage} disabled={!image}>
                <Icon name="arrowRight" size={16} /> Buka Gambar
              </button>
              <button className="btn btn-ghost btn-block" onClick={copyCaption}>
                <Icon name="copy" size={16} /> Salin Caption
              </button>
              {unpaid ? (
                <>
                  <button className="btn btn-ghost btn-block" onClick={onClose}>
                    <Icon name="close" size={16} /> Tutup tagihan
                  </button>
                  {onCancel && (
                    <button
                      className="btn btn-ghost btn-block share-cancel"
                      onClick={() => {
                        if (!window.confirm('Batalkan tagihan ini? Pesanan dan keranjang akan dikosongkan.')) return;
                        onCancel();
                      }}
                    >
                      <Icon name="trash" size={16} /> Batalkan tagihan
                    </button>
                  )}
                </>
              ) : (
                <button className="btn btn-soft btn-block" onClick={onClose}>
                  Selesai
                </button>
              )}
            </div>
            {status && <div className="hint-box">{status}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
