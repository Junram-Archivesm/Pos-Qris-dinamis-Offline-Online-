/**
 * Cadangan Google Drive otomatis harian.
 *
 * Berjalan diam-diam (prompt: '') saat aplikasi dibuka bila sudah 24 jam sejak
 * cadangan terakhir. Bila Google meminta interaksi (mis. sesi habis), pengguna
 * diberi tahu sekali lewat toast, bukan popup yang mengganggu.
 */
import { useEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { notifyEvent } from '../lib/notify';
import { BACKUP_DATASETS, buildBackupFile } from '../lib/driveBackup';
import {
  loadGoogleIdentityScript,
  requestDriveAccessToken,
  rowsToCsv,
  uploadCsvToDrive,
} from '../lib/googleDrive';

const DAY_MS = 24 * 60 * 60 * 1000;

export function DriveAutoBackup() {
  const {
    settings,
    updateSettings,
    transactions,
    products,
    financeEntries,
    payrolls,
    notes,
    stampCards,
  } = useStore();
  // Satu proses cadangan dalam satu waktu. Ref ini sengaja tidak di-reset oleh
  // cleanup efek: React 18 memanggil efek dua kali saat pengembangan, dan
  // membatalkan proses yang sedang berjalan akan membuat backup tidak pernah
  // tercatat selesai.
  const running = useRef(false);
  const warned = useRef(false);

  useEffect(() => {
    if (!settings.driveAutoBackup || !settings.driveClientId) return;
    const lastRun = settings.driveLastBackupAt ? new Date(settings.driveLastBackupAt).getTime() : 0;
    const due = !lastRun || Date.now() - lastRun > DAY_MS;
    if (!due || running.current) return;

    running.current = true;

    void (async () => {
      try {
        await loadGoogleIdentityScript();
        const token = await requestDriveAccessToken(settings.driveClientId, { silent: true });
        const source = { transactions, products, financeEntries, payrolls, notes, stampCards };
        const convertToSheet = settings.driveBackupFormat === 'sheet';
        for (const item of BACKUP_DATASETS) {
          const file = buildBackupFile(item.key, source);
          await uploadCsvToDrive({
            accessToken: token.accessToken,
            fileName: file.fileName,
            csv: rowsToCsv(file.rows, file.columns),
            convertToSheet,
          });
        }
        updateSettings({ driveLastBackupAt: new Date().toISOString() });
        notifyEvent({
          title: 'Cadangan Google Drive otomatis selesai',
          message: `${BACKUP_DATASETS.length} file tersimpan di akun Google Anda${
            convertToSheet ? ' sebagai Google Sheets' : ' sebagai CSV'
          }.`,
          tone: 'success',
          motion: 'happy',
          tag: 'drive-auto-backup',
        });
      } catch (error) {
        if (warned.current) return;
        warned.current = true;
        notifyEvent({
          title: 'Cadangan otomatis Google Drive tertunda',
          message: `${(error as Error).message} Buka Pengaturan → Cadangan Google Drive lalu hubungkan ulang.`,
          tone: 'warning',
          motion: 'due',
          tag: 'drive-auto-backup',
        });
      } finally {
        running.current = false;
      }
    })();
  }, [
    settings.driveAutoBackup,
    settings.driveClientId,
    settings.driveBackupFormat,
    settings.driveLastBackupAt,
    transactions,
    products,
    financeEntries,
    payrolls,
    notes,
    stampCards,
    updateSettings,
  ]);

  return null;
}
