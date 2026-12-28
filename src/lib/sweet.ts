/**
 * SweetAlert2 untuk peringatan penting yang perlu dikonfirmasi kasir, mis.
 * koneksi internet terputus dan Mode Offline aktif. Tampilan mengikuti tema
 * terang/gelap aplikasi lewat kelas `.kasir-swal`.
 */
import Swal from 'sweetalert2';
import 'sweetalert2/dist/sweetalert2.min.css';
import type { ToastTone } from './toast';

const ICON: Record<ToastTone, 'info' | 'success' | 'warning' | 'error'> = {
  info: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'error',
};

export async function sweetAlert(title: string, text: string, tone: ToastTone = 'info'): Promise<void> {
  try {
    await Swal.fire({
      title,
      text,
      icon: ICON[tone],
      confirmButtonText: 'Mengerti',
      buttonsStyling: false,
      customClass: {
        popup: 'kasir-swal',
        confirmButton: 'btn btn-primary kasir-swal-confirm',
      },
      allowOutsideClick: true,
      allowEscapeKey: true,
      focusConfirm: true,
    });
  } catch {
    /* SweetAlert2 gagal dimuat atau ditutup: abaikan */
  }
}
