/**
 * Lampiran catatan: berkas dibaca di perangkat dan disimpan sebagai data URL
 * bersama catatan (localStorage). Gambar diperkecil dulu supaya kuota tidak
 * cepat penuh; berkas lain dibatasi ukurannya.
 */
import type { NoteAttachment } from '../types';
import { uid } from './format';

/** Batas per berkas dan total lampiran untuk satu catatan. */
export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
export const ATTACHMENT_TOTAL_BYTES = 4 * 1024 * 1024;
const IMAGE_MAX_EDGE = 1400;
const IMAGE_QUALITY = 0.82;

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.max(1, Math.round(bytes))} B`;
}

export function isImageAttachment(attachment: NoteAttachment): boolean {
  return attachment.type.startsWith('image/');
}

export function attachmentDataUrlSize(attachments: NoteAttachment[]): number {
  return attachments.reduce((sum, item) => sum + item.dataUrl.length, 0);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Berkas ${file.name} tidak dapat dibaca.`));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Gambar lampiran tidak valid.'));
    image.src = dataUrl;
  });
}

async function shrinkImage(file: File): Promise<{ dataUrl: string; size: number }> {
  const original = await readAsDataUrl(file);
  const image = await loadImage(original);
  const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(image.width, image.height));
  if (scale === 1 && original.length <= ATTACHMENT_MAX_BYTES) {
    return { dataUrl: original, size: file.size };
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: original, size: file.size };
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  let dataUrl = canvas.toDataURL('image/webp', IMAGE_QUALITY);
  if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/jpeg', IMAGE_QUALITY);
  return { dataUrl, size: Math.round((dataUrl.length * 3) / 4) };
}

/** Siapkan satu berkas menjadi lampiran catatan. */
export async function prepareNoteAttachment(file: File): Promise<NoteAttachment> {
  if (file.size > ATTACHMENT_MAX_BYTES) {
    throw new Error(`${file.name} melebihi ${formatFileSize(ATTACHMENT_MAX_BYTES)}.`);
  }
  const isImage = file.type.startsWith('image/');
  const prepared = isImage
    ? await shrinkImage(file)
    : { dataUrl: await readAsDataUrl(file), size: file.size };
  return {
    id: uid('attach'),
    name: file.name,
    type: file.type || 'application/octet-stream',
    size: prepared.size,
    dataUrl: prepared.dataUrl,
  };
}

/** Siapkan banyak berkas sekaligus dengan batas total ukuran. */
export async function prepareNoteAttachments(
  files: FileList | File[] | null,
  existing: NoteAttachment[] = [],
): Promise<NoteAttachment[]> {
  if (!files) return [];
  const list = [...files];
  if (!list.length) return [];
  let total = attachmentDataUrlSize(existing);
  const prepared: NoteAttachment[] = [];
  for (const file of list) {
    const attachment = await prepareNoteAttachment(file);
    total += attachment.dataUrl.length;
    if (total > ATTACHMENT_TOTAL_BYTES) {
      throw new Error(
        `Total lampiran melebihi ${formatFileSize(ATTACHMENT_TOTAL_BYTES)}. Hapus lampiran lain atau pilih berkas yang lebih kecil.`,
      );
    }
    prepared.push(attachment);
  }
  return prepared;
}
