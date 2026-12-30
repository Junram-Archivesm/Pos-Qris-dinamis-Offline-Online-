import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { OrderType, PaymentMethod, PaymentSplit, SplitInvoice, Transaction } from '../types';
import { useStore } from '../state/store';
import { formatDateTime, formatPercent, rupiah, uid } from '../lib/format';
import { ORDER_TYPE_LABEL, isDigitalOnlyCart, nextQueueNumber } from '../lib/orders';
import { toDynamicQris, validateQris } from '../lib/qris';
import { qrOptionsFromSettings, renderQrDataUrl } from '../lib/qrRender';
import { downloadDataUrl } from '../lib/download';
import { QrImage } from './QrImage';
import { Icon } from './Icons';
import { RatingStars } from './RatingStars';
import { buildCartSnapshot, buildPaidSnapshot, buildPaymentSnapshot, publishMirror } from '../lib/mirror';
import {
  DEFAULT_GIVEAWAY_MESSAGE,
  isGiveawayUrl,
  normalizeGiveawayUrl,
  shortGiveawayUrl,
} from '../lib/giveaway';
import { OrderOptions } from './pay/OrderOptions';
import { useMarketplaceFee } from './pay/useMarketplaceFee';
import { TipBlock, type TipType } from './pay/TipBlock';
import { SplitBillPanel, type SplitRow } from './pay/SplitBillPanel';
import { CashPanel } from './pay/CashPanel';
import { QrisPanel, type QrisState } from './pay/QrisPanel';
import { TransferPanel } from './pay/TransferPanel';
import { paymentLabel } from '../lib/payment';
import { GiveawayBlock } from './pay/GiveawayBlock';
import { PAPER_SIZES, printSplitReceipt, printThermal, type PaperSize } from '../lib/thermal';
import { announce } from '../lib/voice';
import { markOrderVoiceAnnounced, notifyEvent } from '../lib/notify';

// Dialog bagikan (gambar struk + cetak thermal) dimuat setelah pembayaran berhasil.
const ShareDialog = lazy(() =>
  import('./ShareDialog').then((module) => ({ default: module.ShareDialog })),
);

/** Catatan cepat pelanggan: puluhan pilihan siap klik di modal pembayaran. */
const QUICK_NOTE_GROUPS: { label: string; options: string[] }[] = [
  {
    label: 'Minuman',
    options: ['Tanpa gula', 'Gula sedikit', 'Less ice', 'Tanpa es', 'Es banyak', 'Hangat', 'Extra shot', 'Cup besar'],
  },
  {
    label: 'Makanan',
    options: [
      'Tidak pedas',
      'Pedas sedang',
      'Pedas maksimal',
      'Tanpa bawang',
      'Tanpa daun bawang',
      'Tanpa saus',
      'Saus terpisah',
      'Dibungkus',
      'Tambah nasi',
      'Tanpa nasi',
    ],
  },
  {
    label: 'Kebutuhan khusus',
    options: [
      'Alergi kacang',
      'Tanpa susu',
      'Tanpa telur',
      'Vegan',
      'Tanpa MSG',
      'Tanpa garam',
      'Porsi kecil',
      'Porsi besar',
    ],
  },
  {
    label: 'Lainnya',
    options: ['Segera', 'Jangan diaduk', 'Bayar terpisah', 'Ambil sendiri', 'Bungkus terpisah', 'Tanpa alat makan'],
  },
];

const QUICK_NOTE_MAX = 160;

/**
 * Satu kalimat suara pembayaran: diawali "transaksi berhasil" dan nomor
 * invoice, lanjut total, pesanan baru, lalu metode pembayaran yang dipakai.
 */
function paymentSpeech(created: Transaction): string {
  const invoicePart = `nomor invoice ${created.orderNo}`;
  const type = ORDER_TYPE_LABEL[created.orderType ?? 'dine-in'];
  const table = created.tableNo ? `, meja ${created.tableNo}` : '';
  const orderPart = created.queueNo
    ? `Pesanan baru ${created.queueNo}, ${type}${table}.`
    : `Pesanan ${type}${table}.`;
  const parts = created.payments ?? [];
  if (parts.length > 0) {
    const methods = [...new Set(parts.map((part) => paymentLabel(part.method)))].join(' dan ');
    return `Transaksi berhasil, ${invoicePart}, split bill ${parts.length} bagian, total ${rupiah(created.total)}. ${orderPart} Metode pembayaran ${methods}.`;
  }
  const methodName =
    created.method === 'qris' ? 'QRIS' : created.method === 'transfer' ? 'transfer' : 'tunai';
  const changePart =
    created.method === 'cash' && created.change > 0 ? ` Kembalian ${rupiah(created.change)}.` : '';
  return `Transaksi berhasil, ${invoicePart}, total ${rupiah(created.total)}. ${orderPart}${changePart} Metode pembayaran ${methodName}.`;
}

/**
 * Perkecil gambar pesanan online: sisi terpanjang 1000 px, JPEG 0.82.
 */
async function prepareOrderImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Berkas harus berupa gambar.');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('File gambar tidak valid.'));
    img.src = dataUrl;
  });
  const max = 1000;
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d');
  return ctx
    ? (ctx.drawImage(image, 0, 0, canvas.width, canvas.height), canvas.toDataURL('image/jpeg', 0.82))
    : dataUrl;
}

/**
 * Modal pembayaran. Perhitungan & alur pembayaran ada di sini, sedangkan blok
 * tampilan (jenis pesanan, tip, split bill, tunai, QRIS, giveaway) dipecah ke
 * komponen kecil di folder `pay/` agar mudah dibaca dan dirawat.
 */
export function PaymentModal({
  open,
  onClose,
  onGoSettings,
  onOpenFastCalc,
}: {
  open: boolean;
  onClose: () => void;
  onGoSettings: () => void;
  /** Buka kalkulator fast QRIS langsung dari panel QRIS. */
  onOpenFastCalc?: () => void;
}) {
  const {
    cart,
    totals,
    settings,
    customer,
    products,
    transactions,
    checkout,
    clearCart,
    addRating,
    addFeedback,
    activeStampCardId,
  } = useStore();
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [paid, setPaid] = useState('');
  const [tipType, setTipType] = useState<TipType>('none');
  const [tipFixed, setTipFixed] = useState('');
  const [tipPercent, setTipPercent] = useState('10');
  const [orderType, setOrderType] = useState<OrderType>('dine-in');
  const digitalOnly = isDigitalOnlyCart(cart);
  const [tableNo, setTableNo] = useState('');
  const [queueNo, setQueueNo] = useState('');
  const [resi, setResi] = useState('');
  const [shippingLink, setShippingLink] = useState('');
  const [schedule, setSchedule] = useState('');
  const [shipping, setShipping] = useState('');
  const marketplaceFee = useMarketplaceFee({
    enabled: orderType === 'online',
    subtotal: Math.max(0, totals.subtotal - totals.discount),
    items: cart,
  });
  const [orderImage, setOrderImage] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const orderImageRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const noteTokens = note
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const noteParts = note
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const [splitOn, setSplitOn] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitRow[]>([]);
  const [separateInvoices, setSeparateInvoices] = useState(false);
  const [partPaper, setPartPaper] = useState<PaperSize>(58);
  const [stage, setStage] = useState<'form' | 'success'>('form');
  const [tx, setTx] = useState<Transaction | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [draftTx, setDraftTx] = useState<Transaction | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [ratingStars, setRatingStars] = useState(0);
  const [ratingSent, setRatingSent] = useState(false);
  const [giveawayOn, setGiveawayOn] = useState(true);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMethod('cash');
    setPaid('');
    setTipType('none');
    setTipFixed('');
    setTipPercent('10');
    setOrderType(digitalOnly ? 'online' : 'dine-in');
    setTableNo('');
    setQueueNo('');
    setResi('');
    setShippingLink('');
    setSchedule('');
    setShipping('');
    marketplaceFee.reset();
    setOrderImage('');
    setImageBusy(false);
    setNote('');
    setSplitOn(false);
    setSplitRows([]);
    setSeparateInvoices(false);
    setPartPaper(58);
    setStage('form');
    setTx(null);
    setShareOpen(false);
    setDraftTx(null);
    setError('');
    setNotice('');
    setRatingStars(0);
    setRatingSent(false);
    setGiveawayOn(true);
    setFeedbackText('');
    setFeedbackSent(false);
  }, [open, digitalOnly]);

  const percentValue = Math.min(100, Math.max(0, Number((tipPercent || '0').replace(',', '.')) || 0));
  const tip =
    tipType === 'fixed'
      ? Math.max(0, Number(tipFixed || 0))
      : tipType === 'percent'
        ? Math.round((totals.total * percentValue) / 100)
        : 0;

  const shippingNum = orderType === 'online' ? Math.max(0, Number(shipping || 0)) : 0;
  const grandTotal = totals.total + tip + shippingNum;
  const splitSum = splitRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const splitCashTotal = splitRows
    .filter((row) => row.method === 'cash')
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const splitQrisTotal = splitRows
    .filter((row) => row.method === 'qris')
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const cashDue = splitOn ? splitCashTotal : grandTotal;
  const baseQrisAmount = totals.total + shippingNum;
  const qrisAmount = splitOn ? splitQrisTotal : baseQrisAmount;
  const qrisDisplayAmount = splitOn ? splitQrisTotal : grandTotal;
  const cashPanelVisible = splitOn ? splitCashTotal > 0 : method === 'cash';
  const paymentsPayload: PaymentSplit[] = splitRows.map((row, index) => ({
    id: row.id,
    label: `Bagian ${index + 1}`,
    method: row.method,
    amount: Number(row.amount) || 0,
  }));
  const orderInfo = {
    orderType,
    tableNo: orderType === 'dine-in' ? tableNo : '',
    queueNo: queueNo.trim(),
    resi: orderType === 'online' ? resi : '',
    shippingLink: orderType === 'online' ? shippingLink : '',
    schedule: orderType === 'online' ? schedule : '',
    shipping: shippingNum,
    platformName: orderType === 'online' ? marketplaceFee.platformName || undefined : undefined,
    platformFee: orderType === 'online' ? marketplaceFee.platformFee || undefined : undefined,
    orderImage: orderType === 'online' ? orderImage || undefined : undefined,
    note: note.trim() || undefined,
    // QR stempel di struk hanya ikut bila kartu pelanggan sedang aktif.
    stampCardId: settings.stampEnabled ? activeStampCardId || undefined : undefined,
  };
  const giveawayReady = settings.giveawayEnabled && isGiveawayUrl(settings.giveawayUrl);
  const activeGiveaway =
    giveawayReady && giveawayOn
      ? {
          url: normalizeGiveawayUrl(settings.giveawayUrl),
          message: settings.giveawayMessage.trim() || DEFAULT_GIVEAWAY_MESSAGE,
        }
      : undefined;
  const paidNum = Number(paid || 0);
  const diff = paidNum - cashDue;

  const qrisState = useMemo<QrisState>(() => {
    if (!settings.staticQris) {
      return { error: 'QRIS statis belum diunggah. Unggah gambar QRIS toko Anda di Pengaturan.' };
    }
    const check = validateQris(settings.staticQris);
    if (!check.ok) return { error: check.message };
    if (!qrisAmount) return { error: 'Belum ada bagian QRIS pada pembayaran ini.' };
    try {
      return {
        data: toDynamicQris(
          settings.staticQris,
          qrisAmount,
          !splitOn && tip > 0
            ? {
                type: tipType === 'percent' ? 'percent' : 'fixed',
                value: tipType === 'percent' ? percentValue : tip,
              }
            : undefined,
          { separateTipTag: settings.qrisTipTags },
        ),
      };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [settings.staticQris, settings.qrisTipTags, qrisAmount, splitOn, tip, tipType, percentValue]);

  // Pesanan yang seluruh itemnya digital selalu memakai jenis Online.
  useEffect(() => {
    if (!open || !digitalOnly) return;
    setOrderType('online');
  }, [open, digitalOnly]);

  // Nomor antrean otomatis bila switch "Auto tampilkan no antrean" aktif.
  // Bila switch mati, kasir mengisi nomor antrean sendiri (manual).
  useEffect(() => {
    if (!open) return;
    if (!settings.autoQueueEnabled) {
      setQueueNo('');
      return;
    }
    setQueueNo(nextQueueNumber(transactions, orderType));
    // Nomor hanya dibuat ulang saat jenis pesanan berubah, modal dibuka, atau switch diubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderType, settings.autoQueueEnabled]);

  useEffect(() => {
    if (!open || stage !== 'form' || !cart.length) return;
    // Split bill memakai satu QR untuk total bagian QRIS, jadi mirror juga harus
    // menampilkan QR itu walau tab metode sedang disembunyikan (metode tetap 'cash').
    const qrisActive = splitOn ? splitQrisTotal > 0 : method === 'qris';
    const payload = qrisActive && 'data' in qrisState ? qrisState.data.payload : undefined;
    const transferActive = !splitOn && method === 'transfer';
    publishMirror(
      buildPaymentSnapshot({
        cart,
        totals,
        settings,
        customer,
        products,
        tip,
        method: qrisActive ? 'qris' : transferActive ? 'transfer' : 'cash',
        qrisPayload: payload,
        qrisAmount: splitOn && payload ? splitQrisTotal : undefined,
        shipping: shippingNum,
        orderType,
        queueNo: orderInfo.queueNo,
        tableNo: orderInfo.tableNo,
        transfer: transferActive
          ? {
              name: settings.transferName.trim(),
              bank: settings.transferBank.trim(),
              number: settings.transferNumber.trim(),
            }
          : undefined,
      }),
    );
  }, [
    open,
    stage,
    cart,
    totals,
    settings,
    customer,
    tip,
    method,
    qrisState,
    splitOn,
    splitQrisTotal,
    shippingNum,
    orderType,
    orderInfo.queueNo,
    orderInfo.tableNo,
  ]);

  const quickAmounts = useMemo(() => {
    const roundUp = (step: number) => Math.ceil(grandTotal / step) * step;
    const options = new Set<number>([grandTotal, roundUp(10000), roundUp(50000), roundUp(100000)]);
    if (grandTotal < 200000) options.add(200000);
    return [...options].filter((value) => value >= grandTotal && value > 0).sort((a, b) => a - b).slice(0, 5);
  }, [grandTotal]);

  function toggleQuickNote(option: string) {
    const key = option.toLowerCase();
    setNote((prev) => {
      const parts = prev
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.some((part) => part.toLowerCase() === key)) {
        return parts.filter((part) => part.toLowerCase() !== key).join(', ');
      }
      const next = [...parts, option].join(', ');
      return next.length > QUICK_NOTE_MAX ? prev : next;
    });
  }

  if (!open) return null;

  function closeModal() {
    if (cart.length) publishMirror(buildCartSnapshot({ cart, totals, settings, customer, products }));
    onClose();
  }

  /** Tagihan sementara: struk bisa dibagikan sebelum pembayaran berhasil. */
  function draftTransaction(): Transaction {
    const qrisActive = splitOn ? splitQrisTotal > 0 : method === 'qris';
    return {
      id: 'draft',
      orderNo: 'TAGIHAN',
      createdAt: new Date().toISOString(),
      items: cart,
      subtotal: totals.subtotal,
      discount: totals.discount,
      discountType: 'amount',
      discountValue: totals.discount,
      taxPercent: settings.taxPercent,
      tax: totals.tax,
      tip,
      tipType: tipType === 'none' ? undefined : tipType,
      tipPercent: tipType === 'percent' ? percentValue : undefined,
      total: grandTotal,
      method: splitOn ? 'cash' : method,
      paid: 0,
      change: 0,
      customer,
      cashier: settings.cashier,
      qrisPayload: qrisActive && 'data' in qrisState ? qrisState.data.payload : undefined,
      giveawayUrl: activeGiveaway?.url,
      giveawayMessage: activeGiveaway?.message,
      note: note.trim() || undefined,
      orderType,
      tableNo: orderInfo.tableNo || undefined,
      queueNo: orderInfo.queueNo || undefined,
      resi: orderInfo.resi || undefined,
      shippingLink: orderInfo.shippingLink || undefined,
      schedule: orderInfo.schedule || undefined,
      shipping: shippingNum || undefined,
      platformName: orderInfo.platformName,
      platformFee: orderInfo.platformFee,
      orderImage: orderType === 'online' ? orderImage || undefined : undefined,
      paymentStatus: 'unpaid',
    };
  }

  /** Bagikan tagihan sebelum pembayaran; tautan giveaway ikut diburamkan. */
  function openDraftShare() {
    setDraftTx(draftTransaction());
    setShareOpen(true);
  }

  function submitFeedback() {
    if (!tx || !feedbackText.trim()) return;
    addFeedback({ orderNo: tx.orderNo, text: feedbackText.trim() });
    setFeedbackSent(true);
  }

  function submitRating() {
    if (!tx || ratingStars < 1) return;
    addRating({ orderNo: tx.orderNo, stars: ratingStars });
    setRatingSent(true);
  }

  function pressKey(key: string) {
    setError('');
    if (key === 'back') {
      setPaid((prev) => prev.slice(0, -1));
      return;
    }
    setPaid((prev) => `${prev}${key}`.replace(/^0+(?=\d)/, '').slice(0, 9));
  }

  function finishPayment(created: Transaction) {
    publishMirror(buildPaidSnapshot(created, settings.name, products));
    // Toast pesanan baru dipancarkan OrderNotifier agar tidak muncul dua kali.
    setTx(created);
    setStage('success');
    // Suaranya menyatu: transaksi berhasil, nomor invoice, total, pesanan baru, lalu metode pembayaran.
    markOrderVoiceAnnounced(created.id);
    announce(paymentSpeech(created), { force: true });
    // Switch "Cetak struk otomatis": siapkan struk 58 mm lewat koneksi printer
    // yang dipilih (WiFi/Bluetooth/USB); petunjuk koneksi tampil saat dialog dibuka.
    if (settings.autoPrintReceipt) {
      void printThermal(settings, created, 58).catch((err) => {
        notifyEvent({
          title: 'Cetak struk otomatis gagal',
          message: (err as Error).message || 'Dialog cetak tidak tersedia.',
          tone: 'warning',
          motion: 'alert',
          tag: 'autoprint',
          voice: false,
        });
      });
    }
  }

  function confirmCash() {
    setError('');
    if (paidNum < grandTotal) {
      setError(`Uang tunai kurang ${rupiah(grandTotal - paidNum)} dari total tagihan.`);
      return;
    }
    try {
      finishPayment(
        checkout({
          method: 'cash',
          paid: paidNum,
          tip,
          tipType: tipType === 'none' ? undefined : tipType,
          tipPercent: tipType === 'percent' ? percentValue : undefined,
          giveaway: activeGiveaway,
          ...orderInfo,
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function confirmQris() {
    setError('');
    try {
      finishPayment(
        checkout({
          method: 'qris',
          paid: grandTotal,
          tip,
          tipType: tipType === 'none' ? undefined : tipType,
          tipPercent: tipType === 'percent' ? percentValue : undefined,
          giveaway: activeGiveaway,
          ...orderInfo,
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function confirmTransfer() {
    setError('');
    if (
      !settings.transferBank.trim() ||
      !settings.transferNumber.trim() ||
      !settings.transferName.trim()
    ) {
      setError('Rekening transfer belum lengkap. Isi di Pengaturan → Pembayaran Transfer.');
      return;
    }
    try {
      finishPayment(
        checkout({
          method: 'transfer',
          paid: grandTotal,
          tip,
          tipType: tipType === 'none' ? undefined : tipType,
          tipPercent: tipType === 'percent' ? percentValue : undefined,
          giveaway: activeGiveaway,
          ...orderInfo,
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  /** Unggah gambar pesanan online (opsional). */
  async function handleOrderImage(file: File | undefined) {
    if (!file) return;
    setImageBusy(true);
    setError('');
    try {
      setOrderImage(await prepareOrderImage(file));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImageBusy(false);
      if (orderImageRef.current) orderImageRef.current.value = '';
    }
  }

  async function copyTransferNumber() {
    try {
      await navigator.clipboard.writeText(settings.transferNumber.trim());
      setNotice('Nomor rekening disalin.');
    } catch {
      setNotice('Clipboard tidak tersedia — salin manual dari layar.');
    }
  }

  function confirmSplit() {
    setError('');
    if (splitSum !== grandTotal) {
      setError(`Total split ${rupiah(splitSum)} belum sama dengan tagihan ${rupiah(grandTotal)}.`);
      return;
    }
    if (splitCashTotal > 0 && paidNum < splitCashTotal) {
      setError(`Uang tunai kurang ${rupiah(splitCashTotal - paidNum)} dari bagian tunai.`);
      return;
    }
    try {
      finishPayment(
        checkout({
          method: splitCashTotal > 0 ? 'cash' : 'qris',
          paid: splitCashTotal > 0 ? paidNum : splitQrisTotal,
          tip,
          tipType: tipType === 'none' ? undefined : tipType,
          tipPercent: tipType === 'percent' ? percentValue : undefined,
          payments: paymentsPayload,
          separateInvoices,
          giveaway: activeGiveaway,
          ...orderInfo,
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function printPartReceipt(part: SplitInvoice) {
    if (!tx) return;
    try {
      await printSplitReceipt(settings, tx, part, partPaper);
      setNotice(`Struk ${part.orderNo} disiapkan untuk printer.`);
    } catch (error) {
      setNotice((error as Error).message);
    }
  }

  function confirm() {
    if (splitOn) confirmSplit();
    else if (method === 'cash') confirmCash();
    else if (method === 'qris') confirmQris();
    else confirmTransfer();
  }

  function toggleSplit() {
    setError('');
    if (splitOn) {
      setSplitOn(false);
      return;
    }
    const half = Math.floor(grandTotal / 2);
    setSplitRows([
      { id: uid('sp'), method: 'cash', amount: String(half) },
      { id: uid('sp'), method: 'qris', amount: String(grandTotal - half) },
    ]);
    setSplitOn(true);
  }

  function applyEvenSplit(count: number) {
    const base = Math.floor(grandTotal / count);
    setSplitRows(
      Array.from({ length: count }, (_, index) => ({
        id: uid('sp'),
        method: (index % 2 === 0 ? 'cash' : 'qris') as PaymentMethod,
        amount: String(index === count - 1 ? grandTotal - base * (count - 1) : base),
      })),
    );
    setError('');
  }

  function addSplitRow() {
    setSplitRows((prev) => [...prev, { id: uid('sp'), method: 'cash', amount: '0' }]);
    setError('');
  }

  function updateSplitAmount(id: string, raw: string) {
    const clean = raw.replace(/\D/g, '').slice(0, 9);
    setSplitRows((prev) => prev.map((row) => (row.id === id ? { ...row, amount: clean } : row)));
    setError('');
  }

  function updateSplitMethod(id: string, next: PaymentMethod) {
    setSplitRows((prev) => prev.map((row) => (row.id === id ? { ...row, method: next } : row)));
    setError('');
  }

  function removeSplitRow(id: string) {
    setSplitRows((prev) => (prev.length <= 2 ? prev : prev.filter((row) => row.id !== id)));
  }

  async function downloadQr() {
    if (!('data' in qrisState)) return;
    const url = await renderQrDataUrl(qrisState.data.payload, 900, {
      ...qrOptionsFromSettings(settings),
      margin: 2,
    });
    await downloadDataUrl(url, `qris-${grandTotal}.png`);
  }

  async function copyPayload() {
    if (!('data' in qrisState)) return;
    try {
      await navigator.clipboard.writeText(qrisState.data.payload);
      setNotice('Payload QRIS dinamis disalin.');
    } catch {
      setNotice('Clipboard tidak tersedia.');
    }
  }

  return (
    <div className="overlay" onClick={closeModal}>
      <div className="modal modal-pay" onClick={(event) => event.stopPropagation()}>
        {stage === 'form' || !tx ? (
          <>
            <div className="modal-head">
              <div>
                <div className="modal-title">Pembayaran</div>
                <div className="modal-sub">
                  {totals.itemCount} item • {settings.name}
                </div>
              </div>
              <button className="icon-btn" onClick={closeModal} aria-label="Tutup">
                <Icon name="close" />
              </button>
            </div>

            <div className="modal-body">
              <div className="pay-total">
                <span>Total tagihan</span>
                <strong>{rupiah(grandTotal)}</strong>
              </div>
              {tip > 0 && (
                <div className="pay-total-note">
                  Termasuk tip {rupiah(tip)} • tagihan dasar {rupiah(totals.total)}
                </div>
              )}
              {shippingNum > 0 && (
                <div className="pay-total-note">
                  Termasuk ongkir {rupiah(shippingNum)} • barang {rupiah(totals.total + tip)}
                </div>
              )}

              <OrderOptions
                orderType={orderType}
                tableNo={tableNo}
                queueNo={queueNo}
                resi={resi}
                shippingLink={shippingLink}
                schedule={schedule}
                shipping={shipping}
                onOrderType={(next) => {
                  if (digitalOnly) return;
                  setOrderType(next);
                }}
                onTableNo={setTableNo}
                onQueueNo={setQueueNo}
                onResi={setResi}
                onShippingLink={setShippingLink}
                onSchedule={setSchedule}
                onShipping={setShipping}
                onChange={() => setError('')}
                locked={digitalOnly}
                autoQueue={settings.autoQueueEnabled}
                marketplaceFee={marketplaceFee}
              />

              {orderType === 'online' && (
                <div className="order-image">
                  <div className="order-image-head">
                    <span>
                      Gambar pesanan <em>(opsional)</em>
                    </span>
                    {orderImage && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm danger-text"
                        onClick={() => setOrderImage('')}
                      >
                        <Icon name="trash" size={13} /> Hapus
                      </button>
                    )}
                  </div>
                  {orderImage ? (
                    <div className="order-image-preview">
                      <img src={orderImage} alt="Gambar pesanan online" />
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="order-image-drop"
                      onClick={() => orderImageRef.current?.click()}
                      disabled={imageBusy}
                    >
                      <Icon name="upload" size={16} />
                      {imageBusy ? 'Memproses gambar…' : 'Unggah gambar'}
                      <span>PNG atau JPG • mis. tangkapan pesanan atau bukti antar</span>
                    </button>
                  )}
                  <input
                    ref={orderImageRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden-file"
                    onChange={(event) => void handleOrderImage(event.target.files?.[0])}
                  />
                </div>
              )}

              <div className="field quick-notes-field">
                <span>
                  Catatan pelanggan <em>(opsional)</em>
                </span>
                <div className="quick-notes" role="group" aria-label="Catatan cepat pelanggan">
                  {QUICK_NOTE_GROUPS.map((group) => (
                    <div className="quick-notes-group" key={group.label}>
                      <span className="quick-notes-label">{group.label}</span>
                      <div className="quick-notes-chips">
                        {group.options.map((option) => {
                          const active = noteTokens.includes(option.toLowerCase());
                          const overflow =
                            !active && [...noteParts, option].join(', ').length > QUICK_NOTE_MAX;
                          return (
                            <button
                              key={option}
                              type="button"
                              className={`quick-note-chip ${active ? 'active' : ''}`}
                              aria-pressed={active}
                              disabled={overflow}
                              title={overflow ? 'Catatan penuh — hapus pilihan lain dulu' : option}
                              onClick={() => toggleQuickNote(option)}
                            >
                              {active && <Icon name="check" size={11} />}
                              {option}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Mis. tanpa gula, es sedikit, alergi kacang"
                  maxLength={QUICK_NOTE_MAX}
                />
                <span className="field-note quick-notes-counter">
                  Klik pilihan cepat di atas atau ketik manual. {note.length}/{QUICK_NOTE_MAX} karakter.
                </span>
              </div>

              <TipBlock
                tipType={tipType}
                tipFixed={tipFixed}
                tipPercent={tipPercent}
                tip={tip}
                percentValue={percentValue}
                total={totals.total}
                onTipType={setTipType}
                onTipFixed={setTipFixed}
                onTipPercent={setTipPercent}
                onChange={() => setError('')}
              />

              {giveawayReady && (
                <GiveawayBlock
                  settings={settings}
                  on={giveawayOn}
                  onToggle={() => setGiveawayOn((value) => !value)}
                />
              )}

              <SplitBillPanel
                splitOn={splitOn}
                rows={splitRows}
                grandTotal={grandTotal}
                splitSum={splitSum}
                splitCashTotal={splitCashTotal}
                splitQrisTotal={splitQrisTotal}
                onToggle={toggleSplit}
                onEvenSplit={applyEvenSplit}
                onAddRow={addSplitRow}
                onAmount={updateSplitAmount}
                onMethod={updateSplitMethod}
                onRemove={removeSplitRow}
                separateInvoices={separateInvoices}
                onToggleSeparate={() => setSeparateInvoices((value) => !value)}
              />

              {!splitOn && (
                <div className="pay-tabs">
                  <button
                    className={method === 'cash' ? 'active' : ''}
                    onClick={() => {
                      setMethod('cash');
                      setError('');
                      setNotice('');
                    }}
                  >
                    <Icon name="cash" size={17} /> Tunai
                  </button>
                  <button
                    className={method === 'qris' ? 'active' : ''}
                    onClick={() => {
                      setMethod('qris');
                      setError('');
                      setNotice('');
                    }}
                  >
                    <Icon name="qr" size={17} /> QRIS
                  </button>
                  {settings.transferEnabled && (
                    <button
                      className={method === 'transfer' ? 'active' : ''}
                      onClick={() => {
                        setMethod('transfer');
                        setError('');
                        setNotice('');
                      }}
                    >
                      <Icon name="wallet" size={17} /> Transfer
                    </button>
                  )}
                </div>
              )}

              {splitOn && (
                <div className="hint-box split-hint">
                  <Icon name="info" size={14} />{' '}
                  {splitCashTotal > 0 && splitQrisTotal > 0
                    ? 'Pembayaran gabungan: masukkan uang tunai yang diterima, lalu pindai QRIS untuk sisanya.'
                    : splitCashTotal > 0
                      ? 'Semua bagian dibayar tunai — masukkan uang yang diterima.'
                      : 'Semua bagian dibayar QRIS — satu QR untuk total bagian QRIS.'}
                </div>
              )}

              {cashPanelVisible ? (
                <CashPanel
                  paid={paid}
                  paidNum={paidNum}
                  cashDue={cashDue}
                  diff={diff}
                  splitOn={splitOn}
                  splitCashTotal={splitCashTotal}
                  splitQrisTotal={splitQrisTotal}
                  qrisPayload={'data' in qrisState ? qrisState.data.payload : undefined}
                  quickAmounts={quickAmounts}
                  error={error}
                  notice={notice}
                  onKey={pressKey}
                  onPaid={(raw) => {
                    setPaid(raw);
                    setError('');
                  }}
                  onQuick={(amount) => {
                    setPaid(String(amount));
                    setError('');
                  }}
                />
              ) : method === 'qris' ? (
                <QrisPanel
                  state={qrisState}
                  displayAmount={qrisDisplayAmount}
                  tip={tip}
                  percentValue={percentValue}
                  totalsTotal={totals.total}
                  settings={settings}
                  error={error}
                  notice={notice}
                  onDownload={downloadQr}
                  onCopy={copyPayload}
                  onGoSettings={onGoSettings}
                  onOpenFastCalc={onOpenFastCalc}
                />
              ) : (
                <TransferPanel
                  settings={settings}
                  amount={grandTotal}
                  error={error}
                  notice={notice}
                  onCopy={() => void copyTransferNumber()}
                  onGoSettings={onGoSettings}
                />
              )}
            </div>

            <div className="pay-share-row">
              <button
                type="button"
                className="btn btn-ghost btn-sm motion-action motion-share"
                onClick={openDraftShare}
                disabled={!cart.length}
              >
                <Icon name="share" size={14} /> Bagikan Struk
              </button>
            </div>

            <div className="modal-foot">
              <button
                className="btn btn-primary btn-block btn-lg"
                onClick={confirm}
                disabled={
                  !cart.length ||
                  (!splitOn && method === 'qris' && qrisAmount > 0 && 'error' in qrisState) ||
                  (splitOn && splitSum !== grandTotal)
                }
              >
                <Icon name={splitOn || method === 'cash' ? 'cash' : 'check'} size={18} />{' '}
                {splitOn
                  ? `Bayar Split ${rupiah(grandTotal)}`
                  : method === 'cash'
                    ? `Bayar ${rupiah(grandTotal)}`
                    : method === 'transfer'
                      ? 'Konfirmasi Transfer Diterima'
                      : 'Konfirmasi Pembayaran Diterima'}
              </button>
            </div>
          </>
        ) : (
          <div className="modal-body success-wrap">
            <div className="success-icon">
              <svg
                className="success-check"
                viewBox="0 0 48 48"
                role="img"
                aria-label="Pembayaran berhasil"
              >
                <circle className="success-ring" cx="24" cy="24" r="21" />
                <path className="success-tick" d="M14.5 25l6.8 6.8L34 16.6" />
              </svg>
              <span className="success-spark s1" aria-hidden="true" />
              <span className="success-spark s2" aria-hidden="true" />
              <span className="success-spark s3" aria-hidden="true" />
            </div>
            <h3>Pembayaran berhasil</h3>
            <p className="success-sub">
              No. Invoice <span className="mono">{tx.orderNo}</span> •{' '}
              {tx.method === 'qris'
                ? 'QRIS terverifikasi'
                : tx.method === 'transfer'
                  ? 'Transfer terverifikasi'
                  : 'Tunai'}
            </p>
            <div className="success-total">{rupiah(tx.total)}</div>

            {tx.orderImage && (
              <div className="order-image-preview success">
                <img src={tx.orderImage} alt="Gambar pesanan online" />
              </div>
            )}

            {(tx.orderType || tx.queueNo || tx.tableNo || tx.payments?.length) && (
              <div className="success-order-tags">
                <span>{ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}</span>
                {tx.queueNo && <span className="mono">Antrean {tx.queueNo}</span>}
                {tx.tableNo && <span>Meja {tx.tableNo}</span>}
                {tx.resi && <span className="mono">Resi {tx.resi}</span>}
                {tx.schedule && <span>Jadwal {formatDateTime(tx.schedule)}</span>}
                {(tx.shipping ?? 0) > 0 && <span>Ongkir {rupiah(tx.shipping ?? 0)}</span>}
                {tx.payments?.length ? <span>{tx.payments.length} bagian split</span> : null}
              </div>
            )}

            {tx.method === 'cash' ? (
              <div className="success-rows">
                <div>
                  <span>Uang diterima</span>
                  <strong>{rupiah(tx.paid)}</strong>
                </div>
                <div>
                  <span>Kembalian</span>
                  <strong className="text-green">{rupiah(tx.change)}</strong>
                </div>
                {(tx.tip ?? 0) > 0 && (
                  <div>
                    <span>Tip kasir{tx.tipPercent ? ` (${formatPercent(tx.tipPercent)}%)` : ''}</span>
                    <strong>{rupiah(tx.tip ?? 0)}</strong>
                  </div>
                )}
              </div>
            ) : tx.method === 'transfer' ? (
              <div className="success-rows">
                <div>
                  <span>Metode</span>
                  <strong>Transfer {settings.transferBank.trim()}</strong>
                </div>
                <div>
                  <span>Rekening tujuan</span>
                  <strong className="mono">{settings.transferNumber.trim()}</strong>
                </div>
                <div>
                  <span>Atas nama</span>
                  <strong>{settings.transferName.trim()}</strong>
                </div>
                {(tx.tip ?? 0) > 0 && (
                  <div>
                    <span>Tip kasir{tx.tipPercent ? ` (${formatPercent(tx.tipPercent)}%)` : ''}</span>
                    <strong>{rupiah(tx.tip ?? 0)}</strong>
                  </div>
                )}
              </div>
            ) : (
              <div className="success-qr">
                {tx.qrisPayload && <QrImage value={tx.qrisPayload} size={132} />}
                <span>
                  QRIS dinamis tersimpan di struk
                  {(tx.tip ?? 0) > 0
                    ? ` • tip merchant${tx.tipPercent ? ` ${formatPercent(tx.tipPercent)}%` : ''} ${rupiah(tx.tip ?? 0)}`
                    : ''}
                </span>
              </div>
            )}

            {tx.splitInvoices?.length ? (
              <div className="split-invoices">
                <div className="split-invoices-head">
                  <div>
                    <strong>Invoice per bagian</strong>
                    <span>
                      {tx.splitInvoices.length} invoice • omzet tetap satu dari {tx.orderNo}
                    </span>
                  </div>
                  <select
                    value={partPaper}
                    onChange={(event) => setPartPaper(Number(event.target.value) as PaperSize)}
                    aria-label="Ukuran kertas struk bagian"
                  >
                    {PAPER_SIZES.map((size) => (
                      <option key={size.value} value={size.value}>
                        {size.label}
                      </option>
                    ))}
                  </select>
                </div>
                {tx.splitInvoices.map((part) => (
                  <div className="split-invoice" key={part.orderNo}>
                    <div>
                      <strong className="mono">{part.orderNo}</strong>
                      <span>
                        {part.label} • {paymentLabel(part.method)}
                      </span>
                    </div>
                    <span className="mono">{rupiah(part.amount)}</span>
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => void printPartReceipt(part)}
                    >
                      <Icon name="receipt" size={14} /> Cetak
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            {tx.giveawayUrl && (
              <div className="giveaway-card">
                <div className="giveaway-card-title">🎊🎁 Kamu mendapatkan hadiah!</div>
                <p>{tx.giveawayMessage}</p>
                <a
                  className="btn btn-soft btn-block btn-sm"
                  href={tx.giveawayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="share" size={15} /> Claim hadiah sekarang
                </a>
                <span className="giveaway-card-url mono">{shortGiveawayUrl(tx.giveawayUrl, 48)}</span>
              </div>
            )}

            <div className="success-feedback">
              <div className="success-feedback-head">
                <strong>Saran &amp; masukan</strong>
                <span>Opsional — bantu kami meningkatkan kualitas produksi &amp; layanan</span>
              </div>
              {feedbackSent ? (
                <div className="success-feedback-thanks">
                  <Icon name="check" size={15} /> Terima kasih! Masukan Anda sudah kami terima.
                </div>
              ) : (
                <>
                  <textarea
                    rows={3}
                    value={feedbackText}
                    onChange={(event) => setFeedbackText(event.target.value)}
                    placeholder="Tulis saran, masukan, atau kritik untuk produk & layanan kami…"
                    aria-label="Saran dan masukan"
                  />
                  <button
                    className="btn btn-ghost btn-block btn-sm"
                    onClick={submitFeedback}
                    disabled={!feedbackText.trim()}
                  >
                    <Icon name="note" size={15} /> Kirim masukan
                  </button>
                </>
              )}
            </div>

            <div className="success-rating">
              <div className="success-rating-head">
                <strong>Rating pelayanan pelanggan</strong>
                <span>Opsional — tidak wajib diisi</span>
              </div>
              {ratingSent ? (
                <div className="success-rating-thanks">
                  <Icon name="check" size={15} /> Terima kasih! Rating {ratingStars}/5 tersimpan.
                </div>
              ) : (
                <>
                  <p className="success-rating-sub">Beri 5 bintang sesuai pengalaman pelanggan.</p>
                  <RatingStars value={ratingStars} onChange={setRatingStars} size={30} />
                  <button
                    className="btn btn-soft btn-block btn-sm"
                    onClick={submitRating}
                    disabled={ratingStars < 1}
                  >
                    Kirim rating {ratingStars ? `${ratingStars}/5` : ''}
                  </button>
                </>
              )}
            </div>

            <div className="success-actions">
              <button className="btn btn-primary btn-block motion-action motion-share" onClick={() => setShareOpen(true)}>
                <Icon name="share" size={16} /> Bagikan Struk + QRIS
              </button>
              <button className="btn btn-ghost btn-block" onClick={closeModal}>
                Transaksi Baru
              </button>
            </div>
          </div>
        )}

        <Suspense fallback={null}>
          <ShareDialog
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            tx={stage === 'success' ? tx : draftTx}
            unpaid={stage !== 'success'}
            onCancel={
              stage === 'success'
                ? undefined
                : () => {
                    clearCart();
                    setShareOpen(false);
                    onClose();
                  }
            }
          />
        </Suspense>
      </div>
    </div>
  );
}
