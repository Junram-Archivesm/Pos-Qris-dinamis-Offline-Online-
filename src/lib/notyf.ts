/**
 * Notyf: toast ringan di pojok layar untuk kabar singkat (mis. koneksi kembali
 * online, izin notifikasi, atau pesan uji). Notifikasi penting tetap memakai
 * ToastCenter bermaskot dan SweetAlert2.
 */
import { Notyf } from 'notyf';
import 'notyf/notyf.min.css';
import type { ToastTone } from './toast';

const notyf = new Notyf({
  duration: 3400,
  ripple: false,
  dismissible: true,
  position: { x: 'right', y: 'top' },
  types: [
    { type: 'success', background: '#15803d' },
    { type: 'error', background: '#b91c1c' },
    { type: 'info', background: '#1d4ed8', icon: false },
    { type: 'warning', background: '#b45309', icon: false },
  ],
});

/** Tampilkan toast Notyf singkat. `tone` mengikuti nada notifikasi aplikasi. */
export function notifyLight(message: string, tone: ToastTone = 'info'): void {
  try {
    notyf.open({ type: tone === 'danger' ? 'error' : tone, message });
  } catch {
    /* DOM belum siap atau Notyf diblokir: abaikan */
  }
}
