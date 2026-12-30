import { useEffect, useMemo, useRef, useState } from 'react';
import type { Note, NoteAttachment } from '../types';
import { useStore } from '../state/store';
import { formatDateTime, uid } from '../lib/format';
import {
  ATTACHMENT_MAX_BYTES,
  formatFileSize,
  isImageAttachment,
  prepareNoteAttachments,
} from '../lib/noteAttachment';
import { Icon } from '../components/Icons';
import { notificationPermission, requestNotificationPermission } from '../lib/planReminder';
import type { FocusRequest } from '../lib/focusTarget';

type RecognitionResultLike = { isFinal: boolean; 0: { transcript: string }; length: number };
type RecognitionEventLike = { resultIndex: number; results: RecognitionResultLike[] };
type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionCtor = new () => RecognitionLike;

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatPlanDate(key: string): string {
  return new Date(`${key}T00:00:00`).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': 'Izin mikrofon ditolak. Aktifkan izin mikrofon di browser lalu coba lagi.',
  'service-not-allowed': 'Layanan dikte suara diblokir browser.',
  'audio-capture': 'Mikrofon tidak ditemukan.',
  network: 'Koneksi terputus saat dikte suara.',
  'no-speech': 'Tidak ada suara terdeteksi. Coba bicara lebih dekat ke mikrofon.',
};

export function NotesPage({ focus }: { focus?: FocusRequest | null }) {
  const { notes, saveNote, deleteNote } = useStore();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [search, setSearch] = useState('');
  const [planDate, setPlanDate] = useState('');
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()));
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [message, setMessage] = useState('');
  const [permission, setPermission] = useState(() => notificationPermission());
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const [attachments, setAttachments] = useState<NoteAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [readingFiles, setReadingFiles] = useState(false);
  const attachmentRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const baseTextRef = useRef('');

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return [...notes]
      .filter((note) => !term || note.title.toLowerCase().includes(term) || note.body.toLowerCase().includes(term))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [notes, search]);

  const today = toDateKey(new Date());

  const planned = useMemo(
    () =>
      notes
        .filter((note) => note.planDate)
        .sort((a, b) => (a.planDate as string).localeCompare(b.planDate as string) || a.title.localeCompare(b.title)),
    [notes],
  );

  const planCounts = useMemo(() => {
    const counts = new Map<string, number>();
    planned.forEach((note) => {
      const key = note.planDate as string;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return counts;
  }, [planned]);

  const calendar = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (string | null)[] = Array.from({ length: offset }, () => null);
    for (let day = 1; day <= daysInMonth; day++) cells.push(toDateKey(new Date(year, month, day)));
    while (cells.length % 7 !== 0) cells.push(null);
    return {
      cells,
      label: cursor.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }),
    };
  }, [cursor]);

  const dayPlans = planned.filter((note) => note.planDate === selectedDate);
  const overdueDays = new Set(planned.filter((note) => (note.planDate as string) < today).map((note) => note.planDate as string));

  async function enableNotifications() {
    const result = await requestNotificationPermission();
    setPermission(result);
  }

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  function startListening() {
    const Ctor = (window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor })
      .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition;
    if (!Ctor) {
      setSpeechError(
        'Browser ini belum mendukung dikte suara (Web Speech API). Catatan tetap bisa diketik manual.',
      );
      return;
    }
    try {
      const recognition = new Ctor();
      recognition.lang = 'id-ID';
      recognition.continuous = true;
      recognition.interimResults = true;
      baseTextRef.current = body.trim();
      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index];
          if (result.isFinal) finalText += result[0].transcript;
          else interimText += result[0].transcript;
        }
        if (finalText.trim()) {
          baseTextRef.current = `${baseTextRef.current}${baseTextRef.current ? ' ' : ''}${finalText.trim()}`;
        }
        setBody(`${baseTextRef.current}${interimText ? `${baseTextRef.current ? ' ' : ''}${interimText}` : ''}`);
      };
      recognition.onerror = (event) => {
        setSpeechError(ERROR_MESSAGES[event.error] ?? `Dikte suara berhenti (${event.error}).`);
        setListening(false);
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
      setSpeechError('');
      setMessage('');
    } catch {
      setSpeechError('Tidak dapat memulai mikrofon. Periksa izin browser.');
    }
  }

  function stopListening() {
    recognitionRef.current?.stop();
    setListening(false);
  }

  function resetEditor() {
    setEditingId(null);
    setTitle('');
    setBody('');
    setPlanDate('');
    setAttachments([]);
    setAttachmentError('');
    setMessage('');
    setSpeechError('');
  }

  async function addAttachments(files: FileList | null) {
    if (!files || files.length === 0) return;
    setReadingFiles(true);
    setAttachmentError('');
    try {
      const prepared = await prepareNoteAttachments(files, attachments);
      setAttachments((current) => [...current, ...prepared]);
    } catch (error) {
      setAttachmentError((error as Error).message);
    } finally {
      setReadingFiles(false);
      if (attachmentRef.current) attachmentRef.current.value = '';
    }
  }

  function submit() {
    const trimmedBody = body.trim();
    const trimmedTitle = title.trim();
    if (!trimmedTitle && !trimmedBody) {
      setMessage('Isi judul atau catatan terlebih dahulu.');
      return;
    }
    const now = new Date().toISOString();
    const existing = notes.find((note) => note.id === editingId);
    const note: Note = {
      id: editingId ?? uid('note'),
      title: trimmedTitle || trimmedBody.split('\n')[0].slice(0, 48) || 'Catatan',
      body: trimmedBody,
      planDate: planDate || undefined,
      attachments: attachments.length ? attachments : undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    saveNote(note);
    setEditingId(note.id);
    setMessage('Catatan tersimpan.');
  }

  function load(note: Note) {
    setEditingId(note.id);
    setTitle(note.title);
    setBody(note.body);
    setPlanDate(note.planDate ?? '');
    setAttachments(note.attachments ?? []);
    setAttachmentError('');
    setMessage('');
    setSpeechError('');
    stopListening();
  }

  // Dibuka dari notifikasi rencana: langsung buka catatan yang diklik di editor.
  useEffect(() => {
    if (focus?.kind !== 'note') return;
    const note = notes.find((item) => item.id === focus.id);
    if (!note) return;
    load(note);
    if (note.planDate) setSelectedDate(note.planDate);
    // Hanya bereaksi saat tautan notifikasi baru masuk, bukan saat catatan disimpan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  return (
    <div className="page-stack">
      <div className="two-col wide-left">
        <section className="card">
          <div className="card-head">
            <div>
              <div className="card-title">{editingId ? 'Ubah Catatan' : 'Catatan Baru'}</div>
              <div className="page-sub">Ketik manual atau dikte dengan suara (Bahasa Indonesia)</div>
            </div>
            {editingId && (
              <button className="btn btn-sm btn-ghost" onClick={resetEditor}>
                <Icon name="plus" size={14} /> Catatan Baru
              </button>
            )}
          </div>
          <div className="card-body note-editor">
            <label className="field">
              <span>Judul</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Contoh: Rencana promo akhir pekan"
              />
            </label>

            <label className="field">
              <span>Tanggal rencana (opsional)</span>
              <input
                type="date"
                value={planDate}
                onChange={(event) => {
                  setPlanDate(event.target.value);
                  if (event.target.value) setSelectedDate(event.target.value);
                }}
              />
              <small className="field-note">
                Isi jika catatan ini adalah rencana, lalu pilih tanggalnya di kalender. Staf akan diberi notifikasi saat
                tenggat tiba.
              </small>
            </label>

            <label className="field">
              <span>Isi catatan</span>
              <textarea
                rows={9}
                value={body}
                onChange={(event) => {
                  setBody(event.target.value);
                  baseTextRef.current = event.target.value;
                }}
                placeholder="Tulis ide, pesanan bahan, atau hasil rapat di sini…"
              />
            </label>

            <div className="field note-attachments">
              <span>Lampiran ({attachments.length})</span>
              <div className="note-attach-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost motion-action motion-upload"
                  onClick={() => attachmentRef.current?.click()}
                  disabled={readingFiles}
                >
                  <Icon name="upload" size={14} /> {readingFiles ? 'Membaca berkas…' : 'Unggah file'}
                </button>
                <input
                  ref={attachmentRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(event) => void addAttachments(event.target.files)}
                />
                <span className="field-note">
                  Gambar, PDF, atau dokumen lain. Maksimal {formatFileSize(ATTACHMENT_MAX_BYTES)} per berkas,
                  total {formatFileSize(4 * 1024 * 1024)} per catatan.
                </span>
              </div>
              {attachmentError && (
                <div className="alert alert-warn">
                  <Icon name="alert" size={16} /> {attachmentError}
                </div>
              )}
              {attachments.length > 0 && (
                <ul className="note-attach-list">
                  {attachments.map((item) => (
                    <li className="note-attach-item" key={item.id}>
                      {isImageAttachment(item) ? (
                        <img className="note-attach-thumb" src={item.dataUrl} alt={item.name} />
                      ) : (
                        <span className="note-attach-thumb file">
                          <Icon name="note" size={18} />
                        </span>
                      )}
                      <span className="note-attach-meta">
                        <strong>{item.name}</strong>
                        <small>{formatFileSize(item.size)}</small>
                      </span>
                      <a
                        className="btn btn-sm btn-ghost"
                        href={item.dataUrl}
                        download={item.name}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Buka
                      </a>
                      <button
                        type="button"
                        className="icon-btn sm danger"
                        aria-label={`Hapus lampiran ${item.name}`}
                        onClick={() =>
                          setAttachments((current) => current.filter((entry) => entry.id !== item.id))
                        }
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="note-toolbar">
              <button
                className={`mic-btn ${listening ? 'listening' : ''}`}
                onClick={listening ? stopListening : startListening}
                type="button"
              >
                <Icon name="mic" size={16} />
                {listening ? 'Berhenti mendengarkan' : 'Dikte suara'}
                {listening && <span className="mic-pulse" />}
              </button>
              <span className="note-counter">{body.trim() ? body.trim().split(/\s+/).length : 0} kata</span>
            </div>

            {listening && (
              <div className="alert alert-success">
                <Icon name="mic" size={16} /> Mendengarkan… bicara dalam Bahasa Indonesia, teks muncul otomatis.
              </div>
            )}
            {speechError && (
              <div className="alert alert-warn">
                <Icon name="alert" size={16} /> {speechError}
              </div>
            )}
            {message && (
              <div className="alert alert-success">
                <Icon name="check" size={16} /> {message}
              </div>
            )}

            <div className="form-actions">
              <button className="btn btn-ghost" onClick={resetEditor}>
                Bersihkan
              </button>
              <button className="btn btn-primary" onClick={submit}>
                <Icon name="check" size={16} /> {editingId ? 'Simpan Perubahan' : 'Simpan Catatan'}
              </button>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div className="card-title">Daftar Catatan</div>
            <span className="badge badge-gray">{notes.length}</span>
          </div>
          <div className="note-side">
            <div className="note-search">
              <div className="search compact">
                <Icon name="search" size={15} />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Cari catatan…"
                  aria-label="Cari catatan"
                />
              </div>
            </div>
            <div className="note-list">
              {filtered.map((note) => (
                <div className={`note-card ${editingId === note.id ? 'active' : ''}`} key={note.id}>
                  <button className="note-card-main" onClick={() => load(note)}>
                    <span className="note-card-title">{note.title}</span>
                    <span className="note-card-body">{note.body.slice(0, 90) || 'Tanpa isi'}</span>
                    {note.planDate && (
                      <span className="note-card-plan">
                        <Icon name="calendar" size={11} /> {formatPlanDate(note.planDate)}
                      </span>
                    )}
                    {note.attachments && note.attachments.length > 0 && (
                      <span className="note-card-attach">
                        <Icon name="note" size={11} /> {note.attachments.length} lampiran
                      </span>
                    )}
                    <span className="note-card-date">{formatDateTime(note.updatedAt)}</span>
                  </button>
                  <button
                    className="icon-btn sm danger"
                    onClick={() => {
                      if (window.confirm(`Hapus catatan "${note.title}"?`)) {
                        deleteNote(note.id);
                        if (editingId === note.id) resetEditor();
                      }
                    }}
                    aria-label="Hapus catatan"
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>
              ))}
              {filtered.length === 0 && (
                <div className="empty">
                  <div className="empty-icon">
                    <Icon name="note" size={26} />
                  </div>
                  <strong>Belum ada catatan</strong>
                  <p>Simpan catatan pertama Anda, bisa lewat dikte suara.</p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      <section className="card plan-card">
        <div className="card-head">
          <div>
            <div className="card-title">Planning</div>
            <div className="page-sub">Pilih tanggal di kalender untuk melihat rencana pada hari itu</div>
          </div>
          <div className="head-actions">
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={enableNotifications}
              disabled={permission === 'granted' || permission === 'unsupported'}
            >
              <Icon name={permission === 'granted' ? 'check' : 'alert'} size={14} />
              {permission === 'granted'
                ? 'Notifikasi aktif'
                : permission === 'unsupported'
                  ? 'Notifikasi tidak didukung'
                  : 'Aktifkan notifikasi'}
            </button>
            <span className="badge badge-blue">{planned.length} rencana</span>
          </div>
        </div>
        <div className="card-body plan-body">
          <div className="plan-calendar">
            <div className="cal-head">
              <button
                type="button"
                className="icon-btn sm cal-prev"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
                aria-label="Bulan sebelumnya"
              >
                <Icon name="arrowRight" size={14} />
              </button>
              <strong className="cal-label">{calendar.label}</strong>
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
                aria-label="Bulan berikutnya"
              >
                <Icon name="arrowRight" size={14} />
              </button>
            </div>
            <div className="cal-weekdays">
              {WEEKDAYS.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="cal-grid">
              {calendar.cells.map((key, index) =>
                key ? (
                  <button
                    key={key}
                    type="button"
                    className={`cal-day ${key === selectedDate ? 'active' : ''} ${
                      key === today ? 'today' : ''
                    } ${planCounts.has(key) ? 'has-plan' : ''} ${overdueDays.has(key) ? 'overdue' : ''}`}
                    onClick={() => setSelectedDate(key)}
                    title={planCounts.has(key) ? `${planCounts.get(key)} rencana` : undefined}
                    aria-pressed={key === selectedDate}
                  >
                    {Number(key.slice(-2))}
                  </button>
                ) : (
                  <span key={`blank-${index}`} className="cal-day blank" />
                ),
              )}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-block"
              onClick={() => {
                const now = new Date();
                setSelectedDate(toDateKey(now));
                setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
              }}
            >
              Hari ini
            </button>
          </div>

          <div className="plan-list-wrap">
            <div className="plan-list-head">
              <span>{formatPlanDate(selectedDate)}</span>
              <small>{dayPlans.length} rencana</small>
            </div>
            <div className="plan-list">
              {dayPlans.length === 0 ? (
                <div className="empty small">
                  Belum ada rencana pada tanggal ini. Isi “Tanggal rencana” di editor catatan untuk
                  menambahkannya.
                </div>
              ) : (
                dayPlans.map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    className={`plan-item ${(note.planDate as string) < today ? 'late' : ''}`}
                    onClick={() => load(note)}
                  >
                    <span className="plan-dot" />
                    <span className="plan-item-main">
                      <span className="plan-item-title">
                        {note.title}
                        {(note.planDate as string) < today && <span className="plan-late-tag">Terlewat</span>}
                      </span>
                      <span className="plan-item-body">{note.body.slice(0, 70) || 'Tanpa isi'}</span>
                    </span>
                    <Icon name="arrowRight" size={13} />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
