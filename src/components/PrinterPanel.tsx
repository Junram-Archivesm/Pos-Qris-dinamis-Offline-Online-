import { useEffect, useState } from 'react';
import { Icon } from './Icons';
import {
  bluetoothSupport,
  networkInfo,
  readSavedPrinter,
  requestBluetoothPrinter,
  savePrinter,
  testPrinterConnection,
  type NetworkInfo,
  type SavedPrinter,
} from '../lib/printer';

/**
 * Izin printer untuk struk thermal: Bluetooth (Web Bluetooth) dan status WiFi.
 * Tidak memblokir cetak — hanya memastikan sambungan printer sudah siap.
 */
export function PrinterPanel() {
  const [support] = useState(() => bluetoothSupport());
  const [printer, setPrinter] = useState<SavedPrinter | null>(() => readSavedPrinter());
  const [network, setNetwork] = useState<NetworkInfo>(() => networkInfo());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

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

  return (
    <div className="printer-access">
      <div className="printer-access-head">
        <strong>Izin printer</strong>
        <span>Bluetooth untuk printer thermal, WiFi untuk printer jaringan.</span>
      </div>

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

      <div className="printer-row">
        <span className={`printer-dot ${network.online ? 'ok' : 'off'}`} />
        <div className="printer-main">
          <strong>WiFi / jaringan</strong>
          <span>
            {network.label} • {network.advice}
          </span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNetwork(networkInfo())}>
          Periksa
        </button>
      </div>

      <div className="field-note">
        Browser hanya bisa meminta izin Bluetooth; menyalakan radio WiFi harus dari panel perangkat. Cetak
        tetap memakai dialog printer sistem setelah izin diberikan.
      </div>

      {note && <div className="printer-note">{note}</div>}
    </div>
  );
}
