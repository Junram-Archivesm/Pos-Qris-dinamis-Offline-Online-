import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { readMirror, subscribeMirror } from '../lib/mirror';
import type { MirrorSnapshot } from '../types';
import { rupiah } from '../lib/format';
import { Icon } from '../components/Icons';
import { RatingStars } from '../components/RatingStars';
import { QrImage } from '../components/QrImage';
import { Mascot } from '../components/Mascot';
import { isGiveawayUrl, normalizeGiveawayUrl, shortGiveawayUrl } from '../lib/giveaway';
import { useThemeColors } from '../lib/theme';
import { ORDER_STATUS_LABEL, ORDER_TYPE_LABEL } from '../lib/orders';
import { paymentLabel } from '../lib/payment';

const STAR_LABEL = ['', 'Sangat buruk', 'Kurang baik', 'Cukup', 'Baik', 'Sangat baik'];

export function CustomerMirror() {
  const { settings, ratings, addRating, feedbacks, addFeedback } = useStore();
  useThemeColors(settings);
  const [snapshot, setSnapshot] = useState<MirrorSnapshot | null>(() => readMirror());
  const [stars, setStars] = useState(0);
  const [sent, setSent] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [giveOpen, setGiveOpen] = useState(false);
  // Kasir cermin: maskot bereaksi setiap kali jumlah item bertambah.
  const [cheer, setCheer] = useState(0);
  const lastCount = useRef(0);

  useEffect(() => subscribeMirror((next) => setSnapshot(next)), []);

  useEffect(() => {
    const count = snapshot?.itemCount ?? 0;
    if (count > lastCount.current) setCheer((value) => value + 1);
    lastCount.current = count;
  }, [snapshot?.itemCount]);

  useEffect(() => {
    document.title = `${snapshot?.storeName || settings.name} — Pesanan Anda`;
    return () => {
      document.title = 'Kasir Pro Gen Z — Point of Sale';
    };
  }, [snapshot?.storeName, settings.name]);

  useEffect(() => {
    setStars(0);
    setSent(false);
    setSkipped(false);
    setFeedbackText('');
    setFeedbackSent(false);
    setGiveOpen(false);
  }, [snapshot?.orderNo, snapshot?.status]);

  const storeName = snapshot?.storeName || settings.name;
  const items = snapshot?.items ?? [];
  const paid = snapshot?.status === 'paid';
  const orderNo = paid ? snapshot?.orderNo : undefined;
  const savedRating = orderNo ? ratings.find((item) => item.orderNo === orderNo) : undefined;
  const savedFeedback = orderNo ? feedbacks.find((item) => item.orderNo === orderNo) : undefined;
  const ratedStars = savedRating?.stars ?? (sent ? stars : 0);
  const waiting = !snapshot || (items.length === 0 && !paid);
  const giveawayClaimUrl =
    settings.giveawayMirrorOpen && isGiveawayUrl(settings.giveawayUrl)
      ? normalizeGiveawayUrl(settings.giveawayUrl)
      : '';

  function submitFeedback() {
    if (!orderNo || !feedbackText.trim()) return;
    addFeedback({ orderNo, text: feedbackText.trim() });
    setFeedbackSent(true);
  }

  function submitRating() {
    if (!orderNo || stars < 1) return;
    addRating({ orderNo, stars });
    setSent(true);
  }

  return (
    <div className="mirror-page">
      <header className="mirror-head">
        <div className="mirror-brand">
          <div className="mirror-mark">{storeName.charAt(0).toUpperCase()}</div>
          <div>
            <div className="mirror-store">{storeName}</div>
            <div className="mirror-sub">Layar pelanggan • transparan &amp; real-time</div>
          </div>
        </div>
        <span className="mirror-live">
          <span className="live-dot" /> LIVE
        </span>
      </header>

      <main className="mirror-stage">
        {waiting ? (
          <section className="mirror-card mirror-waiting">
            <div className="mirror-waiting-icon">
              <Icon name="receipt" size={28} />
            </div>
            <h2>Menunggu pesanan</h2>
            <p>Begitu kasir menambahkan produk, daftar pesanan dan total pembayaran muncul di sini secara langsung.</p>
          </section>
        ) : (
          <section className="mirror-card">
            <div className={`mirror-cheer${paid ? ' paid' : ''}`} key={`${cheer}-${paid ? 'paid' : 'cart'}`}>
              <Mascot mood={paid ? 'happy' : 'confident'} size={64} animated={settings.animationsEnabled} />
              <div className="mirror-cheer-bubble">
                {paid
                  ? 'Yeay, pembayaran diterima! Terima kasih 🎉'
                  : `Yeay! ${snapshot?.itemCount ?? 0} item sudah masuk keranjang.`}
              </div>
            </div>
            <div className="mirror-card-head">
              <div>
                <div className={`mirror-status ${paid ? 'paid' : ''}`}>
                  {paid ? <Icon name="check" size={13} /> : <Icon name="clock" size={13} />}
                  {paid
                    ? 'Pembayaran diterima'
                    : snapshot?.status === 'payment'
                      ? snapshot?.qrisPayload
                        ? 'Menunggu pembayaran QRIS'
                        : snapshot?.method === 'transfer'
                          ? 'Menunggu pembayaran transfer'
                          : 'Menunggu pembayaran'
                      : 'Pesanan Anda'}
                </div>
                <h2>{paid ? 'Terima kasih!' : 'Rincian pesanan'}</h2>
                <p className="mirror-meta">
                  {snapshot?.customer ? `Pelanggan: ${snapshot.customer}` : 'Pelanggan umum'}
                  {snapshot?.orderNo ? ` • ${snapshot.orderNo}` : ''}
                </p>
                {(snapshot?.orderType || snapshot?.queueNo || snapshot?.tableNo) && (
                  <div className="order-tags mirror-order-tags">
                    {snapshot?.orderType && (
                      <span className="badge badge-gray">{ORDER_TYPE_LABEL[snapshot.orderType]}</span>
                    )}
                    {snapshot?.queueNo && (
                      <span className="badge badge-blue mono">Antrean {snapshot.queueNo}</span>
                    )}
                    {snapshot?.tableNo && (
                      <span className="badge badge-gray">Meja {snapshot.tableNo}</span>
                    )}
                    {paid && snapshot?.orderStatus && (
                      <span className="badge badge-gray">{ORDER_STATUS_LABEL[snapshot.orderStatus]}</span>
                    )}
                  </div>
                )}
              </div>
              <div className="mirror-count">
                {snapshot?.itemCount ?? 0}
                <span>item</span>
              </div>
            </div>

            <ul className="mirror-items">
              {items.map((item, index) => (
                <li key={`${item.name}-${index}`}>
                  <span className="mirror-emoji">
                    {item.image ? <img src={item.image} alt="" /> : item.emoji}
                  </span>
                  <div className="mirror-item-main">
                    <strong>{item.name}</strong>
                    <span>
                      {item.qty} × {rupiah(item.price)}
                    </span>
                    {item.bundle?.length ? (
                      <div className="mirror-bundle">
                        <span className="mirror-bundle-label">Isi paket</span>
                        <ul>
                          {item.bundle.map((part, partIndex) => (
                            <li key={`${part.name}-${partIndex}`}>
                              <span className="mirror-bundle-qty">{part.qty}×</span> {part.name}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                  <strong className="mirror-item-total">{rupiah(item.qty * item.price)}</strong>
                </li>
              ))}
            </ul>

            <div className="mirror-totals">
              <div>
                <span>Subtotal</span>
                <strong>{rupiah(snapshot?.subtotal ?? 0)}</strong>
              </div>
              {(snapshot?.discount ?? 0) > 0 && (
                <div>
                  <span>Diskon</span>
                  <strong className="text-green">-{rupiah(snapshot?.discount ?? 0)}</strong>
                </div>
              )}
              {(snapshot?.tax ?? 0) > 0 && (
                <div>
                  <span>Pajak ({snapshot?.taxPercent ?? 0}%)</span>
                  <strong>{rupiah(snapshot?.tax ?? 0)}</strong>
                </div>
              )}
              {(snapshot?.tip ?? 0) > 0 && (
                <div>
                  <span>Tip kasir</span>
                  <strong>{rupiah(snapshot?.tip ?? 0)}</strong>
                </div>
              )}
              <div className="mirror-total">
                <span>{paid ? 'Total dibayar' : 'Jumlah harus dibayar'}</span>
                <strong>{rupiah(snapshot?.total ?? 0)}</strong>
              </div>
            </div>

            {paid && (
              <div className="mirror-paid-rows">
                <div>
                  <span>Metode</span>
                  <strong>{paymentLabel(snapshot?.method ?? 'cash')}</strong>
                </div>
                {snapshot?.method === 'cash' && (
                  <>
                    <div>
                      <span>Uang diterima</span>
                      <strong>{rupiah(snapshot?.paid ?? 0)}</strong>
                    </div>
                    <div>
                      <span>Kembalian</span>
                      <strong className="text-green">{rupiah(snapshot?.change ?? 0)}</strong>
                    </div>
                  </>
                )}
              </div>
            )}

            {!paid && snapshot?.qrisPayload && (
              <div className="mirror-qris">
                <div className="mirror-qris-qr">
                  <QrImage value={snapshot.qrisPayload} size={206} />
                </div>
                <div className="mirror-qris-info">
                  <strong>Scan QRIS untuk membayar</strong>
                  <span className="mirror-qris-amount">{rupiah(snapshot.qrisAmount ?? snapshot.total)}</span>
                  <span>Buka aplikasi bank atau e-wallet apa pun, lalu pindai kode QR di samping.</span>
                  <span className="mirror-qris-note">
                    Nominal sudah terkunci di QR
                    {snapshot.qrisAmount !== undefined && snapshot.qrisAmount < snapshot.total
                      ? ` untuk bagian QRIS, dari total tagihan ${rupiah(snapshot.total)}`
                      : ''}{' '}
                    • {storeName}
                  </span>
                </div>
              </div>
            )}

            {!paid && snapshot?.method === 'transfer' && snapshot.transfer && (
              <div className="mirror-transfer">
                <div className="mirror-transfer-head">
                  <Icon name="wallet" size={16} />
                  <strong>Transfer bank</strong>
                  <span className="badge badge-transfer">Nominal terkunci</span>
                </div>
                <div className="mirror-transfer-amount">{rupiah(snapshot.total)}</div>
                <div className="mirror-transfer-rows">
                  <div>
                    <span>Bank</span>
                    <strong>{snapshot.transfer.bank}</strong>
                  </div>
                  <div>
                    <span>Nomor rekening</span>
                    <strong className="mono">{snapshot.transfer.number}</strong>
                  </div>
                  <div>
                    <span>Atas nama</span>
                    <strong>{snapshot.transfer.name}</strong>
                  </div>
                </div>
                <span className="mirror-transfer-note">
                  Transfer sesuai nominal di atas, lalu tunjukkan bukti transfer ke kasir • {storeName}
                </span>
              </div>
            )}

            <p className="mirror-note">
              <Icon name="info" size={14} />
              {paid
                ? 'Harga pada layar ini sama dengan yang dibayarkan di kasir.'
                : 'Total di layar ini diperbarui langsung setiap kali isi keranjang berubah.'}
            </p>

            {paid && (
              <section className="mirror-feedback">
                <h3>Saran &amp; masukan <em>(opsional)</em></h3>
                <p>Bantu kami meningkatkan kualitas produksi dan pelayanan.</p>
                {savedFeedback || feedbackSent ? (
                  <div className="mirror-feedback-done">
                    <Icon name="check" size={15} />
                    <span>Terima kasih! Masukan Anda sudah kami terima.</span>
                  </div>
                ) : (
                  <>
                    <textarea
                      rows={3}
                      value={feedbackText}
                      onChange={(event) => setFeedbackText(event.target.value)}
                      placeholder="Contoh: rasanya sudah pas, tapi porsi es batu terlalu banyak…"
                      aria-label="Saran dan masukan"
                    />
                    <button
                      className="btn btn-soft btn-block"
                      onClick={submitFeedback}
                      disabled={!feedbackText.trim()}
                    >
                      <Icon name="note" size={16} /> Kirim saran &amp; masukan
                    </button>
                  </>
                )}
              </section>
            )}

            {paid && (
              <section className="mirror-rating">
                {savedRating || sent ? (
                  <div className="mirror-rating-done">
                    <div className="mirror-rating-check">
                      <Icon name="check" size={16} />
                    </div>
                    <div>
                      <strong>Terima kasih atas penilaian Anda!</strong>
                      <RatingStars value={ratedStars} readOnly size={20} />
                      <span>Rating {ratedStars} dari 5 • {STAR_LABEL[ratedStars] ?? ''}</span>
                    </div>
                  </div>
                ) : skipped ? (
                  <div className="mirror-rating-skip-done">
                    Penilaian dilewati — terima kasih atas kunjungan Anda.
                  </div>
                ) : (
                  <>
                    <h3>Bagaimana pelayanan kami?</h3>
                    <p>Beri 1–5 bintang. Opsional, tidak wajib diisi.</p>
                    <RatingStars value={stars} onChange={setStars} size={40} />
                    <div className="mirror-star-label">{stars ? STAR_LABEL[stars] : 'Pilih bintang'}</div>
                    <button className="btn btn-primary btn-block btn-lg" disabled={stars < 1} onClick={submitRating}>
                      <Icon name="star" size={17} /> Kirim penilaian
                    </button>
                    <button className="mirror-skip-btn" onClick={() => setSkipped(true)}>
                      Lewati, tidak sekarang
                    </button>
                  </>
                )}
              </section>
            )}
          </section>
        )}

        {paid && giveawayClaimUrl && (
          <section
            className={`mirror-give-zone ${giveOpen ? 'open' : ''} ${
              settings.animationsEnabled ? 'motion' : ''
            }`}
          >
            {giveOpen ? (
              <div className="mirror-give-card">
                <button
                  type="button"
                  className="mirror-give-close"
                  onClick={() => setGiveOpen(false)}
                  aria-label="Tutup kartu giveaway"
                >
                  ×
                </button>
                <div className="mirror-give-badge">🧧🎁 Giveaway pelanggan setia</div>
                <p>{settings.giveawayMessage.trim() || 'Klaim hadiah Anda melalui tautan resmi berikut.'}</p>
                <div className="mirror-give-qr">
                  <QrImage value={giveawayClaimUrl} size={196} />
                </div>
                <span className="mirror-give-scan">Pindai QR atau ketuk tombol untuk membuka tautan hadiah.</span>
                <a
                  className="btn btn-primary btn-block"
                  href={giveawayClaimUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="share" size={16} /> Buka tautan hadiah
                </a>
                <span className="mirror-give-url mono">{shortGiveawayUrl(giveawayClaimUrl, 52)}</span>
              </div>
            ) : (
              <button
                type="button"
                className="ampao"
                onClick={() => setGiveOpen(true)}
                aria-label="Buka ampao giveaway"
              >
                <span className="ampao-emoji">🧧</span>
                <strong>Ambil Give</strong>
                <span className="ampao-sub">Ketuk ampao untuk klaim hadiah</span>
              </button>
            )}
          </section>
        )}
      </main>

      <footer className="mirror-foot">
        Pesanan ditampilkan langsung dari layar kasir • {storeName}
      </footer>
    </div>
  );
}
