/**
 * Pilihan hapus pesan: hanya untuk saya (perangkat ini) atau untuk semua
 * (semua perangkat di chat, atau menghapus dari ingatan AI).
 */
import { Icon } from './Icons';

export function ChatDeleteDialog({
  open,
  count,
  mode,
  busy = false,
  onClose,
  onDeleteForMe,
  onDeleteForAll,
}: {
  open: boolean;
  count: number;
  mode: 'lan' | 'ai';
  busy?: boolean;
  onClose: () => void;
  onDeleteForMe: () => void;
  onDeleteForAll: () => void;
}) {
  if (!open) return null;
  const lan = mode === 'lan';
  return (
    <div className="overlay chat-delete-overlay" onClick={onClose}>
      <div
        className="modal chat-delete-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chat-delete-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <div className="modal-title" id="chat-delete-title">
              Hapus {count} pesan?
            </div>
            <div className="modal-sub">Pilih cakupan penghapusan pesan.</div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup" disabled={busy}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body chat-delete-body">
          <button
            type="button"
            className="chat-delete-option"
            onClick={onDeleteForMe}
            disabled={busy}
          >
            <span className="chat-delete-icon">
              <Icon name="trash" size={17} />
            </span>
            <span>
              <strong>Hapus untuk saya</strong>
              <small>
                {lan
                  ? 'Pesan hilang dari layar perangkat ini saja. Perangkat lain tetap melihatnya.'
                  : 'Pesan hilang dari layar ini saja. AI masih mengingatnya untuk percakapan berikutnya.'}
              </small>
            </span>
          </button>
          <button
            type="button"
            className="chat-delete-option danger"
            onClick={onDeleteForAll}
            disabled={busy}
          >
            <span className="chat-delete-icon">
              <Icon name="trash" size={17} />
            </span>
            <span>
              <strong>Hapus untuk semua</strong>
              <small>
                {lan
                  ? 'Pesan hilang dari semua perangkat yang sedang membuka chat ini.'
                  : 'Pesan hilang dari layar dan dihapus dari ingatan AI.'}
              </small>
            </span>
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}
