/**
 * AI Chatbot AssistiveTouch: berinteraksi dan menganalisis data toko secara
 * real-time. Data toko diringkas ulang setiap pertanyaan, lalu dikirim ke
 * mesin AI pilihan: AI Komputer (bawaan browser), DeepSeek, atau model lain
 * dengan API kompatibel OpenAI.
 */
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { LiveClock } from './LiveClock';
import { Icon } from './Icons';
import { SwipeToDelete } from './SwipeToDelete';
import { ChatDeleteDialog } from './ChatDeleteDialog';
import {
  AI_ENGINES,
  aiSnapshotGreeting,
  askAiChat,
  computerAiSupported,
  readAiChatConfig,
  readCustomAiKey,
  readDeepseekKey,
  saveAiChatConfig,
  saveCustomAiKey,
  saveDeepseekKey,
  type AiChatConfig,
  type AiChatContextInput,
  type AiChatMessage,
  type AiEngine,
} from '../lib/aiChat';

const SUGGESTIONS = [
  'Ringkas penjualan hari ini',
  'Produk apa yang perlu segera restok?',
  'Bagaimana arus kas dan pengeluaran hari ini?',
  'Produk paling laku 7 hari terakhir',
  'Siapa saja yang masih punya piutang?',
  'Beri saran praktis untuk menaikkan omzet',
];

const ENGINE_LABEL: Record<AiEngine, string> = {
  computer: 'AI Komputer',
  deepseek: 'AI DeepSeek',
  custom: 'Model AI lain',
};

type UiMessage = AiChatMessage & {
  id: string;
  /** Disembunyikan dari layar ini (hapus untuk saya). */
  hidden?: boolean;
  /** Dihapus juga dari ingatan AI (hapus untuk semua). */
  forgotten?: boolean;
};

let messageSeq = 0;
function messageId(): string {
  messageSeq += 1;
  return `ai-${Date.now().toString(36)}-${messageSeq}`;
}

export function AiChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const {
    settings,
    transactions,
    products,
    financeEntries,
    payrolls,
    notes,
    rentals,
    members,
    vouchers,
    suppliers,
  } = store;
  const [config, setConfig] = useState<AiChatConfig>(() => readAiChatConfig());
  const [deepseekKey, setDeepseekKey] = useState(() => readDeepseekKey());
  const [customKey, setCustomKey] = useState(() => readCustomAiKey());
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const contextInput: AiChatContextInput = {
    settings,
    transactions,
    products,
    financeEntries,
    payrolls,
    notes,
    rentals,
    members,
    vouchers,
    suppliers,
  };

  const paidCount = transactions.filter((tx) => tx.paymentStatus !== 'unpaid').length;

  useEffect(() => {
    if (!open) return;
    setConfig(readAiChatConfig());
    setDeepseekKey(readDeepseekKey());
    setCustomKey(readCustomAiKey());
    setSelectMode(false);
    setSelectedIds([]);
    setDeleteIds(null);
    setMessages((prev) =>
      prev.length
        ? prev
        : [{ id: messageId(), role: 'assistant', content: aiSnapshotGreeting(contextInput) }],
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !logRef.current) return;
    logRef.current.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [open, messages, busy, error]);

  if (!open) return null;

  function updateConfig(patch: Partial<AiChatConfig>) {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveAiChatConfig(next);
      return next;
    });
    setError('');
  }

  function changeEngine(engine: AiEngine) {
    updateConfig({ engine });
  }

  function resetConversation() {
    setMessages([{ id: messageId(), role: 'assistant', content: aiSnapshotGreeting(contextInput) }]);
    setError('');
    setInput('');
    setSelectMode(false);
    setSelectedIds([]);
    setDeleteIds(null);
  }

  async function requestAnswer(history: UiMessage[]) {
    setBusy(true);
    setError('');
    const engine = config.engine;
    // "Hapus untuk semua" ikut menghapus pesan dari ingatan AI; "hapus untuk saya" tidak.
    const apiMessages: AiChatMessage[] = history
      .filter((message) => !message.forgotten)
      .map(({ role, content }) => ({ role, content }));
    try {
      const result = await askAiChat({
        config,
        deepseekKey,
        customKey,
        messages: apiMessages,
        context: contextInput,
      });
      setMessages((prev) => [...prev, { id: messageId(), role: 'assistant', content: result.text }]);
    } catch (err) {
      setError((err as Error).message || `AI ${ENGINE_LABEL[engine].toLowerCase()} gagal menjawab.`);
    } finally {
      setBusy(false);
    }
  }

  function send(text?: string) {
    const question = (text ?? input).trim();
    if (!question || busy) return;
    setInput('');
    setError('');
    const nextHistory: UiMessage[] = [...messages, { id: messageId(), role: 'user', content: question }];
    setMessages(nextHistory);
    void requestAnswer(nextHistory);
  }

  function retry() {
    if (busy || !messages.length) return;
    const last = [...messages].reverse().find((message) => !message.forgotten);
    if (!last || last.role !== 'user') return;
    void requestAnswer(messages);
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function confirmDelete(scope: 'me' | 'all') {
    if (!deleteIds?.length) return;
    const ids = new Set(deleteIds);
    setMessages((prev) =>
      prev.map((message) =>
        ids.has(message.id)
          ? { ...message, hidden: true, forgotten: scope === 'all' ? true : message.forgotten }
          : message,
      ),
    );
    setSelectedIds([]);
    setSelectMode(false);
    setDeleteIds(null);
  }

  const shownMessages = messages.filter((message) => !message.hidden && !message.forgotten);
  const lastMessage = [...messages].reverse().find((message) => !message.forgotten);

  return (
    <>
    <div className="overlay ai-chat-overlay" onClick={onClose}>
      <div
        className="modal modal-lg ai-chat-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-chat-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <div className="modal-title" id="ai-chat-title">
              AI Chatbot Toko
            </div>
            <div className="modal-sub">
              Tanya data toko secara live: penjualan, stok, arus kas, pesanan, piutang, dan lainnya
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup AI Chatbot">
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body ai-chat-body">
          <div className="ai-engine-bar">
            <div className="ai-engine-tabs" role="tablist" aria-label="Mesin AI Chatbot">
              {AI_ENGINES.map((engine) => {
                const active = config.engine === engine.value;
                const unavailable = engine.value === 'computer' && !computerAiSupported();
                return (
                  <button
                    key={engine.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`ai-engine-tab ${active ? 'active' : ''} ${unavailable ? 'is-off' : ''}`}
                    onClick={() => changeEngine(engine.value)}
                    title={engine.hint}
                  >
                    {engine.label}
                  </button>
                );
              })}
            </div>
            <span className="ai-live-pill">
              <span className="live-dot" /> LIVE • {paidCount} transaksi •{' '}
              {products.length} produk • <LiveClock withZone />
            </span>
          </div>

          <div className="ai-engine-config">
            {config.engine === 'computer' && (
              <span className="field-note">
                {computerAiSupported()
                  ? 'AI Komputer tersedia di browser ini. Model bahasa bawaan browser memproses pertanyaan di perangkat tanpa kunci API.'
                  : 'AI Komputer belum tersedia di browser ini. Pakai Chrome/Edge terbaru dengan Prompt API, atau pilih DeepSeek / Model lain.'}
              </span>
            )}

            {config.engine === 'deepseek' && (
              <>
                <label className="field">
                  <span>Kunci API DeepSeek</span>
                  <input
                    type="password"
                    value={deepseekKey}
                    onChange={(event) => {
                      setDeepseekKey(event.target.value);
                      saveDeepseekKey(event.target.value);
                    }}
                    placeholder="sk-..."
                    autoComplete="off"
                  />
                </label>
                <label className="field">
                  <span>Model DeepSeek</span>
                  <select
                    value={config.deepseekModel}
                    onChange={(event) =>
                      updateConfig({ deepseekModel: event.target.value as AiChatConfig['deepseekModel'] })
                    }
                  >
                    <option value="deepseek-chat">deepseek-chat (cepat)</option>
                    <option value="deepseek-reasoner">deepseek-reasoner (analisis lebih dalam)</option>
                  </select>
                </label>
              </>
            )}

            {config.engine === 'custom' && (
              <>
                <label className="field">
                  <span>Base URL API</span>
                  <input
                    value={config.customBaseUrl}
                    onChange={(event) => updateConfig({ customBaseUrl: event.target.value })}
                    placeholder="https://api.openai.com/v1"
                    autoComplete="off"
                  />
                </label>
                <label className="field">
                  <span>Nama model</span>
                  <input
                    value={config.customModel}
                    onChange={(event) => updateConfig({ customModel: event.target.value })}
                    placeholder="gpt-4o-mini / gemini-2.0-flash"
                    autoComplete="off"
                  />
                </label>
                <label className="field">
                  <span>Kunci API (opsional)</span>
                  <input
                    type="password"
                    value={customKey}
                    onChange={(event) => {
                      setCustomKey(event.target.value);
                      saveCustomAiKey(event.target.value);
                    }}
                    placeholder="sk-..."
                    autoComplete="off"
                  />
                </label>
                <span className="field-note">
                  Cocok untuk penyedia dengan format OpenAI: /chat/completions. Data toko diringkas dan
                  dikirim lewat internet ke alamat API tersebut.
                </span>
              </>
            )}
          </div>

          <div className="ai-chat-log" ref={logRef} aria-live="polite">
            {shownMessages.map((message) => {
              const mine = message.role === 'user';
              const selected = selectedIds.includes(message.id);
              return (
                <SwipeToDelete
                  key={message.id}
                  className={`ai-msg-swipe ${message.role} ${selected ? 'selected' : ''}`}
                  disabled={selectMode}
                  deleteLabel="Hapus pesan AI"
                  onDelete={() => setDeleteIds([message.id])}
                >
                  <div
                    className={`ai-msg ${message.role} ${selectMode ? 'selecting' : ''} ${selected ? 'selected' : ''}`}
                    onClick={selectMode ? () => toggleSelected(message.id) : undefined}
                  >
                    <span className="ai-msg-role">
                      {selectMode && (
                        <span className={`chat-select-mark ${selected ? 'on' : ''}`} aria-hidden="true">
                          {selected ? '✓' : ''}
                        </span>
                      )}
                      {mine ? 'Anda' : `AI • ${ENGINE_LABEL[config.engine]}`}
                    </span>
                    <div className="ai-msg-bubble">{message.content}</div>
                  </div>
                </SwipeToDelete>
              );
            })}
            {busy && (
              <div className="ai-msg assistant ai-msg-typing">
                <span className="ai-msg-role">AI • {ENGINE_LABEL[config.engine]}</span>
                <div className="ai-msg-bubble ai-typing" role="status" aria-label="AI sedang mengetik">
                  <span className="typing-label">AI sedang mengetik</span>
                  <span className="typing-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <small className="ai-typing-note">membaca data toko terbaru…</small>
                </div>
              </div>
            )}
            {error && (
              <div className="ai-chat-error" role="alert">
                <Icon name="alert" size={15} />
                <div>
                  <span>{error}</span>
                  {lastMessage?.role === 'user' && !lastMessage.hidden && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
                      <Icon name="refresh" size={13} /> Coba lagi
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {selectMode && (
            <div className="chat-select-hint">
              <span>Ketuk pesan yang ingin dihapus.</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setSelectMode(false);
                  setSelectedIds([]);
                }}
              >
                Selesai
              </button>
            </div>
          )}

          {selectedIds.length > 0 && (
            <div className="chat-select-bar">
              <span>{selectedIds.length} pesan dipilih</span>
              <div>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => setDeleteIds(selectedIds)}
                >
                  <Icon name="trash" size={13} /> Hapus…
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setSelectedIds([])}
                >
                  Batal pilih
                </button>
              </div>
            </div>
          )}

          <div className="ai-suggestions" aria-label="Contoh pertanyaan">
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className="chip"
                onClick={() => send(suggestion)}
                disabled={busy}
              >
                {suggestion}
              </button>
            ))}
            <button
              type="button"
              className={`btn btn-sm btn-ghost ai-select-btn ${selectMode ? 'active' : ''}`}
              onClick={() => {
                setSelectMode((value) => !value);
                setSelectedIds([]);
              }}
            >
              <Icon name="check" size={13} /> {selectMode ? 'Selesai pilih' : 'Pilih pesan'}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost ai-reset-btn"
              onClick={resetConversation}
              disabled={busy}
            >
              <Icon name="refresh" size={13} /> Percakapan baru
            </button>
          </div>

          <form
            className="ai-chat-input"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Tulis pertanyaan tentang data toko…"
              aria-label="Pertanyaan untuk AI Chatbot"
              disabled={busy}
              maxLength={1000}
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()}>
              <Icon name="arrowRight" size={15} /> {busy ? 'Menganalisis…' : 'Tanya AI'}
            </button>
          </form>

          <div className="ai-chat-foot">
            Data toko dibaca ulang setiap pertanyaan agar jawaban akurat dan real-time. AI Komputer
            memproses di perangkat; DeepSeek dan Model lain menerima ringkasan data lewat internet. Kunci
            API tidak ikut dikirim ke dalam ringkasan data. Geser pesan ke kiri untuk menghapus.
          </div>
        </div>
      </div>
    </div>
    <ChatDeleteDialog
      open={deleteIds !== null}
      count={deleteIds?.length ?? 0}
      mode="ai"
      onClose={() => setDeleteIds(null)}
      onDeleteForMe={() => confirmDelete('me')}
      onDeleteForAll={() => confirmDelete('all')}
    />
    </>
  );
}
