import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { Icon } from './Icons';
import {
  PRINTER_CONNECTIONS,
  bluetoothSupport,
  networkInfo,
  readSavedPrinter,
  requestBluetoothPrinter,
  savePrinter,
  testPrinterConnection,
  type NetworkInfo,
  type SavedPrinter,
} from '../lib/printer';
import type { PrinterConnection } from '../types';

/**
 * Pengaturan printer untuk struk thermal: pilih koneksi WiFi, Bluetooth, atau
 * USB. Bluetooth memakai Web Bluetooth; WiFi & USB memakai dialog cetak sistem.
 */
export function PrinterPanel() {
  const { settings, updateSettings } = useStore();
  const [support] = useState(() => bluetoothSupport());
  const [printer, setPrinter] = useState<SavedPrinter | null>(() => readSavedPrinter());
  const [network, setNetwork] = useState<NetworkInfo>(() => networkInfo());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const connection = settings.printerConnection;

  useEffect(() => {
    const refresh = () => setNetwork(networkInfo());
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, []);

  async function pair() {
    setBusy(true);
    setNote('');
    const result = await requestBluetoothPrinter();
    setBusy(false);
    if (!result.ok) {
      setNote(result.error);
      return;
    }
    setPrinter(result.printer);
    setNote(`Printer ${result.printer.name} diizinkan untuk perangkat ini.`);
  }

  async function test() {
    if (!printer) return;
    setBusy(true);
    setNote('');
    const result = await testPrinterConnection(printer.id);
    setBusy(false);
    setNote(result.ok ? `Terhubung ke ${result.name ?? printer.name}.` : result.error);
  }

  function forget() {
    savePrinter(null);
    setPrinter(null);
    setNote('Izin printer Bluetooth dihapus dari perangkat ini.');
  }

  function pick(next: PrinterConnection) {
    updateSettings({ printerConnection: next });
    setNote('');
  }

  return (
    <div className="printer-access">
      <div className="printer-access-head">
        <strong>Koneksi printer thermal</strong>
        <span>Pilih WiFi, Bluetooth, atau USB sesuai printer yang dipakai.</span>
      </div>

      <div className="printer-conn" role="tablist" aria-label="Koneksi printer thermal">
        {PRINTER_CONNECTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={connection === option.value}
            className={`chip ${connection === option.value ? 'active' : ''}`}
            onClick={() => pick(option.value)}
            title={option.hint}
          >
            {option.label}
          </button>
        ))}
      </div>

      {connection === 'bluetooth' && (
        <div className="printer-row">
          <span className={`printer-dot ${printer ? 'ok' : support.ok ? 'idle' : 'off'}`} />
          <div className="printer-main">
            <strong>Bluetooth</strong>
            <span>
              {printer
                ? `Printer: ${printer.name}`
                : support.ok
                  ? 'Belum ada printer diizinkan.'
                  : support.reason}
            </span>
          </div>
          {printer ? (
            <div className="printer-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void test()} disabled={busy}>
                Uji
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={forget} disabled={busy}>
                Lupakan
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-soft btn-sm" onClick={() => void pair()} disabled={busy || !support.ok}>
              <Icon name="fingerprint" size={14} /> {busy ? 'Menunggu…' : 'Aktifkan'}
            </button>
          )}
        </div>
      )}

      {connection === 'wifi' && (
        <div className="printer-row">
          <span className={`printer-dot ${network.online ? 'ok' : 'off'}`} />
          <div className="printer-main">
            <strong>WiFi</strong>
            <span>
              {network.label} • {network.advice}
            </span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNetwork(networkInfo())}>
            Periksa
          </button>
        </div>
      )}

      {connection === 'usb' && (
        <div className="printer-row">
          <span className="printer-dot idle" />
          <div className="printer-main">
            <strong>USB</strong>
            <span>
              Sambungkan kabel USB dari printer ke perangkat, lalu pilih printer itu di dialog cetak sistem.
            </span>
          </div>
        </div>
      )}

      <div className="field-note">
        {connection === 'bluetooth'
          ? 'Browser hanya bisa meminta izin Bluetooth; cetak tetap memakai dialog printer sistem setelah izin diberikan.'
          : connection === 'wifi'
            ? 'Browser tidak bisa menyalakan radio WiFi sendiri. Pastikan perangkat dan printer berada di WiFi yang sama, lalu cetak lewat dialog printer sistem.'
            : 'Browser tidak bisa mengirim data langsung ke port USB. Pastikan driver printer terpasang, lalu cetak lewat dialog printer sistem.'}
      </div>

      {note && <div className="printer-note">{note}</div>}
    </div>
  );
}
