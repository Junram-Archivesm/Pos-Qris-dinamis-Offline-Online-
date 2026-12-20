import type { PrinterConnection } from '../types';

/** Pilihan koneksi printer thermal yang ditampilkan ke kasir. */
export const PRINTER_CONNECTIONS: { value: PrinterConnection; label: string; hint: string }[] = [
  {
    value: 'wifi',
    label: 'WiFi',
    hint: 'Printer jaringan di WiFi yang sama — cetak lewat dialog printer sistem.',
  },
  {
    value: 'bluetooth',
    label: 'Bluetooth',
    hint: 'Pasangkan printer thermal lewat izin Bluetooth browser.',
  },
  {
    value: 'usb',
    label: 'USB',
    hint: 'Printer tersambung kabel USB — cetak lewat dialog printer sistem.',
  },
];

export function printerConnectionLabel(connection: PrinterConnection): string {
  return PRINTER_CONNECTIONS.find((item) => item.value === connection)?.label ?? 'Bluetooth';
}

export type PrinterGuidance = {
  title: string;
  message: string;
  tone: 'info' | 'warning';
};

/**
 * Petunjuk singkat yang ditampilkan saat dialog cetak dibuka. Isinya mengikuti
 * koneksi printer yang dipilih di Pengaturan: WiFi, Bluetooth, atau USB.
 */
export function printerGuidance(connection: PrinterConnection, paperLabel = '58 mm'): PrinterGuidance {
  const label = printerConnectionLabel(connection);
  if (connection === 'bluetooth') {
    const saved = readSavedPrinter();
    if (saved) {
      return {
        title: `Cetak via Bluetooth • ${saved.name}`,
        message: `Di dialog cetak, pilih printer "${saved.name}". Pastikan printer menyala, kertas ${paperLabel}, skala 100%.`,
        tone: 'info',
      };
    }
    return {
      title: 'Cetak via Bluetooth',
      message: `Belum ada printer Bluetooth yang diizinkan. Izinkan dulu lewat Pengaturan → Printer, atau pilih printer di dialog cetak. Kertas ${paperLabel}, skala 100%.`,
      tone: 'warning',
    };
  }
  if (connection === 'wifi') {
    const net = networkInfo();
    if (!net.online || net.type === 'none') {
      return {
        title: 'Cetak via WiFi',
        message: `Perangkat sedang offline. Sambungkan ke WiFi yang sama dengan printer, lalu pilih printer jaringan di dialog cetak. Kertas ${paperLabel}, skala 100%.`,
        tone: 'warning',
      };
    }
    if (net.type === 'wifi') {
      return {
        title: 'Cetak via WiFi',
        message: `WiFi terhubung. Di dialog cetak, pilih printer jaringan di WiFi yang sama, kertas ${paperLabel}, skala 100%.`,
        tone: 'info',
      };
    }
    return {
      title: 'Cetak via WiFi',
      message: `Pastikan perangkat dan printer berada di WiFi yang sama. Lalu pilih printer jaringan di dialog cetak, kertas ${paperLabel}, skala 100%.`,
      tone: 'info',
    };
  }
  return {
    title: `Cetak via ${label}`,
    message: `Pastikan kabel USB printer tersambung dan driver terpasang. Di dialog cetak, pilih printer USB, kertas ${paperLabel}, skala 100%.`,
    tone: 'info',
  };
}

/**
 * Perizinan printer thermal.
 *
 * - Bluetooth: memakai Web Bluetooth (Chrome/Edge di HTTPS atau localhost)
 *   untuk memunculkan dialog izin perangkat, lalu menguji koneksi GATT.
 * - WiFi: browser tidak diizinkan menyalakan radio WiFi, jadi yang bisa
 *   dilakukan adalah membaca status jaringan dan memandu pengguna.
 */

export type SavedPrinter = { id: string; name: string; at: number };

export type NetworkInfo = {
  online: boolean;
  type: string;
  label: string;
  advice: string;
};

const KEY = 'kasir.printer.v1';

/** Service ID yang umum dipakai printer thermal BLE (ESC/POS). */
const PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff80-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];

type GattLike = {
  connect: () => Promise<unknown>;
  disconnect: () => void;
  connected?: boolean;
};

type BluetoothDeviceLike = {
  id: string;
  name?: string | null;
  gatt?: GattLike;
};

type BluetoothLike = {
  requestDevice: (options: {
    acceptAllDevices?: boolean;
    filters?: { services: string[] }[];
    optionalServices?: string[];
  }) => Promise<BluetoothDeviceLike>;
  getDevices?: () => Promise<BluetoothDeviceLike[]>;
};

type ConnectionLike = {
  type?: string;
  effectiveType?: string;
  downlink?: number;
};

function bluetoothApi(): BluetoothLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as { bluetooth?: BluetoothLike };
  return nav.bluetooth ?? null;
}

export function readSavedPrinter(): SavedPrinter | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPrinter>;
    if (!parsed?.id) return null;
    return { id: String(parsed.id), name: String(parsed.name ?? 'Printer Bluetooth'), at: Number(parsed.at) || 0 };
  } catch {
    return null;
  }
}

export function savePrinter(printer: SavedPrinter | null): void {
  try {
    if (printer) localStorage.setItem(KEY, JSON.stringify(printer));
    else localStorage.removeItem(KEY);
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

/** Apakah browser & konteks halaman bisa meminta izin Bluetooth. */
export function bluetoothSupport(): { ok: boolean; reason: string } {
  if (typeof window === 'undefined') return { ok: false, reason: 'Bluetooth tidak tersedia di server.' };
  if (!window.isSecureContext) {
    return { ok: false, reason: 'Izin Bluetooth hanya muncul di HTTPS atau localhost, bukan alamat IP http.' };
  }
  if (!bluetoothApi()) {
    return { ok: false, reason: 'Browser ini belum mendukung Web Bluetooth. Pakai Chrome/Edge terbaru.' };
  }
  return { ok: true, reason: 'Siap meminta izin printer Bluetooth.' };
}

function describeBluetoothError(error: unknown): string {
  const name = (error as { name?: string })?.name ?? '';
  if (name === 'NotFoundError') return 'Tidak ada printer yang dipilih.';
  if (name === 'SecurityError') return 'Izin Bluetooth diblokir pengaturan browser atau halaman tidak aman.';
  if (name === 'NotAllowedError') return 'Izin Bluetooth ditolak atau dialog dibatalkan.';
  if (name === 'NetworkError') return 'Printer tidak merespons. Pastikan printer menyala dan dekat perangkat.';
  if (name === 'NotSupportedError') return 'Printer ini belum mendukung koneksi Bluetooth dari browser.';
  return 'Gagal meminta izin Bluetooth. Gunakan dialog cetak sistem sebagai gantinya.';
}

/** Minta izin satu printer Bluetooth, lalu simpan pilihannya di perangkat ini. */
export async function requestBluetoothPrinter(): Promise<
  { ok: true; printer: SavedPrinter } | { ok: false; error: string }
> {
  const api = bluetoothApi();
  const support = bluetoothSupport();
  if (!api || !support.ok) return { ok: false, error: support.reason };

  try {
    const device = await api.requestDevice({
      acceptAllDevices: true,
      optionalServices: PRINTER_SERVICES,
    });
    const printer: SavedPrinter = {
      id: device.id,
      name: device.name?.trim() || 'Printer Bluetooth',
      at: Date.now(),
    };
    savePrinter(printer);

    // Uji koneksi singkat: kalau berhasil, printer benar-benar terjangkau.
    try {
      await device.gatt?.connect();
      device.gatt?.disconnect();
    } catch {
      /* izin tetap tersimpan walau printer sedang sibuk/mati */
    }

    return { ok: true, printer };
  } catch (error) {
    return { ok: false, error: describeBluetoothError(error) };
  }
}

/** Uji ulang koneksi ke printer yang sudah diizinkan (butuh izin yang masih aktif). */
export async function testPrinterConnection(
  id: string,
): Promise<{ ok: true; name?: string } | { ok: false; error: string }> {
  const api = bluetoothApi();
  if (!api) return { ok: false, error: 'Browser ini belum mendukung Web Bluetooth.' };
  if (!api.getDevices) {
    return {
      ok: false,
      error: 'Browser ini tidak menyimpan izin Bluetooth. Pilih printer ulang lewat tombol Aktifkan.',
    };
  }
  try {
    const devices = await api.getDevices();
    const device = devices.find((entry) => entry.id === id);
    if (!device) {
      return { ok: false, error: 'Izin printer sudah tidak aktif. Pilih printer ulang lewat tombol Aktifkan.' };
    }
    if (device.gatt?.connected) return { ok: true, name: device.name ?? undefined };
    await device.gatt?.connect();
    device.gatt?.disconnect();
    return { ok: true, name: device.name ?? undefined };
  } catch (error) {
    return { ok: false, error: describeBluetoothError(error) };
  }
}

/** Status jaringan untuk printer WiFi/LAN; hanya baca, tidak mengubah radio. */
export function networkInfo(): NetworkInfo {
  if (typeof navigator === 'undefined') {
    return { online: true, type: 'unknown', label: 'Jaringan tidak diketahui', advice: '' };
  }
  const online = navigator.onLine;
  const connection = (navigator as unknown as { connection?: ConnectionLike }).connection;
  const type = (connection?.type ?? '').toLowerCase();

  const label =
    type === 'wifi'
      ? 'WiFi terhubung'
      : type === 'ethernet'
        ? 'Jaringan kabel'
        : type === 'cellular'
          ? 'Data seluler'
          : type === 'none' || !online
            ? 'Offline'
            : 'Jaringan aktif';

  const advice = !online
    ? 'Nyalakan WiFi di perangkat, lalu tekan Periksa agar printer jaringan bisa dipakai.'
    : type === 'cellular'
      ? 'Perangkat memakai data seluler. Sambungkan ke WiFi yang sama dengan printer jaringan.'
      : type === 'wifi'
        ? 'WiFi aktif — printer jaringan di jaringan yang sama siap dipakai lewat dialog cetak.'
        : 'Browser tidak bisa menyalakan WiFi sendiri. Pastikan radio WiFi perangkat aktif dan printer berada di jaringan yang sama.';

  return { online, type: type || 'unknown', label, advice };
}
