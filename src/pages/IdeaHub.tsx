import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { useActivityLog } from '../lib/activityLog';
import { useShiftState } from '../lib/shift';
import { useNow } from '../lib/storage';
import { rupiah } from '../lib/format';
import { Icon, type IconName } from '../components/Icons';
import { Mascot } from '../components/Mascot';
import {
  basketHeat,
  busyHours,
  fraudSignals,
  ingredientForecast,
  parseOrderSpeech,
  shortDate,
} from '../lib/ideaInsights';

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

export function IdeaHubPage({ onOpenCloseShift }: { onOpenCloseShift: () => void }) {
  const { transactions, products, settings, cart, addItem, clearCart } = useStore();
  const log = useActivityLog();
  const { history } = useShiftState();
  const now = useNow(60000);
  const [tab, setTab] = useState<'jenius' | 'gila'>('jenius');

  // Ide gila 1 — kasir suara
  const [transcript, setTranscript] = useState('');
  const [voiceInput, setVoiceInput] = useState('');
  const [voiceMsg, setVoiceMsg] = useState('');
  const [listening, setListening] = useState(false);
  const recRef = useRef<RecognitionLike | null>(null);

  useEffect(() => {
    document.title = 'Ide Fitur • Kasir Pro Gen Z';
    return () => {
      recRef.current?.stop();
    };
  }, []);

  const forecast = useMemo(() => ingredientForecast(transactions, products, now), [transactions, products, now]);
  const fraud = useMemo(() => fraudSignals(transactions, log, now), [transactions, log, now]);
  const busy = useMemo(() => busyHours(transactions, now), [transactions, now]);
  const heat = useMemo(() => basketHeat(transactions, products), [transactions, products]);
  const proofShifts = history.filter((shift) => shift.drawerPhoto).length;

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
              💡 Ide Jenius (3)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'gila'}
              className={tab === 'gila' ? 'active' : ''}
              onClick={() => setTab('gila')}
            >
              🚀 Ide Gila (4)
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
        </>
      )}
    </div>
  );
}
