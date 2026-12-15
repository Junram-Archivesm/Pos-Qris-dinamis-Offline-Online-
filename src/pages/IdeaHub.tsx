import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { useActivityLog } from '../lib/activityLog';
import { useShiftState } from '../lib/shift';
import { useNow } from '../lib/storage';
import { rupiah, todayKey } from '../lib/format';
import { copyText, downloadDataUrl } from '../lib/download';
import { tierOf } from '../lib/loyalty';
import type { LoyaltyTier } from '../types';
import { Icon, type IconName } from '../components/Icons';
import { QrImage } from '../components/QrImage';
import { Mascot } from '../components/Mascot';
import {
  basketHeat,
  busyHours,
  fraudSignals,
  ingredientForecast,
  journalCsv,
  negotiationOffer,
  parseOrderSpeech,
  playerCard,
  pricingGuard,
  shortDate,
} from '../lib/ideaInsights';
import {
  estimateRecipeLocal,
  mergePriceBook,
  parsePriceBookText,
  priceBookText,
  readPriceBook,
  resetPriceBook,
  savePriceBook,
  type LocalRecipeResult,
  type PriceBookEntry,
  type PriceUnit,
} from '../lib/priceBook';

type RecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

function speechCtor(): (new () => RecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function Explain({ what, how }: { what: string; how: string }) {
  return (
    <div className="idea-explain">
      <div>
        <strong>Apa ini?</strong> {what}
      </div>
      <div>
        <strong>Cara pakai:</strong> {how}
      </div>
    </div>
  );
}

function IdeaCard({
  no,
  kind,
  title,
  icon,
  children,
}: {
  no: number;
  kind: 'jenius' | 'gila';
  title: string;
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <section className="card idea-card">
      <div className="card-head">
        <div className="idea-card-title">
          <span className="idea-icon">
            <Icon name={icon} size={18} />
          </span>
          <div>
            <div className="card-title">
              {no}. {title}
            </div>
            <div className="page-sub">{kind === 'jenius' ? 'Ide jenius' : 'Ide gila'}</div>
          </div>
        </div>
        <span className={`badge ${kind === 'jenius' ? 'badge-blue' : 'badge-amber'}`}>
          {kind === 'jenius' ? 'Jenius' : 'Gila'}
        </span>
      </div>
      <div className="card-body idea-body">{children}</div>
    </section>
  );
}

const UNIT_OPTIONS: PriceUnit[] = ['kg', 'liter', 'pcs'];
const TIERS: LoyaltyTier[] = ['Bronze', 'Silver', 'Gold'];

export function IdeaHubPage({ onOpenCloseShift }: { onOpenCloseShift: () => void }) {
  const {
    transactions,
    products,
    settings,
    financeEntries,
    cart,
    totals,
    members,
    ratings,
    addItem,
    clearCart,
    updateSettings,
    setDiscountType,
    setDiscountValue,
  } = useStore();
  const log = useActivityLog();
  const { history } = useShiftState();
  const now = useNow(60000);
  const [tab, setTab] = useState<'jenius' | 'gila'>('jenius');

  // Ide jenius 2 — batas harga modal
  const [targetMargin, setTargetMargin] = useState(30);
  // Ide jenius 6 / Ide gila 7 — kamus bahan lokal
  const [book, setBook] = useState<PriceBookEntry[]>(() => readPriceBook());
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState<PriceUnit>('kg');
  const [newCost, setNewCost] = useState('');
  const [coopText, setCoopText] = useState('');
  const [coopMsg, setCoopMsg] = useState('');
  // Ide jenius 8 — ekspor CSV
  const [csvMsg, setCsvMsg] = useState('');
  // Ide gila 1 — kasir suara
  const [transcript, setTranscript] = useState('');
  const [voiceInput, setVoiceInput] = useState('');
  const [voiceMsg, setVoiceMsg] = useState('');
  const [listening, setListening] = useState(false);
  const recRef = useRef<RecognitionLike | null>(null);
  // Ide gila 4 — negosiasi harga
  const [selectedPhone, setSelectedPhone] = useState('');
  const [manualTier, setManualTier] = useState<LoyaltyTier>('Bronze');
  const [negoMsg, setNegoMsg] = useState('');
  // Ide gila 6 — mode tanpa sinyal
  const [recipeText, setRecipeText] = useState('');
  const [localResult, setLocalResult] = useState<LocalRecipeResult | null>(null);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    document.title = 'Ide Fitur • Kasir Pro Gen Z';
    return () => {
      recRef.current?.stop();
    };
  }, []);

  const forecast = useMemo(() => ingredientForecast(transactions, products, now), [transactions, products, now]);
  const pricing = useMemo(() => pricingGuard(products, targetMargin), [products, targetMargin]);
  const fraud = useMemo(() => fraudSignals(transactions, log, now), [transactions, log, now]);
  const busy = useMemo(() => busyHours(transactions, now), [transactions, now]);
  const heat = useMemo(() => basketHeat(transactions, products), [transactions, products]);
  const journal = useMemo(() => journalCsv(transactions, financeEntries, 14, now), [transactions, financeEntries, now]);
  const player = useMemo(
    () => playerCard(transactions, settings.cashier || 'Kasir', ratings, now),
    [transactions, settings.cashier, ratings, now],
  );
  const selectedMember = members.find((member) => member.phone === selectedPhone) ?? null;
  const memberTier: LoyaltyTier = selectedMember ? tierOf(selectedMember.totalSpend) : manualTier;
  const offer = useMemo(
    () => negotiationOffer({ subtotal: totals.subtotal, costTotal: totals.costTotal, tier: memberTier }),
    [totals.subtotal, totals.costTotal, memberTier],
  );
  const trackingUrl = `${window.location.origin}${window.location.pathname}#pelanggan`;
  const qrOn = settings.receiptQrEnabled !== false;
  const proofShifts = history.filter((shift) => shift.drawerPhoto).length;
  const failingPrices = pricing.filter((row) => row.below);

  function persistBook(next: PriceBookEntry[]) {
    setBook(next);
    savePriceBook(next);
  }

  function addBookEntry() {
    const name = newName.trim();
    const cost = Math.max(0, Math.round(Number(newCost.replace(/[^\d]/g, '')) || 0));
    if (!name || cost <= 0) return;
    persistBook(mergePriceBook(book, [{ name, unit: newUnit, unitCost: cost }]));
    setNewName('');
    setNewCost('');
  }

  function changeBookCost(index: number, raw: string) {
    const cost = Math.max(0, Math.round(Number(raw.replace(/[^\d]/g, '')) || 0));
    persistBook(book.map((entry, i) => (i === index ? { ...entry, unitCost: cost } : entry)));
  }

  async function copyPriceBook() {
    const ok = await copyText(priceBookText(book));
    setCoopMsg(ok ? 'Daftar harga disalin. Kirim ke kasir/warung lain lewat chat.' : 'Browser memblokir clipboard. Salin manual dari kotak di bawah.');
  }

  function importPriceBook() {
    const incoming = parsePriceBookText(coopText);
    if (!incoming.length) {
      setCoopMsg('Tidak ada baris yang terbaca. Format: nama|satuan|harga, contoh: susu|liter|19000.');
      return;
    }
    persistBook(mergePriceBook(book, incoming));
    setCoopMsg(`${incoming.length} harga dari warung lain sudah digabung ke kamus Anda.`);
    setCoopText('');
  }

  function applyVoiceOrder(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setTranscript(trimmed);
    if (/(kosongkan|hapus|bersihkan)/i.test(trimmed) && /(keranjang|semua)/i.test(trimmed)) {
      clearCart();
      setVoiceMsg('Keranjang sudah dikosongkan.');
      return;
    }
    const result = parseOrderSpeech(trimmed, products);
    let added = 0;
    result.matches.forEach((match) => {
      const product = products.find((item) => item.id === match.productId);
      if (!product) return;
      for (let index = 0; index < match.qty; index += 1) addItem(product);
      added += match.qty;
    });
    const parts: string[] = [];
    if (result.matches.length) {
      parts.push(`Masuk keranjang: ${result.matches.map((match) => `${match.qty} ${match.name}`).join(', ')}.`);
    }
    if (result.unmatched.length) {
      parts.push(`Belum dikenali: ${result.unmatched.join(', ')}. Coba sebut nama produk lebih lengkap.`);
    }
    if (!added && !result.unmatched.length) parts.push('Tidak ada produk yang cocok. Coba contoh: dua kopi susu.');
    setVoiceMsg(parts.join(' '));
  }

  function startVoice() {
    const Ctor = speechCtor();
    if (!Ctor) {
      setVoiceMsg('Browser ini belum mendukung perintah suara. Pakai kotak teks di bawah.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'id-ID';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const text = event.results[0]?.[0]?.transcript ?? '';
        setVoiceInput(text);
        applyVoiceOrder(text);
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceMsg('Suara tidak terdengar. Coba lagi atau pakai kotak teks.');
      };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setVoiceMsg('');
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceMsg('Mikrofon tidak bisa dimulai. Periksa izin mikrofon browser.');
    }
  }

  function stopVoice() {
    recRef.current?.stop();
    setListening(false);
  }

  function runOfflineRecipe() {
    setLocalError('');
    setLocalResult(null);
    try {
      setLocalResult(estimateRecipeLocal(recipeText, book));
    } catch (error) {
      setLocalError((error as Error).message);
    }
  }

  function applyOffer() {
    if (!offer || offer.offer <= 0) return;
    setDiscountType('amount');
    setDiscountValue(offer.offer);
    setNegoMsg(`Diskon ${rupiah(offer.offer)} dipasang di keranjang. Lanjutkan pembayaran di halaman Kasir.`);
  }

  async function downloadJournal() {
    try {
      const name = `jurnal-harian-${todayKey()}.csv`;
      await downloadDataUrl(`data:text/csv;charset=utf-8,${encodeURIComponent(journal.csv)}`, name);
      setCsvMsg(`${name} diunduh — ${journal.rows.length} hari, siap dibuka di Excel atau Google Sheets.`);
    } catch (error) {
      setCsvMsg((error as Error).message);
    }
  }

  const maxPair = Math.max(1, ...heat.pairs.map((pair) => pair.count));
  const maxHeat = Math.max(1, ...heat.heat.map((item) => item.qty));

  return (
    <div className="page-stack idea-hub">
      <section className="card idea-intro">
        <div className="card-head">
          <div>
            <div className="card-title">Ide Fitur</div>
            <div className="page-sub">
              Kumpulan fitur baru dari ide jenius dan ide gila. Semua jalan di perangkat ini, tetap bisa dipakai
              saat tidak ada internet.
            </div>
          </div>
          <div className="idea-tabs" role="tablist" aria-label="Kelompok ide fitur">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'jenius'}
              className={tab === 'jenius' ? 'active' : ''}
              onClick={() => setTab('jenius')}
            >
              💡 Ide Jenius (7)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'gila'}
              className={tab === 'gila' ? 'active' : ''}
              onClick={() => setTab('gila')}
            >
              🚀 Ide Gila (8)
            </button>
          </div>
        </div>
      </section>

      {tab === 'jenius' && (
        <>
          <IdeaCard no={1} kind="jenius" title="Prediksi Bahan Besok" icon="box">
            <Explain
              what="Sistem menebak berapa bahan yang perlu disiapkan untuk besok. Angkanya diambil dari rata-rata bahan yang terpakai 14 hari terakhir, ditambah cadangan 15%."
              how="Lihat daftar di bawah. Bahan paling atas paling banyak dibutuhkan. Isi resep di menu Produk agar prediksi bahan makin tepat."
            />
            <div className="hint-box">
              Perkiraan untuk <strong>{shortDate(now + 86_400_000)}</strong> • dari {transactions.length} transaksi
            </div>
            <div className="idea-grid-2">
              <div>
                <div className="idea-subtitle">Bahan yang perlu disiapkan</div>
                {forecast.ingredients.length === 0 ? (
                  <div className="empty small">
                    Belum ada bahan resep yang terjual. Simpan resep di produk (tombol HPP), lalu lakukan transaksi.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Bahan</th>
                          <th>Rata-rata/hari</th>
                          <th>Siapkan besok</th>
                        </tr>
                      </thead>
                      <tbody>
                        {forecast.ingredients.map((item) => (
                          <tr key={`${item.name}-${item.unit}`}>
                            <td>{item.name}</td>
                            <td className="mono">
                              {item.average} {item.unit}
                            </td>
                            <td className="mono">
                              <strong>
                                {item.forecast} {item.unit}
                              </strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div>
                <div className="idea-subtitle">Produk yang cepat habis</div>
                {forecast.products.length === 0 ? (
                  <div className="empty small">Belum ada penjualan dalam 14 hari terakhir.</div>
                ) : (
                  <div className="idea-list">
                    {forecast.products.map((item) => (
                      <div className="idea-row" key={item.id}>
                        <span className="idea-emoji">{item.emoji}</span>
                        <div className="idea-row-main">
                          <strong>{item.name}</strong>
                          <span className="muted">
                            Sisa {item.stock} • terjual {item.average.toFixed(1)}/hari
                          </span>
                        </div>
                        <span className={`badge ${item.daysLeft <= 1 ? 'badge-red' : item.daysLeft <= 3 ? 'badge-amber' : 'badge-gray'}`}>
                          {item.daysLeft <= 1
                            ? 'Habis besok'
                            : `± ${Math.floor(item.daysLeft)} hari lagi`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </IdeaCard>

          <IdeaCard no={2} kind="jenius" title="Batas Harga Modal Otomatis" icon="shield">
            <Explain
              what="Sistem menghitung harga jual terendah yang masih memberi untung sesuai target margin. Harga di bawah batas ditandai supaya tidak rugi tanpa sadar."
              how="Geser target margin, lalu lihat produk berlabel Naikkan. Harga modal diambil dari resep HPP bila ada, atau dari kolom modal produk."
            />
            <div className="idea-toolbar">
              <label className="field idea-inline-field">
                <span>Target margin: {targetMargin}%</span>
                <input
                  type="range"
                  min={10}
                  max={80}
                  step={5}
                  value={targetMargin}
                  onChange={(event) => setTargetMargin(Number(event.target.value))}
                />
              </label>
              <span className={`badge ${failingPrices.length ? 'badge-amber' : 'badge-green'}`}>
                {failingPrices.length ? `${failingPrices.length} produk perlu naik harga` : 'Semua harga aman'}
              </span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Produk</th>
                    <th>Modal</th>
                    <th>Harga jual</th>
                    <th>Margin</th>
                    <th>Harga minimum</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pricing.slice(0, 12).map((row) => (
                    <tr key={row.id}>
                      <td>
                        {row.emoji} {row.name}
                        {row.hasRecipe ? <span className="badge badge-blue idea-tiny-badge">resep</span> : null}
                      </td>
                      <td className="mono">{rupiah(row.hpp)}</td>
                      <td className="mono">{rupiah(row.price)}</td>
                      <td className={`mono ${row.margin < 0 ? 'text-amber' : ''}`}>{row.margin}%</td>
                      <td className="mono">{rupiah(row.minPrice)}</td>
                      <td>
                        <span className={`badge ${row.below ? 'badge-amber' : 'badge-green'}`}>
                          {row.below ? `Naikkan ${rupiah(row.minPrice - row.price)}` : 'Aman'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </IdeaCard>

          <IdeaCard no={3} kind="jenius" title="Tutup Kasir dengan Foto Laci" icon="camera">
            <Explain
              what="Kasir memotret uang di laci sebelum menghitung. Foto tersimpan bersama rekap shift sebagai bukti bila ada selisih uang."
              how="Tekan tombol di bawah, isi jumlah uang seperti biasa, lalu ambil foto laci di bagian Hitung ulang uang tunai. Foto tampil di Riwayat Shift."
            />
            <div className="idea-row">
              <div className="idea-row-main">
                <strong>{proofShifts} shift punya foto laci</strong>
                <span className="muted">Dari {history.length} shift tersimpan di perangkat ini.</span>
              </div>
              <button type="button" className="btn btn-primary" onClick={onOpenCloseShift}>
                <Icon name="camera" size={16} /> Buka Tutup Kasir
              </button>
            </div>
          </IdeaCard>

          <IdeaCard no={4} kind="jenius" title="Deteksi Kecurangan Halus" icon="activity">
            <Explain
              what="Sistem membaca transaksi dan log aktivitas, lalu menandai hal yang tidak wajar. Contohnya diskon sangat besar, hapus data berulang, atau piutang besar."
              how="Periksa daftar tanda di bawah secara berkala. Tanda ini bukan tuduhan, hanya pengingat untuk dicek pemilik."
            />
            {fraud.length === 0 ? (
              <div className="alert alert-success">
                <Icon name="check" size={16} /> Tidak ada pola mencurigakan dari data saat ini.
              </div>
            ) : (
              <div className="idea-list">
                {fraud.map((signal) => (
                  <div className={`idea-signal ${signal.tone}`} key={signal.id}>
                    <span className="idea-signal-icon">
                      <Icon name={signal.tone === 'warn' ? 'alert' : 'info'} size={16} />
                    </span>
                    <div>
                      <strong>{signal.title}</strong>
                      <span>{signal.detail}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </IdeaCard>

          <IdeaCard no={6} kind="jenius" title="Kamus Bahan Lokal" icon="book">
            <Explain
              what="Kamus berisi perkiraan harga bahan pokok, disimpan di perangkat. Kamus ini membuat deteksi resep tetap jalan tanpa internet dan tanpa kunci AI."
              how="Ubah harga di kolom Harga sesuai harga beli toko Anda. Tambah bahan baru di baris paling bawah. Kamus dipakai di Kalkulator HPP dan Ide Gila nomor 6."
            />
            <div className="idea-toolbar">
              <span className="badge badge-blue">{book.length} bahan</span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  resetPriceBook();
                  setBook(readPriceBook());
                }}
              >
                <Icon name="refresh" size={14} /> Kembalikan harga bawaan
              </button>
            </div>
            <div className="pricebook-list">
              <table className="table">
                <thead>
                  <tr>
                    <th>Bahan</th>
                    <th>Satuan</th>
                    <th>Harga (Rp)</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {book.map((entry, index) => (
                    <tr key={`${entry.name}-${entry.unit}`}>
                      <td>{entry.name}</td>
                      <td>{entry.unit}</td>
                      <td>
                        <input
                          className="idea-input mono"
                          inputMode="numeric"
                          value={entry.unitCost}
                          aria-label={`Harga ${entry.name}`}
                          onChange={(event) => changeBookCost(index, event.target.value)}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Hapus ${entry.name}`}
                          onClick={() => persistBook(book.filter((_, i) => i !== index))}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="idea-add-row">
              <input
                className="idea-input"
                placeholder="Nama bahan baru"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
              <select className="idea-input" value={newUnit} onChange={(event) => setNewUnit(event.target.value as PriceUnit)}>
                {UNIT_OPTIONS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
              <input
                className="idea-input"
                inputMode="numeric"
                placeholder="Harga per satuan"
                value={newCost}
                onChange={(event) => setNewCost(event.target.value)}
              />
              <button type="button" className="btn btn-soft" onClick={addBookEntry} disabled={!newName.trim() || !newCost}>
                <Icon name="plus" size={14} /> Tambah
              </button>
            </div>
          </IdeaCard>

          <IdeaCard no={7} kind="jenius" title="Struk Pintar dengan QR" icon="qr">
            <Explain
              what="Setiap struk bisa memuat QR yang membuka layar pelacakan pesanan. Pelanggan bisa melihat status pesanan dan langsung memberi ulasan."
              how="Biarkan sakelar menyala, lalu cetak struk seperti biasa. QR muncul di bagian bawah struk. Pelanggan cukup memindai QR dengan kamera HP."
            />
            <div className="idea-grid-2">
              <div>
                <div className="idea-toolbar">
                  <label className="idea-switch">
                    <input
                      type="checkbox"
                      checked={qrOn}
                      onChange={(event) => updateSettings({ receiptQrEnabled: event.target.checked })}
                    />
                    <span>Tampilkan QR pelacakan di struk</span>
                  </label>
                  <span className={`badge ${qrOn ? 'badge-green' : 'badge-gray'}`}>{qrOn ? 'Aktif' : 'Mati'}</span>
                </div>
                <div className="hint-box">
                  QR mengarah ke layar pelanggan: <span className="mono">{trackingUrl}</span>
                </div>
                <p className="field-note">
                  Pelanggan melihat rincian pesanan, status pembayaran, lalu menilai pelayanan 1–5 bintang.
                </p>
              </div>
              <div className="idea-qr-preview">
                <QrImage value={trackingUrl} size={150} />
                <span className="field-note">Contoh QR di struk</span>
              </div>
            </div>
          </IdeaCard>

          <IdeaCard no={8} kind="jenius" title="Ekspor Jurnal Harian (CSV)" icon="download">
            <Explain
              what="Merangkum omzet, laba, pemasukan, dan pengeluaran tiap hari ke satu file tabel. File ini bisa dibuka di Excel atau Google Sheets."
              how="Tekan Unduh CSV. File berisi 14 hari terakhir dan otomatis masuk folder Unduhan. Serahkan ke pembukuan atau simpan sebagai arsip."
            />
            <div className="idea-stat-row">
              <div>
                <span>Hari</span>
                <strong>{journal.rows.length}</strong>
              </div>
              <div>
                <span>Total omzet</span>
                <strong>{rupiah(journal.rows.reduce((sum, row) => sum + row.revenue, 0))}</strong>
              </div>
              <div>
                <span>Total laba bersih</span>
                <strong>{rupiah(journal.rows.reduce((sum, row) => sum + row.profit + row.income - row.expense, 0))}</strong>
              </div>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => void downloadJournal()}>
              <Icon name="download" size={16} /> Unduh CSV
            </button>
            {csvMsg && <div className="hint-box">{csvMsg}</div>}
          </IdeaCard>
        </>
      )}

      {tab === 'gila' && (
        <>
          <IdeaCard no={1} kind="gila" title="Kasir Suara" icon="mic">
            <Explain
              what="Kasir bisa menyebut pesanan dengan suara, lalu sistem memasukkannya ke keranjang. Contoh: “dua kopi susu dan satu roti bakar”."
              how="Tekan Mulai Bicara lalu ucapkan pesanan. Bila mikrofon tidak tersedia, tulis kalimat yang sama di kotak teks lalu tekan Proses."
            />
            <div className="voice-box">
              <div className="idea-toolbar">
                {listening ? (
                  <button type="button" className="btn btn-primary" onClick={stopVoice}>
                    <Icon name="mic" size={16} /> Sedang mendengar… tekan untuk berhenti
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={startVoice}>
                    <Icon name="mic" size={16} /> Mulai Bicara
                  </button>
                )}
                <span className="field-note">{cart.length} item di keranjang saat ini</span>
              </div>
              <div className="idea-add-row">
                <input
                  className="idea-input idea-grow"
                  placeholder="Contoh: dua kopi susu dan satu roti bakar"
                  value={voiceInput}
                  onChange={(event) => setVoiceInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') applyVoiceOrder(voiceInput);
                  }}
                />
                <button type="button" className="btn btn-soft" onClick={() => applyVoiceOrder(voiceInput)} disabled={!voiceInput.trim()}>
                  Proses
                </button>
              </div>
              {transcript && <div className="hint-box">Terdengar: “{transcript}”</div>}
              {voiceMsg && <div className="alert alert-info">{voiceMsg}</div>}
              <p className="field-note">
                Coba juga: “kosongkan keranjang”. Perintah suara memakai pengenalan suara bawaan browser (Chrome/Edge
                terbaru) dan butuh izin mikrofon.
              </p>
            </div>
          </IdeaCard>

          <IdeaCard no={2} kind="gila" title="Prediksi Jam Ramai" icon="clock">
            <Explain
              what="Sistem melihat jam berapa transaksi paling banyak dalam 30 hari terakhir. Dari situ diketahui jam sibuk dan berapa orang staf yang perlu disiapkan."
              how="Lihat jam dengan batang paling panjang. Siapkan staf dan bahan sebelum jam tersebut. Angka hari ini memakai data hari yang sama di minggu-minggu sebelumnya."
            />
            <div className="idea-stat-row">
              <div>
                <span>Jam ramai {busy.weekdayName}</span>
                <strong>{busy.weekdayPeak ? `${String(busy.weekdayPeak.hour).padStart(2, '0')}:00` : '—'}</strong>
              </div>
              <div>
                <span>Jam ramai umum</span>
                <strong>{busy.peak ? `${String(busy.peak.hour).padStart(2, '0')}:00` : '—'}</strong>
              </div>
              <div>
                <span>Staf disarankan</span>
                <strong>{busy.staffNeeded} orang</strong>
              </div>
            </div>
            <div className="idea-bars" aria-label="Grafik transaksi per jam">
              {busy.hours
                .filter((entry) => entry.hour >= 6 && entry.hour <= 23)
                .map((entry) => {
                  const max = Math.max(1, ...busy.hours.map((item) => item.count));
                  const isPeak = (busy.weekdayPeak ?? busy.peak)?.hour === entry.hour;
                  return (
                    <div className="idea-bar-col" key={entry.hour}>
                      <div className="idea-bar-track" title={`${entry.count} transaksi • ${rupiah(entry.revenue)}`}>
                        <div
                          className={`idea-bar-fill ${isPeak ? 'peak' : ''}`}
                          style={{ height: `${entry.count ? Math.max(6, (entry.count / max) * 100) : 2}%` }}
                        />
                      </div>
                      <span className="idea-bar-label">{String(entry.hour).padStart(2, '0')}</span>
                    </div>
                  );
                })}
            </div>
            {busy.total === 0 && <div className="hint-box">Belum ada transaksi. Grafik akan terisi setelah transaksi tercatat.</div>}
            <p className="field-note">
              {busy.weekdayPeak
                ? `Pada hari ${busy.weekdayName}, puncak transaksi ada di jam ${String(busy.weekdayPeak.hour).padStart(2, '0')}:00 (${busy.weekdayPeak.count} transaksi).`
                : 'Data hari yang sama belum cukup. Saran memakai jam ramai umum.'}
            </p>
          </IdeaCard>

          <IdeaCard no={3} kind="gila" title="Kasir Cermin" icon="star">
            <Explain
              what="Layar pelanggan punya maskot yang bereaksi setiap kali kasir memindai item. Pelanggan jadi terhibur dan bisa melihat isi keranjangnya langsung."
              how="Tekan Buka Layar Pelanggan, lalu tampilkan layar itu di monitor kedua atau HP pelanggan. Setiap item baru membuat maskot melompat gembira."
            />
            <div className="mirror-preview">
              <Mascot mood="happy" size={96} animated={settings.animationsEnabled} />
              <div>
                <strong>“Yeay, pesananmu bertambah!”</strong>
                <p className="field-note">
                  Maskot berganti ekspresi saat item masuk dan saat pembayaran diterima. Semua data mengikuti kasir
                  secara langsung.
                </p>
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => window.open(`${window.location.origin}${window.location.pathname}#pelanggan`, 'kasir-cermin')}
                >
                  <Icon name="eye" size={16} /> Buka Layar Pelanggan
                </button>
              </div>
            </div>
          </IdeaCard>

          <IdeaCard no={4} kind="gila" title="AI Negosiasi Harga" icon="wallet">
            <Explain
              what="Sistem menyarankan besar diskon yang aman untuk menutup penjualan. Diskon tidak boleh membuat laba turun di bawah 15% dan dibatasi jatah tier member."
              how="Pilih member atau tier, lihat saran diskon, lalu tekan Pasang Diskon. Diskon langsung masuk ke keranjang Kasir. Isi keranjang dulu agar bisa dihitung."
            />
            <div className="idea-toolbar">
              <label className="field idea-inline-field">
                <span>Member</span>
                <select value={selectedPhone} onChange={(event) => setSelectedPhone(event.target.value)}>
                  <option value="">— Tanpa member —</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.phone}>
                      {member.name} • {member.phone}
                    </option>
                  ))}
                </select>
              </label>
              {!selectedMember && (
                <label className="field idea-inline-field">
                  <span>Tier</span>
                  <select value={manualTier} onChange={(event) => setManualTier(event.target.value as LoyaltyTier)}>
                    {TIERS.map((tier) => (
                      <option key={tier} value={tier}>
                        {tier}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <span className="badge badge-blue">Tier aktif: {memberTier}</span>
            </div>
            {!offer ? (
              <div className="hint-box">Keranjang masih kosong. Tambahkan produk di halaman Kasir (atau lewat Kasir Suara), lalu kembali ke sini.</div>
            ) : (
              <>
                <div className="idea-stat-row">
                  <div>
                    <span>Nilai keranjang</span>
                    <strong>{rupiah(totals.subtotal)}</strong>
                  </div>
                  <div>
                    <span>Saran diskon</span>
                    <strong className="text-green">{rupiah(offer.offer)}</strong>
                  </div>
                  <div>
                    <span>Harga setelah diskon</span>
                    <strong>{rupiah(offer.price)}</strong>
                  </div>
                  <div>
                    <span>Laba tetap</span>
                    <strong>{rupiah(offer.profit)}</strong>
                  </div>
                </div>
                <p className="field-note">
                  Batas aman diskon {rupiah(offer.safeMax)} (laba minimal 15%). Jatah tier {memberTier}{' '}
                  {Math.round(offer.allowance * 100)}% dari nilai keranjang. Margin setelah diskon {offer.margin}%.
                </p>
                <textarea
                  className="idea-note"
                  readOnly
                  rows={2}
                  value={`Penawaran untuk pelanggan: potongan ${rupiah(offer.offer)}, jadi cukup bayar ${rupiah(offer.price)}.`}
                  aria-label="Kalimat penawaran"
                />
                <div className="idea-toolbar">
                  <button type="button" className="btn btn-primary" onClick={applyOffer} disabled={offer.offer <= 0}>
                    <Icon name="check" size={16} /> Pasang Diskon {rupiah(offer.offer)}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={async () => {
                      const ok = await copyText(
                        `Penawaran untuk pelanggan: potongan ${rupiah(offer.offer)}, jadi cukup bayar ${rupiah(offer.price)}.`,
                      );
                      setNegoMsg(ok ? 'Kalimat penawaran disalin.' : 'Clipboard diblokir browser.');
                    }}
                  >
                    <Icon name="copy" size={15} /> Salin kalimat
                  </button>
                </div>
                {negoMsg && <div className="alert alert-info">{negoMsg}</div>}
              </>
            )}
          </IdeaCard>

          <IdeaCard no={5} kind="gila" title="Peta Panas Toko" icon="chart">
            <Explain
              what="Peta ini menunjukkan produk yang paling sering dibeli dan pasangan produk yang sering dibeli bersamaan. Bisa dipakai untuk menata rak dan membuat paket."
              how="Tempatkan produk berbatang panjang di dekat kasir atau di rak depan. Pasangan yang sering muncul cocok dijadikan bundling atau promo."
            />
            {!heat.hasData ? (
              <div className="empty small">Belum ada transaksi untuk dihitung.</div>
            ) : (
              <div className="idea-grid-2">
                <div>
                  <div className="idea-subtitle">Produk paling laku</div>
                  <div className="idea-list">
                    {heat.heat.map((item) => (
                      <div className="idea-heat-row" key={item.id}>
                        <span className="idea-emoji">{item.emoji}</span>
                        <div className="idea-row-main">
                          <div className="idea-heat-head">
                            <strong>{item.name}</strong>
                            <span className="muted">{item.qty} terjual</span>
                          </div>
                          <div className="idea-bar-track idea-bar-wide">
                            <div className="idea-bar-fill" style={{ width: `${(item.qty / maxHeat) * 100}%` }} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="idea-subtitle">Sering dibeli bersama</div>
                  {heat.pairs.length === 0 ? (
                    <div className="empty small">Belum ada transaksi dengan lebih dari satu produk.</div>
                  ) : (
                    <div className="idea-list">
                      {heat.pairs.map((pair) => (
                        <div className="idea-bar-row" key={pair.key}>
                          <div className="idea-heat-head">
                            <strong>
                              {pair.a} + {pair.b}
                            </strong>
                            <span className="badge badge-blue">{pair.count}×</span>
                          </div>
                          <div className="idea-bar-track idea-bar-wide">
                            <div className="idea-bar-fill warm" style={{ width: `${(pair.count / maxPair) * 100}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </IdeaCard>

          <IdeaCard no={6} kind="gila" title="Mode Warung Tanpa Sinyal" icon="scan">
            <Explain
              what="Deteksi bahan resep tetap jalan walau internet mati. Sistem membaca jumlah dan nama bahan, lalu mencari harganya di Kamus Bahan Lokal."
              how="Tulis resep seperti “200 g nasi, 1 butir telur, 50 g ayam”, lalu tekan Deteksi Offline. Bahan yang belum ada di kamus ditandai agar harganya diisi sendiri."
            />
            <div className="hpp-freeform">
              <label className="field">
                <span>Tulis resep bebas</span>
                <textarea
                  rows={3}
                  value={recipeText}
                  onChange={(event) => setRecipeText(event.target.value)}
                  placeholder="Contoh: 200 g nasi, 1 butir telur, 50 g ayam, 10 g bumbu"
                  maxLength={1000}
                  aria-label="Resep bebas offline"
                />
              </label>
              <button type="button" className="btn btn-soft" onClick={runOfflineRecipe} disabled={!recipeText.trim()}>
                <Icon name="scan" size={15} /> Deteksi Offline
              </button>
            </div>
            {localError && <div className="alert alert-danger">{localError}</div>}
            {localResult && (
              <>
                <div className="hint-box">{localResult.note}</div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Bahan</th>
                        <th>Jumlah</th>
                        <th>Harga satuan</th>
                        <th>Harga bahan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {localResult.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            {item.name}
                            {item.estimated ? <span className="badge badge-amber idea-tiny-badge">isi harga</span> : null}
                          </td>
                          <td className="mono">
                            {item.qty} {item.unit}
                          </td>
                          <td className="mono">{item.unitCost ? rupiah(item.unitCost) : '—'}</td>
                          <td className="mono">{rupiah(item.qty * item.unitCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="field-note">
                  Total perkiraan: <strong>{rupiah(localResult.items.reduce((sum, item) => sum + item.qty * item.unitCost, 0))}</strong>.
                  Kalkulator HPP juga otomatis memakai kamus ini bila internet dan AI tidak tersedia.
                </p>
              </>
            )}
          </IdeaCard>

          <IdeaCard no={7} kind="gila" title="Koperasi Kasir (Berbagi Harga)" icon="copy">
            <Explain
              what="Kasir bisa berbagi daftar harga bahan dengan warung lain. Caranya salin teks daftar harga, kirim lewat chat, lalu warung lain menempel dan mengimpornya."
              how="Tekan Salin Daftar Harga, kirim teksnya ke teman. Untuk menerima harga dari teman, tempel teksnya di kotak lalu tekan Impor."
            />
            <div className="idea-toolbar">
              <button type="button" className="btn btn-soft" onClick={() => void copyPriceBook()}>
                <Icon name="copy" size={15} /> Salin Daftar Harga
              </button>
              <span className="field-note">{book.length} bahan di kamus Anda</span>
            </div>
            <textarea
              className="idea-note mono"
              rows={4}
              readOnly
              value={priceBookText(book)}
              aria-label="Daftar harga untuk dibagikan"
            />
            <label className="field">
              <span>Tempel daftar harga dari warung lain</span>
              <textarea
                className="idea-note mono"
                rows={3}
                value={coopText}
                onChange={(event) => setCoopText(event.target.value)}
                placeholder={'Contoh:\nsusu|liter|19000\ntelur|pcs|2700'}
              />
            </label>
            <button type="button" className="btn btn-primary" onClick={importPriceBook} disabled={!coopText.trim()}>
              <Icon name="download" size={15} /> Impor & Gabung Harga
            </button>
            {coopMsg && <div className="alert alert-info">{coopMsg}</div>}
            <p className="field-note">
              Format satu baris: <span className="mono">nama|satuan|harga</span>. Satuan yang dikenal: kg, liter, pcs.
            </p>
          </IdeaCard>

          <IdeaCard no={8} kind="gila" title="Kartu Pemain Kasir" icon="star">
            <Explain
              what="Kasir mendapat poin dari transaksi nyata, lalu naik level dan mengumpulkan lencana. Ada juga papan peringkat kasir di perangkat ini."
              how="Lihat level dan lencana Anda di kartu. Papan peringkat membandingkan semua kasir yang tercatat di transaksi. Poin berasal dari jumlah transaksi dan omzet."
            />
            <div className="player-card">
              <div className="player-head">
                <div className="player-avatar">{player.cashier.charAt(0).toUpperCase()}</div>
                <div>
                  <strong>{player.cashier}</strong>
                  <span className="player-level">{player.level} • {player.points} poin</span>
                </div>
                <span className="badge badge-amber">Level {player.levelIndex + 1}</span>
              </div>
              <div className="idea-bar-track idea-bar-wide">
                <div className="idea-bar-fill warm" style={{ width: `${player.progress}%` }} />
              </div>
              <p className="field-note">
                {player.nextAt === null
                  ? 'Sudah di level tertinggi. Pertahankan!'
                  : `${player.nextAt - player.points} poin lagi menuju level berikutnya (${player.nextAt} poin).`}{' '}
                {player.transactions} transaksi • omzet {rupiah(player.revenue)}.
              </p>
              <div className="idea-badges">
                {player.badges.map((badge) => (
                  <span className="idea-badge" key={badge.label}>
                    <span>{badge.icon}</span> {badge.label}
                  </span>
                ))}
              </div>
            </div>
            <div className="idea-subtitle">Papan peringkat kasir</div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Kasir</th>
                    <th>Transaksi</th>
                    <th>Omzet</th>
                    <th>Poin</th>
                  </tr>
                </thead>
                <tbody>
                  {player.board.map((entry, index) => (
                    <tr key={entry.cashier} className={entry.cashier === player.cashier ? 'idea-me' : ''}>
                      <td>{index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : index + 1}</td>
                      <td>{entry.cashier}</td>
                      <td className="mono">{entry.count}</td>
                      <td className="mono">{rupiah(entry.revenue)}</td>
                      <td className="mono">
                        <strong>{entry.points}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </IdeaCard>
        </>
      )}
    </div>
  );
}
