import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import type { Product } from '../types';
import { CATEGORIES, useStore } from '../state/store';
import { rupiah } from '../lib/format';
import { Icon } from '../components/Icons';
import { CheckoutIcon } from '../components/CheckoutIcon';
import { copyText } from '../lib/download';
import { PaymentModal } from '../components/PaymentModal';
import { ScanModal } from '../components/ScanModal';
import { AddOnDialog } from '../components/AddOnDialog';
import { DeferredBillModal } from '../components/DeferredBillModal';
import { StampCardModal } from '../components/StampCardModal';
import { VoucherModal } from '../components/VoucherModal';
import { playTicketTear } from '../components/TicketTearAnimation';
import { stampGoal, stampProgress } from '../lib/stamp';
import { readVoucherCode, voucherLabel } from '../lib/voucher';
import { LOYALTY_MIN_REDEEM, nextTier, redeemValue } from '../lib/loyalty';
import { formatQty, formatUnitPrice, parseQty, qtyStep } from '../lib/units';
import { buildCartSnapshot, menuMirrorUrl, mirrorUrl, publishMirror } from '../lib/mirror';
import { openChildWindow } from '../lib/fullscreen';
import {
  productDiscount,
  productPrice,
  wholesaleMinPrice,
  wholesaleUnitPrice,
} from '../lib/productPricing';
import { availableStock } from '../lib/catalog';
import { parseOrderSpeech } from '../lib/ideaInsights';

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

export function PosPage({
  onGoSettings,
  onOpenFastCalc,
}: {
  onGoSettings: () => void;
  onOpenFastCalc: () => void;
}) {
  const {
    products,
    cart,
    totals,
    settings,
    addItem,
    setQty,
    removeItem,
    clearCart,
    discountType,
    setDiscountType,
    discountValue,
    setDiscountValue,
    customer,
    setCustomer,
    stampCards,
    activeStampCardId,
    vouchers,
    activeVoucher,
    applyVoucher,
    clearVoucher,
    loyaltyPhone,
    setLoyaltyPhone,
    loyaltyMember,
    loyaltyPointsUsed,
    loyaltyMaxPoints,
    loyaltyDiscount,
    loyaltyEarnPreview,
    setLoyaltyRedeem,
    registerMember,
    clearLoyalty,
    rentals,
    addCartToRental,
  } = useStore();
  const nextLoyaltyTier = nextTier(loyaltyMember?.totalSpend ?? 0);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Semua');
  const [payOpen, setPayOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanFeedback, setScanFeedback] = useState('');
  const [mirrorHint, setMirrorHint] = useState('');
  const [addOnProduct, setAddOnProduct] = useState<Product | null>(null);
  const [deferredOpen, setDeferredOpen] = useState(false);
  const [stampOpen, setStampOpen] = useState(false);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [qtyDraft, setQtyDraft] = useState<Record<string, string>>({});
  const [voiceInput, setVoiceInput] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceMsg, setVoiceMsg] = useState('');
  const [rentalTarget, setRentalTarget] = useState('');
  const [rentalNote, setRentalNote] = useState('');
  const [listening, setListening] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem('pos-view-mode') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cartRef = useRef<HTMLElement | null>(null);
  const cartTargetRef = useRef<HTMLDivElement | null>(null);
  const flipRects = useRef<Map<string, DOMRect> | null>(null);
  const voiceRef = useRef<RecognitionLike | null>(null);
  const feedbackTimer = useRef<number | null>(null);
  const mirrorTimer = useRef<number | null>(null);

  useEffect(() => () => voiceRef.current?.stop(), []);

  /** Simpan posisi kartu lama, ganti mode, lalu animasikan perpindahannya (FLIP). */
  const switchView = (mode: 'grid' | 'list') => {
    if (mode === viewMode) return;
    const rects = new Map<string, DOMRect>();
    gridRef.current?.querySelectorAll<HTMLElement>('.product-card').forEach((el) => {
      if (el.dataset.productId) rects.set(el.dataset.productId, el.getBoundingClientRect());
    });
    flipRects.current = rects;
    setViewMode(mode);
    try {
      localStorage.setItem('pos-view-mode', mode);
    } catch {
      /* penyimpanan lokal tidak tersedia */
    }
  };

  useLayoutEffect(() => {
    const rects = flipRects.current;
    const host = gridRef.current;
    flipRects.current = null;
    if (!rects || !host) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    host.querySelectorAll<HTMLElement>('.product-card').forEach((el) => {
      const old = el.dataset.productId ? rects.get(el.dataset.productId) : undefined;
      if (!old) return;
      const next = el.getBoundingClientRect();
      if (!next.width || !next.height) return;
      gsap.killTweensOf(el);
      // Transformasi diskalakan dari titik tengah, jadi posisi awal digeser
      // setengah selisih ukuran agar kartu berangkat tepat dari kotak lamanya.
      gsap.fromTo(
        el,
        {
          x: old.left - next.left + (old.width - next.width) / 2,
          y: old.top - next.top + (old.height - next.height) / 2,
          scaleX: old.width / next.width,
          scaleY: old.height / next.height,
        },
        {
          x: 0,
          y: 0,
          scaleX: 1,
          scaleY: 1,
          duration: 0.55,
          ease: 'power3.out',
          clearProps: 'transform',
        },
      );
    });
  }, [viewMode]);

  const categories = useMemo(() => {
    const extra = [...new Set(products.map((product) => product.category))];
    return ['Semua', ...CATEGORIES.filter((item) => extra.includes(item)), ...extra.filter((item) => !CATEGORIES.includes(item))];
  }, [products]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return products.filter((product) => {
      if (!product.active) return false;
      const matchesCategory = category === 'Semua' || product.category === category;
      const matchesTerm =
        !term ||
        product.name.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term) ||
        (product.barcode ?? '').includes(term);
      return matchesCategory && matchesTerm;
    });
  }, [products, query, category]);

  const qtyOf = (productId: string) =>
    cart.filter((item) => item.productId === productId).reduce((sum, item) => sum + item.qty, 0);

  /** Animasi produk terbang dari kartu ke keranjang. */
  function flyToCart(source: HTMLElement | null, product: Product) {
    if (!source) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const thumb = source.querySelector<HTMLElement>('.product-thumb') ?? source;
    const startRect = thumb.getBoundingClientRect();
    const targetRect = (cartTargetRef.current ?? cartRef.current)?.getBoundingClientRect();
    if (!targetRect || !startRect.width) return;
    const startX = startRect.left + startRect.width / 2;
    const startY = startRect.top + startRect.height / 2;
    const endX = targetRect.left + Math.min(targetRect.width / 2, 120);
    const endY = targetRect.top + targetRect.height / 2;
    const size = Math.min(72, Math.max(44, startRect.width * 0.8));
    const flyer = document.createElement('div');
    flyer.className = 'fly-to-cart';
    flyer.setAttribute('aria-hidden', 'true');
    flyer.style.width = `${size}px`;
    flyer.style.height = `${size}px`;
    flyer.style.left = `${startX}px`;
    flyer.style.top = `${startY}px`;
    flyer.style.fontSize = `${Math.round(size * 0.55)}px`;
    if (product.image) {
      const img = document.createElement('img');
      img.src = product.image;
      img.alt = '';
      flyer.appendChild(img);
    } else {
      flyer.textContent = product.emoji || '🛒';
    }
    document.body.appendChild(flyer);
    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.hypot(dx, dy);
    const lift = Math.min(170, Math.max(70, dist * 0.28));
    const ctrlX = startX + dx * 0.5;
    const ctrlY = Math.min(startY, endY) - lift;
    const spin = dx >= 0 ? 14 : -14;
    const state = { t: 0 };
    gsap.to(state, {
      t: 1,
      duration: 0.68,
      ease: 'power2.inOut',
      onUpdate: () => {
        const t = state.t;
        const inv = 1 - t;
        const x = inv * inv * startX + 2 * inv * t * ctrlX + t * t * endX;
        const y = inv * inv * startY + 2 * inv * t * ctrlY + t * t * endY;
        const scale = 1 - 0.55 * t;
        flyer.style.transform = `translate(-50%, -50%) translate(${x - startX}px, ${y - startY}px) scale(${scale}) rotate(${spin * t}deg)`;
        flyer.style.opacity = String(t > 0.85 ? 1 - ((t - 0.85) / 0.15) * 0.6 : 1);
      },
      onComplete: () => {
        flyer.remove();
        const cart = cartRef.current;
        const head = cartTargetRef.current;
        if (cart) {
          gsap.killTweensOf(cart);
          gsap.fromTo(
            cart,
            { scale: 1 },
            { scale: 1.015, duration: 0.16, yoyo: true, repeat: 1, ease: 'power2.out', clearProps: 'transform' },
          );
        }
        if (head) {
          gsap.killTweensOf(head);
          gsap.fromTo(
            head,
            { y: 0 },
            { y: -4, duration: 0.16, yoyo: true, repeat: 1, ease: 'power2.out', clearProps: 'transform' },
          );
        }
      },
    });
  }

  function chooseProduct(product: Product, source?: HTMLElement | null) {
    // Produk dengan add-on membuka pilihan dulu, produk biasa langsung masuk.
    if (product.addOns?.length) {
      setAddOnProduct(product);
      return;
    }
    flyToCart(source ?? null, product);
    addItem(product);
  }

  useEffect(() => {
    if (!cart.length) return;
    publishMirror(buildCartSnapshot({ cart, totals, settings, customer, products }));
  }, [cart, totals, settings, customer]);

  async function shareMirror() {
    const url = mirrorUrl();
    openChildWindow(url, 'kasir-mirror');
    const copied = await copyText(url);
    setMirrorHint(
      copied
        ? 'Layar pelanggan dibuka dan tautannya disalin. Tunjukkan layar ini ke pelanggan agar isi keranjang & total terlihat transparan.'
        : 'Layar pelanggan dibuka di tab baru. Isi keranjang dan total pembayaran tampil langsung ke pelanggan.',
    );
    if (mirrorTimer.current !== null) window.clearTimeout(mirrorTimer.current);
    mirrorTimer.current = window.setTimeout(() => setMirrorHint(''), 7000);
  }

  function applyVoiceOrder(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setVoiceTranscript(trimmed);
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
      voiceRef.current = rec;
      setVoiceMsg('');
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceMsg('Mikrofon tidak bisa dimulai. Periksa izin mikrofon browser.');
    }
  }

  function stopVoice() {
    voiceRef.current?.stop();
    setListening(false);
  }

  function showFeedback(message: string) {
    setScanFeedback(message);
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => setScanFeedback(''), 3000);
  }

  function handleScan(code: string): string | null {
    // QR voucher dibaca lebih dulu supaya kode diskon tidak dianggap barcode produk.
    if (settings.voucherEnabled) {
      const voucherCode = readVoucherCode(code);
      if (voucherCode) {
        const result = applyVoucher(voucherCode);
        if (result.ok) {
          const claimed = vouchers.find((item) => item.code === voucherCode);
          playTicketTear({ code: voucherCode, label: claimed ? voucherLabel(claimed) : undefined });
          showFeedback(result.message);
          return null;
        }
        return result.message;
      }
    }
    const term = code.trim().toLowerCase();
    const product = products.find(
      (item) => (item.barcode ?? '').toLowerCase() === term || item.sku.toLowerCase() === term,
    );
    if (!product) {
      return `Kode "${code}" belum terdaftar. Tambahkan produknya di menu Produk.`;
    }
    const stock = availableStock(product, products);
    if (Number.isFinite(stock) && stock <= 0) return `${product.name} sedang habis stok.`;
    if (qtyOf(product.id) >= stock) {
      return `Stok ${product.name} hanya ${stock} unit dan sudah semua masuk keranjang.`;
    }
    if (product.addOns?.length) {
      setAddOnProduct(product);
      showFeedback(`${product.name} punya add-on — pilih dulu level/opsinya.`);
      return null;
    }
    addItem(product);
    showFeedback(`${product.name} ditambahkan ke keranjang dari scan ${product.barcode ?? code}.`);
    return null;
  }

  return (
    <div className="pos-grid">
      <section className="card pos-products">
        <div className="pos-toolbar">
          <div className="search">
            <Icon name="search" size={17} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari produk, SKU, atau barcode…"
              aria-label="Cari produk"
            />
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setScanOpen(true)}>
            <Icon name="scan" size={15} /> Scan
          </button>
          <div className="view-toggle" role="group" aria-label="Mode tampilan produk">
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => switchView('grid')}
              aria-pressed={viewMode === 'grid'}
              title="Tampilan grid"
            >
              <Icon name="grid" size={15} /> Grid
            </button>
            <button
              type="button"
              className={`view-toggle-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => switchView('list')}
              aria-pressed={viewMode === 'list'}
              title="Tampilan list"
            >
              <Icon name="list" size={15} /> List
            </button>
          </div>
          <span className="toolbar-count">{filtered.length} produk</span>
        </div>

        <div className="chips">
          {categories.map((item) => (
            <button
              key={item}
              className={`chip ${category === item ? 'active' : ''}`}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>

        {scanFeedback && (
          <div className="scan-feedback">
            <Icon name="check" size={15} /> {scanFeedback}
          </div>
        )}

        <div className="voice-order">
          <div className="voice-order-row">
            {listening ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={stopVoice}>
                <Icon name="mic" size={15} /> Sedang mendengar… tekan untuk berhenti
              </button>
            ) : (
              <button type="button" className="btn btn-soft btn-sm" onClick={startVoice}>
                <Icon name="mic" size={15} /> Mulai Bicara
              </button>
            )}
            <input
              className="voice-order-input"
              placeholder="Atau tulis: dua kopi susu dan satu roti bakar"
              value={voiceInput}
              onChange={(event) => setVoiceInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyVoiceOrder(voiceInput);
              }}
              aria-label="Pesanan lewat suara atau teks"
            />
            <button type="button" className="btn btn-soft btn-sm" onClick={() => applyVoiceOrder(voiceInput)} disabled={!voiceInput.trim()}>
              Proses
            </button>
          </div>
          {voiceTranscript && <div className="hint-box">Terdengar: “{voiceTranscript}”</div>}
          {voiceMsg && <div className="alert alert-info">{voiceMsg}</div>}
          <p className="field-note">
            Kasir Suara: sebut pesanan seperti “dua kopi susu dan satu roti bakar”, lalu sistem memasukkannya ke
            keranjang. Bila mikrofon tidak tersedia, tulis kalimat yang sama di kotak lalu tekan Proses. Ucapkan
            “kosongkan keranjang” untuk menghapus semua item.
          </p>
        </div>

        <div ref={gridRef} className={`product-grid ${viewMode === 'list' ? 'view-list' : 'view-grid'}`}>
          {filtered.map((product) => {
            const inCart = qtyOf(product.id);
            const stockLeft = availableStock(product, products);
            const unlimited = !Number.isFinite(stockLeft);
            const disabled = !unlimited && (stockLeft <= 0 || inCart >= stockLeft);
            const netPrice = productPrice(product);
            const disc = productDiscount(product);
            return (
              <button
                key={product.id}
                data-product-id={product.id}
                className={`product-card ${!unlimited && stockLeft <= 0 ? 'out' : ''}`}
                onClick={(event) => chooseProduct(product, event.currentTarget)}
                disabled={disabled}
                title={disabled ? 'Stok tidak mencukupi' : `Tambah ${product.name}`}
              >
                <div className={`product-thumb ${product.image ? 'has-image' : ''}`}>
                  {product.image ? <img src={product.image} alt={product.name} loading="lazy" /> : product.emoji}
                </div>
                <div className="product-name">{product.name}</div>
                {(product.bundleItems?.length ||
                  product.digital ||
                  product.unit ||
                  (settings.wholesaleEnabled && wholesaleMinPrice(product) !== null)) && (
                  <div className="product-tags">
                    {product.bundleItems?.length ? (
                      <span className="badge badge-blue">Bundle</span>
                    ) : null}
                    {product.digital ? <span className="badge badge-green">Digital</span> : null}
                    {settings.wholesaleEnabled && wholesaleMinPrice(product) !== null ? (
                      <span
                        className="badge badge-amber"
                        title={`Harga grosir mulai ${rupiah(wholesaleMinPrice(product) ?? 0)} per unit`}
                      >
                        Grosir
                      </span>
                    ) : null}
                    {product.unit ? (
                      <span className="badge badge-gray">
                        {product.soldByWeight ? 'per ' : ''}
                        {product.unit}
                      </span>
                    ) : null}
                  </div>
                )}
                <div className="product-meta">
                  <span className="price">
                    {rupiah(netPrice)}
                    {product.unit ? <small className="price-unit"> /{product.unit}</small> : null}
                    {disc > 0 && <s className="price-old">{rupiah(product.price)}</s>}
                  </span>
                  <span className="stock">
                    {product.digital
                      ? 'Tanpa stok'
                      : unlimited
                        ? 'Tersedia'
                        : stockLeft > 0
                          ? `Stok ${stockLeft}`
                          : 'Habis'}
                  </span>
                </div>
                {inCart > 0 && <span className="in-cart">{inCart}x di pesanan</span>}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="empty span-full">
              <div className="empty-icon">
                <Icon name="search" size={26} />
              </div>
              <strong>Produk tidak ditemukan</strong>
              <p>Coba kata kunci atau kategori lain.</p>
            </div>
          )}
        </div>
      </section>

      <aside className="card cart" ref={cartRef}>
        <div className="cart-head" ref={cartTargetRef}>
          <div>
            <div className="card-title">Pesanan</div>
            <div className="page-sub">{totals.itemCount} item dipilih</div>
          </div>
          <div className="cart-head-actions">
            <button
              className="btn btn-sm btn-ghost motion-action motion-share"
              onClick={shareMirror}
              title="Buka layar pelanggan yang menampilkan isi keranjang dan total secara live"
            >
              <Icon name="share" size={14} /> Mirror
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => openChildWindow(menuMirrorUrl(), 'kasir-menu')}
              title="Buka live mirror menu & banner promosi untuk pelanggan"
            >
              <Icon name="box" size={14} /> Menu
            </button>
            <button
              className="btn btn-sm btn-soft"
              onClick={() => setDeferredOpen(true)}
              disabled={!cart.length || settings.payBeforeProcess}
              title={
                settings.payBeforeProcess
                  ? 'Alur pembayaran: bayar sebelum diproses — pesanan harus dibayar lunas dulu.'
                  : 'Simpan pesanan sebagai piutang, dibayar nanti (proses dulu, bayar menyusul)'
              }
            >
              <Icon name="receipt" size={14} /> Bayar Nanti
            </button>
            <button className="btn btn-sm btn-ghost" onClick={clearCart} disabled={!cart.length}>
              <Icon name="trash" size={14} /> Kosongkan
            </button>
          </div>
        </div>

        {mirrorHint && (
          <div className="mirror-hint">
            <Icon name="share" size={14} />
            <span>{mirrorHint}</span>
            <button className="mirror-hint-close" onClick={() => setMirrorHint('')} aria-label="Tutup info mirror">
              <Icon name="close" size={12} />
            </button>
          </div>
        )}

        <div className="cart-customer">
          <Icon name="user" size={15} />
          <input
            value={customer}
            onChange={(event) => setCustomer(event.target.value)}
            placeholder="Nama pelanggan (opsional)"
            aria-label="Nama pelanggan"
          />
        </div>

        <div className={`loyalty-card ${loyaltyMember ? 'is-member' : ''}`}>
          <div className="loyalty-row">
            <Icon name="user" size={15} />
            <input
              value={loyaltyPhone}
              onChange={(event) => setLoyaltyPhone(event.target.value)}
              placeholder="No. HP member (opsional)"
              aria-label="Nomor HP member"
              inputMode="tel"
            />
            {loyaltyMember ? (
              <>
                <span className="badge loyalty-badge">{loyaltyMember.points} poin</span>
                <button
                  className="loyalty-clear"
                  onClick={clearLoyalty}
                  aria-label="Lepas member"
                  type="button"
                >
                  <Icon name="close" size={12} />
                </button>
              </>
            ) : loyaltyPhone.length >= 6 ? (
              <button className="btn btn-sm btn-soft" type="button" onClick={() => registerMember(customer)}>
                Daftarkan member
              </button>
            ) : null}
          </div>

          {loyaltyMember && (
            <div className="loyalty-body">
              <div className="loyalty-stat">
                <strong>{loyaltyMember.points}</strong> poin • {loyaltyMember.name} • belanja{' '}
                {rupiah(loyaltyMember.totalSpend)}
              </div>
              <div className="loyalty-actions">
                {loyaltyPointsUsed > 0 ? (
                  <button className="btn btn-sm btn-ghost" type="button" onClick={() => setLoyaltyRedeem(0)}>
                    <Icon name="close" size={12} /> Batal tukar {rupiah(loyaltyDiscount)}
                  </button>
                ) : loyaltyMaxPoints > 0 ? (
                  <button className="btn btn-sm btn-soft" type="button" onClick={() => setLoyaltyRedeem(loyaltyMaxPoints)}>
                    <Icon name="star" size={12} /> Tukar {loyaltyMaxPoints} poin (−{rupiah(redeemValue(loyaltyMaxPoints))})
                  </button>
                ) : (
                  <span className="loyalty-hint">Minimal {LOYALTY_MIN_REDEEM} poin untuk ditukar</span>
                )}
                <span className="loyalty-earn">+{loyaltyEarnPreview} poin dari transaksi ini</span>
              </div>
              {nextLoyaltyTier && (
                <div className="loyalty-hint">
                  Belanja {rupiah(nextLoyaltyTier.remaining)} lagi untuk naik ke {nextLoyaltyTier.tier}
                </div>
              )}
            </div>
          )}
        </div>

        <button
          className="cart-stamp-btn"
          onClick={() => setStampOpen(true)}
          type="button"
          title={settings.stampEnabled ? 'Buka kartu stempel pelanggan' : 'Aktifkan kartu stempel pelanggan'}
        >
          <Icon name="note" size={15} />
          <span>Kartu stempel</span>
          <span className={`badge ${settings.stampEnabled && activeStampCardId ? 'badge-blue' : 'badge-gray'}`}>
            {(() => {
              if (!settings.stampEnabled) return 'Nonaktif';
              const card = stampCards.find((item) => item.id === activeStampCardId);
              return card ? `${stampProgress(card, settings)}/${stampGoal(settings)}` : 'opsional';
            })()}
          </span>
        </button>

        <button
          className="cart-stamp-btn"
          onClick={() => setVoucherOpen(true)}
          type="button"
          title={settings.voucherEnabled ? 'Buka voucher diskon' : 'Aktifkan voucher diskon'}
        >
          <Icon name="qr" size={15} />
          <span>Voucher</span>
          <span className={`badge ${activeVoucher ? 'badge-green' : settings.voucherEnabled ? 'badge-blue' : 'badge-gray'}`}>
            {!settings.voucherEnabled
              ? 'Nonaktif'
              : activeVoucher
                ? activeVoucher.code
                : `${vouchers.length} kode`}
          </span>
        </button>

        <div className="cart-items">
          {cart.length === 0 ? (
            <div className="empty">
              <div className="empty-icon">
                <Icon name="receipt" size={26} />
              </div>
              <strong>Belum ada item</strong>
              <p>Pilih produk atau scan barcode untuk memulai transaksi.</p>
            </div>
          ) : (
            cart.map((item) => {
              const lineKey = item.key ?? item.productId;
              const cartProduct = products.find((entry) => entry.id === item.productId);
              const wholesaleActive =
                settings.wholesaleEnabled &&
                Boolean(
                  cartProduct &&
                    wholesaleUnitPrice(cartProduct, item.qty, true) < productPrice(cartProduct),
                );
              return (
              <div className="cart-line" key={lineKey}>
                <div className="cart-line-main">
                  <span className={`cart-emoji ${item.image ? 'has-image' : ''}`}>
                    {item.image ? <img src={item.image} alt="" /> : item.emoji}
                  </span>
                  <div>
                    <div className="cart-name">
                      {item.name}
                      {item.bundleItems?.length ? (
                        <span className="badge badge-blue cart-tag">Bundle</span>
                      ) : null}
                      {item.digital ? <span className="badge badge-green cart-tag">Digital</span> : null}
                      {wholesaleActive ? <span className="badge badge-amber cart-tag">Grosir</span> : null}
                    </div>
                    {item.addOns?.length ? (
                      <div className="cart-addons">{item.addOns.join(' • ')}</div>
                    ) : null}
                    <div className="cart-unit">
                      {formatUnitPrice(item.price, item.unit)}
                      {item.originalPrice && item.originalPrice > item.price && (
                        <s>{rupiah(item.originalPrice)}</s>
                      )}
                    </div>
                  </div>
                </div>
                <div className="cart-line-right">
                  {item.soldByWeight ? (
                    <div className="cart-qty">
                      <input
                        className="cart-qty-input"
                        inputMode="decimal"
                        value={qtyDraft[lineKey] ?? formatQty(item.qty)}
                        onChange={(event) => {
                          const raw = event.target.value;
                          setQtyDraft((prev) => ({ ...prev, [lineKey]: raw }));
                          const parsed = parseQty(raw);
                          if (parsed > 0) setQty(lineKey, parsed);
                        }}
                        onBlur={() =>
                          setQtyDraft((prev) => {
                            const next = { ...prev };
                            delete next[lineKey];
                            return next;
                          })
                        }
                        aria-label={`Jumlah ${item.name} dalam ${item.unit || 'kg'}`}
                      />
                      <span className="cart-qty-unit">{item.unit || 'kg'}</span>
                      <div className="stepper stepper-sm">
                        <button
                          onClick={() => setQty(lineKey, Math.max(0, item.qty - qtyStep(item)))}
                          aria-label="Kurangi"
                        >
                          <Icon name="minus" size={12} />
                        </button>
                        <button onClick={() => setQty(lineKey, item.qty + qtyStep(item))} aria-label="Tambah">
                          <Icon name="plus" size={12} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="stepper">
                      <button onClick={() => setQty(lineKey, item.qty - 1)} aria-label="Kurangi">
                        <Icon name="minus" size={13} />
                      </button>
                      <span>{formatQty(item.qty)}</span>
                      <button onClick={() => setQty(lineKey, item.qty + 1)} aria-label="Tambah">
                        <Icon name="plus" size={13} />
                      </button>
                    </div>
                  )}
                  <div className="cart-line-total">{rupiah(item.price * item.qty)}</div>
                  <button
                    className="remove-line"
                    onClick={() => removeItem(lineKey)}
                    aria-label={`Hapus ${item.name}`}
                  >
                    <Icon name="close" size={13} />
                  </button>
                </div>
              </div>
              );
            })
          )}
        </div>

        <div className="cart-foot">
          <div className="cart-row discount-row">
            <span>Diskon</span>
            <div className="discount-input">
              <input
                inputMode="numeric"
                value={discountValue || ''}
                onChange={(event) => setDiscountValue(Number(event.target.value.replace(/\D/g, '')) || 0)}
                placeholder="0"
                aria-label="Nilai diskon"
              />
              <div className="seg">
                <button
                  className={discountType === 'percent' ? 'active' : ''}
                  onClick={() => setDiscountType('percent')}
                >
                  %
                </button>
                <button
                  className={discountType === 'amount' ? 'active' : ''}
                  onClick={() => setDiscountType('amount')}
                >
                  Rp
                </button>
              </div>
            </div>
          </div>
          {activeVoucher && (
            <div className="cart-voucher">
              <Icon name="qr" size={14} />
              <span>
                Voucher <strong className="mono">{activeVoucher.code}</strong> •{' '}
                {voucherLabel(activeVoucher)}
              </span>
              <button type="button" onClick={clearVoucher} aria-label="Lepas voucher">
                <Icon name="close" size={12} />
              </button>
            </div>
          )}
          <div className="cart-row">
            <span>Subtotal</span>
            <strong>{rupiah(totals.subtotal)}</strong>
          </div>
          {totals.discount > 0 && (
            <div className="cart-row">
              <span>Diskon</span>
              <strong className="text-green">-{rupiah(totals.discount)}</strong>
            </div>
          )}
          {totals.tax > 0 && (
            <div className="cart-row">
              <span>Pajak ({settings.taxPercent}%)</span>
              <strong>{rupiah(totals.tax)}</strong>
            </div>
          )}
          <div className="cart-row cart-row-tip">
            <span>Tip</span>
            <span className="muted">diisi saat pembayaran</span>
          </div>
          <div className="cart-total">
            <span>Total</span>
            <strong>{rupiah(totals.total)}</strong>
          </div>
          {settings.rentalEnabled &&
            settings.rentalFnBEnabled &&
            cart.length > 0 &&
            rentals.some((rental) => rental.status === 'active') && (
              <div className="rental-attach">
                <span>
                  <Icon name="rental" size={14} /> Tagihkan F&amp;B ke sesi/kamar
                </span>
                <div className="rental-attach-row">
                  <select
                    value={rentalTarget}
                    onChange={(event) => setRentalTarget(event.target.value)}
                    aria-label="Pilih sesi atau kamar rental"
                  >
                    <option value="">Pilih sesi/kamar…</option>
                    {rentals
                      .filter((rental) => rental.status === 'active')
                      .map((rental) => (
                        <option key={rental.id} value={rental.id}>
                          {rental.unitName} — {rental.customer || 'Tanpa nama'}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm btn-soft"
                    disabled={!rentalTarget}
                    onClick={() => {
                      const result = addCartToRental(rentalTarget);
                      setRentalNote(result.message);
                      if (result.ok) setRentalTarget('');
                    }}
                  >
                    Tambahkan
                  </button>
                </div>
                {rentalNote && <div className="field-note">{rentalNote}</div>}
              </div>
            )}
          <div className={`pay-flow-note ${settings.payBeforeProcess ? 'before' : 'after'}`}>
            <Icon name={settings.payBeforeProcess ? 'shield' : 'clock'} size={13} />
            <span>
              Alur pembayaran:{' '}
              <strong>
                {settings.payBeforeProcess ? 'Bayar sebelum diproses' : 'Bayar setelah diterima'}
              </strong>{' '}
              — {settings.payBeforeProcess
                ? 'bayar lunas dulu sebelum pesanan diproses.'
                : 'proses pesanan dulu, bayar menyusul lewat Bayar Nanti.'}
            </span>
          </div>
          <button className="btn btn-pay btn-block" onClick={() => setPayOpen(true)} disabled={!cart.length}>
            <CheckoutIcon size={20} /> Bayar Sekarang
          </button>
        </div>
      </aside>

      <PaymentModal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        onGoSettings={() => {
          setPayOpen(false);
          onGoSettings();
        }}
        onOpenFastCalc={onOpenFastCalc}
      />

      <AddOnDialog
        product={addOnProduct}
        onClose={() => setAddOnProduct(null)}
        onAdd={(labels, price) => {
          if (!addOnProduct) return;
          addItem(addOnProduct, { addOns: labels, addOnPrice: price });
          showFeedback(
            `${addOnProduct.name}${labels.length ? ` (${labels.join(', ')})` : ''} ditambahkan ke keranjang.`,
          );
        }}
      />

      <DeferredBillModal open={deferredOpen} onClose={() => setDeferredOpen(false)} />

      <StampCardModal open={stampOpen} onClose={() => setStampOpen(false)} />

      <VoucherModal open={voucherOpen} onClose={() => setVoucherOpen(false)} />

      <ScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        title="Scan ke Keranjang"
        subtitle="Arahkan kamera ke barcode / QR, atau ketik kodenya."
        hint="Produk yang cocok langsung masuk pesanan. Stok otomatis dicek agar tidak melebihi persediaan."
        onDetected={handleScan}
        onOpenSettings={onGoSettings}
      />
    </div>
  );
}
