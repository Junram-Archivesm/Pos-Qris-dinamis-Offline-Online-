import { useEffect, useMemo, useReducer, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../state/store';
import { toDynamicQris, validateQris, type DynamicQris } from '../lib/qris';
import { qrOptionsFromSettings, renderQrDataUrl } from '../lib/qrRender';
import { buildQrisCardImage } from '../lib/qrisCard';
import { printQrisReceipt } from '../lib/thermal';
import { copyText, downloadDataUrl } from '../lib/download';
import { formatPercent, plainNumber, rupiah } from '../lib/format';
import { formatCalcValue, initialCalc, reduceCalc, type Operator } from '../lib/calc';
import { Icon } from './Icons';
import { QrImage } from './QrImage';
import { TipBlock, type TipType } from './pay/TipBlock';

type FastQrisState = { error: string } | { data: DynamicQris } | null;

type FastCalcKey = {
  label: string;
  action: 'clear' | 'backspace' | 'percent' | 'operator' | 'digit' | 'dot' | 'sign' | 'equals';
  value?: string;
  variant?: string;
};

/** Tombol kalkulator fast: angka, C, ⌫, %, ÷, ×, −, +, ±, koma, dan = seperti kalkulator biasa. */
const FAST_KEYS: FastCalcKey[] = [
  { label: 'C', action: 'clear', variant: 'danger' },
  { label: '⌫', action: 'backspace' },
  { label: '%', action: 'percent' },
  { label: '÷', action: 'operator', value: '÷', variant: 'op' },
  { label: '7', action: 'digit', value: '7' },
  { label: '8', action: 'digit', value: '8' },
  { label: '9', action: 'digit', value: '9' },
  { label: '×', action: 'operator', value: '×', variant: 'op' },
  { label: '4', action: 'digit', value: '4' },
  { label: '5', action: 'digit', value: '5' },
  { label: '6', action: 'digit', value: '6' },
  { label: '−', action: 'operator', value: '-', variant: 'op' },
  { label: '1', action: 'digit', value: '1' },
  { label: '2', action: 'digit', value: '2' },
  { label: '3', action: 'digit', value: '3' },
  { label: '+', action: 'operator', value: '+', variant: 'op' },
  { label: '±', action: 'sign' },
  { label: '0', action: 'digit', value: '0' },
  { label: '.', action: 'dot' },
  { label: '=', action: 'equals', variant: 'equals' },
];

/**
 * Kalkulator fast khusus QRIS: ketik nominal, tambah tip (opsional), lalu
 * QRIS dinamis langsung dibuat dan siap diunduh, disalin, atau dicetak.
 */
export function FastQrisCalc({ onGoSettings }: { onGoSettings?: () => void }) {
  const { settings } = useStore();
  const [calc, dispatchCalc] = useReducer(reduceCalc, undefined, initialCalc);
  const [tipType, setTipType] = useState<TipType>('none');
  const [tipFixed, setTipFixed] = useState('');
  const [tipPercent, setTipPercent] = useState('10');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);

  const rawAmount = Number(calc.display);
  const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount) : 0;
  const percentValue = Math.min(100, Math.max(0, Number((tipPercent || '0').replace(',', '.')) || 0));
  const tip =
    tipType === 'fixed'
      ? Math.max(0, Number(tipFixed || 0))
      : tipType === 'percent'
        ? Math.round((amount * percentValue) / 100)
        : 0;
  const total = amount + tip;

  const qris = useMemo<FastQrisState>(() => {
    if (!settings.staticQris) {
      return { error: 'QRIS statis belum diunggah. Unggah gambar QRIS toko Anda di Pengaturan.' };
    }
    const check = validateQris(settings.staticQris);
    if (!check.ok) return { error: check.message };
    if (amount <= 0) return null;
    try {
      return {
        data: toDynamicQris(
          settings.staticQris,
          amount,
          tip > 0
            ? {
                type: tipType === 'percent' ? 'percent' : 'fixed',
                value: tipType === 'percent' ? percentValue : tip,
              }
            : undefined,
          { separateTipTag: settings.qrisTipTags },
        ),
      };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [settings.staticQris, settings.qrisTipTags, amount, tip, tipType, percentValue]);

  function setQuickAmount(value: number) {
    dispatchCalc({ type: 'clear' });
    String(value)
      .split('')
      .forEach((digit) => dispatchCalc({ type: 'digit', value: digit }));
    setNotice('');
  }

  function pressCalcKey(key: FastCalcKey) {
    setNotice('');
    if (key.action === 'operator') dispatchCalc({ type: 'operator', value: key.value as Operator });
    else if (key.action === 'digit') dispatchCalc({ type: 'digit', value: key.value ?? '0' });
    else dispatchCalc({ type: key.action });
  }

  // Gambar kartu lama tidak dipakai lagi saat nominal atau tip berubah.
  useEffect(() => {
    setPreviewImage('');
  }, [settings.staticQris, settings.qrisTipTags, amount, tip, tipType, percentValue]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (previewOpen) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setPreviewOpen(false);
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        setNotice('');
        dispatchCalc({ type: 'digit', value: event.key });
      } else if (event.key === '.') {
        event.preventDefault();
        setNotice('');
        dispatchCalc({ type: 'dot' });
      } else if (event.key === '+' || event.key === '-' || event.key === '*' || event.key === '/') {
        event.preventDefault();
        setNotice('');
        const op: Operator = event.key === '*' ? '×' : event.key === '/' ? '÷' : (event.key as Operator);
        dispatchCalc({ type: 'operator', value: op });
      } else if (event.key === 'Enter' || event.key === '=') {
        event.preventDefault();
        setNotice('');
        dispatchCalc({ type: 'equals' });
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        setNotice('');
        dispatchCalc({ type: 'backspace' });
      } else if (event.key === '%') {
        event.preventDefault();
        setNotice('');
        dispatchCalc({ type: 'percent' });
      } else if (event.key === 'Escape') {
        setNotice('');
        dispatchCalc({ type: 'clear' });
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen]);

  async function renderQr(size: number): Promise<string> {
    if (!qris || !('data' in qris)) throw new Error('QRIS belum siap.');
    return renderQrDataUrl(qris.data.payload, size, {
      ...qrOptionsFromSettings(settings),
      margin: 4,
    });
  }

  /** Label tip untuk kartu gambar QRIS. */
  function cardTipLabel(): string | undefined {
    if (tipType === 'percent') return `Tip ${formatPercent(percentValue)}%`;
    if (tipType === 'fixed') return 'Tip';
    return undefined;
  }

  /** Gambar kartu QRIS dinamis (QR + total + rincian tip). */
  async function buildCard(): Promise<string> {
    if (!qris || !('data' in qris)) throw new Error('QRIS belum siap.');
    return buildQrisCardImage(settings, qris.data, { tipLabel: cardTipLabel() });
  }

  async function openPreview() {
    if (!qris || !('data' in qris)) return;
    setPreviewOpen(true);
    setNotice('');
    if (previewImage) return;
    setPreviewBusy(true);
    try {
      setPreviewImage(await buildCard());
    } catch (err) {
      setNotice((err as Error).message);
      setPreviewOpen(false);
    } finally {
      setPreviewBusy(false);
    }
  }

  async function downloadCard() {
    if (!qris || !('data' in qris)) return;
    setBusy(true);
    setNotice('');
    try {
      const url = previewImage || (await buildCard());
      if (!previewImage) setPreviewImage(url);
      await downloadDataUrl(url, `qris-dinamis-${total}.png`);
      setNotice('Gambar QRIS dinamis diunduh.');
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Unduh QR code saja (PNG) tanpa kartu dan teks tambahan. */
  async function downloadQr() {
    if (!qris || !('data' in qris)) return;
    setBusy(true);
    setNotice('');
    try {
      const url = await renderQr(900);
      await downloadDataUrl(url, `qris-dinamis-${total}-qr.png`);
      setNotice('QR code diunduh.');
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyPayload() {
    if (!qris || !('data' in qris)) return;
    const ok = await copyText(qris.data.payload);
    setNotice(ok ? 'Payload QRIS dinamis disalin.' : 'Clipboard tidak tersedia — salin manual.');
  }

  /** Teks keterangan yang ikut saat QRIS dibagikan. */
  function shareCaption(data: DynamicQris): string {
    const lines = [
      `QRIS DINAMIS — ${settings.name || 'Toko'}`,
      `Total dibayar: ${rupiah(data.total)}`,
      `Nominal: ${rupiah(data.amount)}`,
    ];
    if (data.tipAmount > 0) lines.push(`Tip: ${rupiah(data.tipAmount)}`);
    lines.push('');
    lines.push('Scan QRIS ini di aplikasi bank atau e-wallet.');
    return lines.join('\n');
  }

  /** Bagikan gambar QRIS lewat menu bagikan ponsel; bila tidak ada, unduh + salin teks. */
  async function shareQr() {
    if (!qris || !('data' in qris) || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const data = qris.data;
      const url = previewImage || (await buildCard());
      if (!previewImage) setPreviewImage(url);
      const fileName = `qris-dinamis-${total}.png`;
      const caption = shareCaption(data);
      const title = `QRIS ${settings.name || 'Toko'}`;
      if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
        const blob = await (await fetch(url)).blob();
        const file = new File([blob], fileName, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title, text: caption });
            setNotice('QRIS dibagikan.');
            return;
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            /* izin berbagi ditolak: pakai cadangan unduh + salin teks */
          }
        }
      }
      const copied = await copyText(caption);
      await downloadDataUrl(url, fileName);
      setNotice(
        copied
          ? 'Browser ini tidak bisa membagikan langsung. Gambar QRIS diunduh dan teks disalin.'
          : 'Browser ini tidak bisa membagikan langsung. Gambar QRIS diunduh.',
      );
    } catch (err) {
      setNotice((err as Error).message || 'Gagal membagikan QRIS.');
    } finally {
      setBusy(false);
    }
  }

  /** Cetak QRIS ke struk thermal (bukan halaman PDF). */
  async function printQr() {
    if (!qris || !('data' in qris)) return;
    setBusy(true);
    setNotice('');
    try {
      await printQrisReceipt(settings, qris.data, 58);
      setNotice('Struk QRIS dikirim ke dialog cetak printer struk.');
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <div className="fast-qris">
      <div className="calc-display fast-display">
        <span className="calc-expression">
          {calc.operator && calc.accumulator !== null
            ? `${formatCalcValue(calc.accumulator)} ${calc.operator}`
            : tip > 0
              ? `Termasuk tip ${rupiah(tip)}`
              : 'Tanpa tip'}
        </span>
        <strong>{rupiah(total)}</strong>
        <span className="fast-display-sub">Nominal {rupiah(amount)}</span>
      </div>

      <div className="fast-quick">
        {[10000, 20000, 50000, 100000].map((value) => (
          <button
            key={value}
            type="button"
            className={`tip-chip ${amount === value ? 'active' : ''}`}
            onClick={() => setQuickAmount(value)}
          >
            {plainNumber(value)}
          </button>
        ))}
      </div>

      <div className="fast-keys">
        {FAST_KEYS.map((key) => (
          <button
            key={key.label}
            type="button"
            className={`calc-key ${key.variant ?? ''}`}
            onClick={() => pressCalcKey(key)}
            aria-label={
              key.action === 'clear'
                ? 'Hapus semua'
                : key.action === 'backspace'
                  ? 'Hapus satu digit'
                  : undefined
            }
          >
            {key.label}
          </button>
        ))}
      </div>

      <TipBlock
        tipType={tipType}
        tipFixed={tipFixed}
        tipPercent={tipPercent}
        tip={tip}
        percentValue={percentValue}
        total={amount}
        onTipType={setTipType}
        onTipFixed={setTipFixed}
        onTipPercent={setTipPercent}
        onChange={() => setNotice('')}
      />

      {qris && 'error' in qris ? (
        <div className="fast-qris-result">
          <div className="alert alert-warn">
            <Icon name="alert" size={16} />
            <div>
              <strong>QRIS belum siap</strong>
              <p>{qris.error}</p>
            </div>
          </div>
          {onGoSettings && (
            <button type="button" className="btn btn-ghost btn-block" onClick={onGoSettings}>
              <Icon name="settings" size={16} /> Buka Pengaturan QRIS
            </button>
          )}
        </div>
      ) : !qris ? (
        <p className="hint-box">
          Ketik nominal tagihan untuk membuat QRIS dinamis. Tip ikut masuk ke QR bila diisi.
        </p>
      ) : (
        <div className="fast-qris-result">
          <div className="fast-qr-box">
            <QrImage value={qris.data.payload} size={188} />
            <span className="fast-qr-caption">Pratinjau QRIS dinamis</span>
          </div>
          {qris.data.tipAmount > 0 && (
            <div className="fast-breakdown">
              <div className="fast-breakdown-row">
                <span>{settings.qrisTipTags ? 'Nominal uang (tag 54)' : 'Nominal tagihan'}</span>
                <span>{rupiah(qris.data.amount)}</span>
              </div>
              <div className="fast-breakdown-row">
                <span>
                  {settings.qrisTipTags ? 'Tip (tag 55 & 56)' : 'Tip'}
                  {tipType === 'percent' ? ` ${formatPercent(percentValue)}%` : ''}
                </span>
                <span>{rupiah(qris.data.tipAmount)}</span>
              </div>
              <div className="fast-breakdown-row total">
                <span>Total dibayar</span>
                <span>{rupiah(qris.data.total)}</span>
              </div>
            </div>
          )}
          <div className="fast-qr-actions">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void openPreview()}>
              <Icon name="eye" size={14} /> Pratinjau
            </button>
            <button type="button" className="btn btn-sm btn-ghost motion-action motion-download" onClick={() => void downloadCard()} disabled={busy}>
              <Icon name="download" size={14} /> Unduh Gambar
            </button>
            <button type="button" className="btn btn-sm btn-ghost motion-action motion-download" onClick={() => void downloadQr()} disabled={busy}>
              <Icon name="download" size={14} /> Unduh QR Code
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void printQr()} disabled={busy}>
              <Icon name="receipt" size={14} /> Cetak QR ke Struk
            </button>
            <button type="button" className="btn btn-sm btn-ghost motion-action motion-share" onClick={() => void shareQr()} disabled={busy}>
              <Icon name="share" size={14} /> Bagikan QR
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void copyPayload()}>
              <Icon name="copy" size={14} /> Salin payload
            </button>
          </div>
          <p className="hint-box">
            QRIS dinamis • CRC {qris.data.payload.slice(-4)} • NMID {qris.data.info.nmid || '-'}
            {tip > 0
              ? settings.qrisTipTags
                ? ' • tip dikirim lewat tag 55 (02) dan tag 56, tag 54 tetap nominal uang. Sebagian aplikasi QRIS mengabaikan tag ini.'
                : ' • tip sudah termasuk di nominal QRIS.'
              : ''}
          </p>
        </div>
      )}

      {notice && <div className="hint-box">{notice}</div>}
    </div>

    {previewOpen &&
      createPortal(
        <div className="overlay fast-preview-overlay" onClick={() => setPreviewOpen(false)}>
          <div className="modal fast-preview-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="modal-title">Pratinjau QRIS dinamis</div>
                <div className="modal-sub">
                  {settings.name || 'Toko'} • Total {rupiah(total)}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPreviewOpen(false)}
                aria-label="Tutup pratinjau QRIS"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-body fast-preview-body">
              {previewImage ? (
                <img className="fast-preview-img" src={previewImage} alt="Gambar QRIS dinamis" />
              ) : (
                <div className="fast-preview-loading">
                  <div className="qr-placeholder">Menyiapkan gambar QRIS…</div>
                </div>
              )}
            </div>
            <div className="modal-foot">
              <button
                type="button"
                className="btn btn-primary btn-block motion-action motion-download"
                onClick={() => void downloadCard()}
                disabled={busy || previewBusy || !previewImage}
              >
                <Icon name="download" size={16} /> {busy ? 'Menyiapkan…' : 'Unduh Gambar QRIS'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
