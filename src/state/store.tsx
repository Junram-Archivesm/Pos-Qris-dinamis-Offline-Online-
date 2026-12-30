import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type {
  CartItem,
  DiscountType,
  Feedback,
  FinanceEntry,
  LaundryStatus,
  LoyaltyMember,
  Note,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentSplit,
  Payroll,
  Product,
  Rating,
  Rental,
  RentalFnBItem,
  RentalUnit,
  SplitInvoice,
  StampCard,
  StoreSettings,
  Supplier,
  Totals,
  Transaction,
  Voucher,
} from '../types';
import { availableStock, isBundle, isUnlimitedStock, productCost } from '../lib/catalog';
import { DEFAULT_ORDER_STATUS, orderStatusOf } from '../lib/orders';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, transactionProfit } from '../lib/finance';
import { playAddBeep } from '../lib/beep';
import { DEFAULT_LAUNDRY_WA_TEMPLATE, LAUNDRY_STATUS_LABEL } from '../lib/laundry';
import { rentalBill, rentalCategory, rentalReservedQty, rentalUnitLabel } from '../lib/rental';
import {
  activeBusinessModes,
  buildModeProducts,
  BUSINESS_MODES,
  MODE_SETTING_KEYS,
  stashModeProducts,
  type BusinessMode,
  type ModeCatalogMap,
} from '../lib/businessModes';
import { migrateSettledReceivables } from '../lib/receivables';

export { transactionProfit };
import { usePersisted } from '../lib/storage';
import { recordActivity } from '../lib/activityLog';
import { rupiah, todayKey, uid } from '../lib/format';
import { sampleStaticQris, toDynamicQris } from '../lib/qris';
import { DEFAULT_QRIS_LOGO_SIZE } from '../lib/qrRender';
import { DEFAULT_GIVEAWAY_MESSAGE } from '../lib/giveaway';
import { PAYROLL_MESSAGE_DEFAULT } from '../lib/payroll';
import { productDiscount, wholesaleUnitPrice } from '../lib/productPricing';
import { isStampExpired, newStampToken, readStampToken, stampGoal, stampProgress } from '../lib/stamp';
import {
  isVoucherCode,
  newVoucherCode,
  normalizeVoucherCode,
  voucherDiscountFor,
  voucherStatus,
  type VoucherInput,
} from '../lib/voucher';
import {
  earnPoints,
  findMember,
  maxRedeemPoints,
  normalizePhone,
  redeemValue,
  tierOf,
} from '../lib/loyalty';

export const CATEGORIES = ['Kopi', 'Non-Kopi', 'Makanan', 'Snack', 'Dessert'];

function barcodeFor(id: string): string {
  return `899${id.replace(/\D/g, '').padStart(10, '0')}`;
}

/** Akhiran nomor invoice pecahan split: A, B, C… lalu 27, 28, … */
function splitSuffix(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

/** Transaksi uang muka rental yang dicatat saat sesi/kamar dimulai. */
function rentalDownPaymentTx(
  rental: Rental,
  method: PaymentMethod,
  cashier: string,
  orderNo: string,
  at: string,
): Transaction {
  const amount = Math.max(0, Math.round(rental.paidAmount ?? 0));
  const category = rentalCategory(rental.category);
  return {
    id: uid('tx'),
    orderNo,
    createdAt: at,
    items: [
      {
        productId: `rental-dp-${rental.id}`,
        key: `rental-dp-${rental.id}`,
        name: `${rental.unitName} • Uang muka ${rental.plannedUnits} ${rentalUnitLabel(rental.kind)}`,
        price: amount,
        qty: 1,
        emoji: category.emoji,
        cost: 0,
      },
    ],
    subtotal: amount,
    discount: 0,
    discountType: 'amount',
    discountValue: 0,
    taxPercent: 0,
    tax: 0,
    costTotal: 0,
    grossProfit: amount,
    total: amount,
    method,
    paid: amount,
    change: 0,
    customer: rental.customer,
    customerPhone: rental.phone,
    cashier,
    orderType: 'dine-in',
    orderStatus: 'done',
    statusUpdatedAt: at,
    paymentStatus: 'paid',
    paidAt: at,
    rental: true,
    note: `Uang muka rental ${rental.unitName}`,
  };
}

function p(
  id: string,
  name: string,
  sku: string,
  price: number,
  cost: number,
  stock: number,
  category: string,
  emoji: string,
  extras: Partial<Product> = {},
): Product {
  return {
    id,
    name,
    sku,
    barcode: barcodeFor(id),
    price,
    cost,
    stock,
    category,
    emoji,
    active: true,
    ...extras,
  };
}

export const seedProducts: Product[] = [
  p('p01', 'Espresso', 'KOP-001', 18000, 7000, 60, 'Kopi', '☕'),
  p('p02', 'Americano', 'KOP-002', 22000, 8000, 54, 'Kopi', '🖤'),
  p('p03', 'Kopi Susu Senja', 'KOP-003', 25000, 9500, 72, 'Kopi', '🥤', {
    addOns: [
      {
        id: 'ao-ice',
        name: 'Less Ice',
        options: [
          { id: 'ao-ice-normal', name: 'Es normal', price: 0 },
          { id: 'ao-ice-less', name: 'Less ice', price: 0 },
          { id: 'ao-ice-none', name: 'Tanpa es', price: 0 },
        ],
      },
      {
        id: 'ao-sugar',
        name: 'Less Sugar',
        options: [
          { id: 'ao-sugar-normal', name: 'Gula normal', price: 0 },
          { id: 'ao-sugar-less', name: 'Less sugar', price: 0 },
        ],
      },
    ],
  }),
  p('p04', 'Cappuccino', 'KOP-004', 28000, 11000, 40, 'Kopi', '☕'),
  p('p05', 'Caffe Latte', 'KOP-005', 28000, 11000, 38, 'Kopi', '🍶'),
  p('p06', 'V60 Manual Brew', 'KOP-006', 32000, 13000, 18, 'Kopi', '🫖'),
  p('p07', 'Matcha Latte', 'NON-001', 30000, 12500, 30, 'Non-Kopi', '🍵'),
  p('p08', 'Chocolate Ice', 'NON-002', 26000, 10000, 34, 'Non-Kopi', '🍫'),
  p('p09', 'Teh Lemon', 'NON-003', 18000, 5000, 48, 'Non-Kopi', '🍋'),
  p('p10', 'Air Mineral', 'NON-004', 8000, 3000, 96, 'Non-Kopi', '💧'),
  p('p11', 'Nasi Goreng Kampung', 'MKN-001', 35000, 16000, 25, 'Makanan', '🍛'),
  p('p12', 'Mie Goreng Spesial', 'MKN-002', 32000, 14000, 22, 'Makanan', '🍜', {
    addOns: [
      {
        id: 'ao-spicy',
        name: 'Level pedas',
        options: [
          { id: 'ao-spicy-1', name: 'Level 1', price: 0 },
          { id: 'ao-spicy-2', name: 'Level 2', price: 0 },
          { id: 'ao-spicy-3', name: 'Level 3', price: 0 },
          { id: 'ao-spicy-4', name: 'Level 4', price: 2000 },
          { id: 'ao-spicy-5', name: 'Level 5', price: 3000 },
        ],
      },
    ],
  }),
  p('p13', 'Ayam Geprek Sambal Ijo', 'MKN-003', 30000, 14000, 28, 'Makanan', '🍗'),
  p('p14', 'Roti Bakar Keju', 'MKN-004', 24000, 9000, 16, 'Makanan', '🍞'),
  p('p15', 'Kentang Goreng', 'SNK-001', 22000, 8000, 42, 'Snack', '🍟'),
  p('p16', 'Tahu Crispy', 'SNK-002', 18000, 6000, 36, 'Snack', '🧆'),
  p('p17', 'Pisang Goreng Madu', 'SNK-003', 20000, 7000, 24, 'Snack', '🍌'),
  p('p18', 'Croissant Butter', 'DSR-001', 26000, 11000, 14, 'Dessert', '🥐'),
  p('p19', 'Cheesecake Slice', 'DSR-002', 34000, 16000, 12, 'Dessert', '🍰'),
  p('p20', 'Brownies Fudge', 'DSR-003', 24000, 9500, 20, 'Dessert', '🍫'),
];

export const defaultSettings: StoreSettings = {
  name: 'Kopi Senja',
  tagline: 'Coffee & Kitchen',
  address: 'Jl. Merdeka No. 88, Jakarta Pusat',
  phone: '0812-3456-7890',
  website: '',
  taxPercent: 0,
  footerNote: 'Terima kasih atas kunjungan Anda. Sampai jumpa lagi!',
  staticQris: sampleStaticQris('KOPI SENJA'),
  qrisUploadedAt: '',
  qrisLogo: '',
  qrisLogoSize: DEFAULT_QRIS_LOGO_SIZE,
  qrisColorMode: 'classic',
  qrisColor1: '#0f172a',
  qrisColor2: '#1d4ed8',
  qrisGradient: 'diagonal',
  qrisShape: 'square',
  qrisTipTags: false,
  transferEnabled: false,
  transferName: '',
  transferBank: '',
  transferNumber: '',
  footerText: '© 2026 Kopi Senja • Dibuat untuk pelanggan kami.',
  cashier: 'Rina',
  giveawayEnabled: false,
  giveawayUrl: '',
  giveawayMessage: DEFAULT_GIVEAWAY_MESSAGE,
  giveawayMirrorOpen: false,
  voiceEnabled: true,
  voiceEngine: 'soundoftext',
  addToCartBeepEnabled: true,
  fullscreenEnabled: false,
  networkSpeedEnabled: true,
  animationsEnabled: true,
  bubbleScreenEnabled: false,
  accentColor: '#a84e1c',
  surfaceTone: 'warm',
  glassEnabled: false,
  glassColor1: '#f3d9c6',
  glassColor2: '#cfe0f5',
  glassGradient: 'diagonal',
  glassBlur: 14,
  glassImage: '',
  receiptTemplate: 'classic',
  autoPrintReceipt: false,
  printerConnection: 'bluetooth',
  receiptAccent: '#111827',
  wifiEnabled: false,
  wifiSsid: '',
  wifiUsername: '',
  wifiPassword: '',
  socialEnabled: false,
  socialText: '',
  assistiveTouchEnabled: false,
  stampEnabled: false,
  stampTitle: 'Kartu Stempel',
  stampGoal: 10,
  stampReward: '1 produk gratis',
  stampValidityDays: 90,
  stampColor1: '#a84e1c',
  stampColor2: '#f0b27a',
  stampNote: 'Tunjukkan kartu ini saat membayar untuk menambah stempel. Hadiah dapat diambil di kasir.',
  stampWaEnabled: true,
  voucherEnabled: false,
  supplierEnabled: false,
  wholesaleEnabled: false,
  laundryEnabled: false,
  laundryWaTemplate: DEFAULT_LAUNDRY_WA_TEMPLATE,
  rentalEnabled: false,
  rentalFnBEnabled: false,
  barbershopModeEnabled: false,
  steamModeEnabled: false,
  pharmacyModeEnabled: false,
  workshopModeEnabled: false,
  mixModeEnabled: false,
  payBeforeProcess: false,
  notificationsEnabled: true,
  notificationRetentionMonths: 1,
  autoQueueEnabled: true,
  pushEnabled: false,
  pushVapidPublicKey: '',
  driveClientId: '',
  driveAutoBackup: false,
  driveBackupFormat: 'sheet',
  driveLastBackupAt: '',
  payrollReminderEnabled: true,
  payrollReminderMessage: PAYROLL_MESSAGE_DEFAULT,
  payrollMaxRatio: 30,
  menuBanner: '',
  menuBanners: [],
  menuBannerInterval: 6,
  menuBannerCaption: 'Promo spesial hari ini — tanyakan ke kasir untuk paket hemat.',
  chatAutoplayVoice: true,
  detectEnabled: false,
  detectEngine: 'model',
  detectAiIntervalSec: 4,
  detectThreshold: 0.4,
  detectNormalize: 'imagenet',
  detectBackground: 'last',
  detectLabels: [],
  detectModelName: '',
  detectModelUpdatedAt: '',
};

export type FinanceCategories = { income: string[]; expense: string[] };

const defaultFinanceCategories: FinanceCategories = {
  income: [...INCOME_CATEGORIES],
  expense: [...EXPENSE_CATEGORIES],
};

type CheckoutInput = {
  method: PaymentMethod;
  paid: number;
  tip?: number;
  tipType?: 'fixed' | 'percent';
  tipPercent?: number;
  note?: string;
  giveaway?: { url: string; message: string };
  orderType?: OrderType;
  tableNo?: string;
  queueNo?: string;
  resi?: string;
  shippingLink?: string;
  schedule?: string;
  /** Ongkir/ongkos kirim yang ikut ditagihkan. */
  shipping?: number;
  /** Nama marketplace untuk pesanan online. */
  platformName?: string;
  /** Biaya platform marketplace yang ditanggung penjual. */
  platformFee?: number;
  /** Gambar pesanan online (data URL) — opsional. */
  orderImage?: string;
  /** Split bill: rincian pembayaran per bagian. */
  payments?: PaymentSplit[];
  /** Pecah split bill: tiap bagian dapat nomor invoice & struk sendiri. */
  separateInvoices?: boolean;
  /** Simpan sebagai piutang: belum dibayar, dibayar nanti dari halaman Piutang. */
  deferred?: boolean;
  /** Kartu stempel pelanggan yang ikut dicetak di struk (QR kedua). */
  stampCardId?: string;
  /** Nomor WhatsApp pelanggan untuk menagih piutang — opsional. */
  customerPhone?: string;
};

export type StampResult = { ok: boolean; message: string; card?: StampCard; full?: boolean };

type StoreValue = {
  products: Product[];
  settings: StoreSettings;
  transactions: Transaction[];
  cart: CartItem[];
  discountType: DiscountType;
  discountValue: number;
  customer: string;
  totals: Totals;
  financeEntries: FinanceEntry[];
  payrolls: Payroll[];
  addPayroll: (entry: Omit<Payroll, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updatePayroll: (id: string, patch: Partial<Payroll>) => void;
  deletePayroll: (id: string) => void;
  notes: Note[];
  ratings: Rating[];
  addRating: (rating: Omit<Rating, 'id' | 'createdAt'>) => void;
  feedbacks: Feedback[];
  addFeedback: (feedback: Omit<Feedback, 'id' | 'createdAt'>) => void;
  financeCategories: FinanceCategories;
  addFinanceCategory: (type: 'income' | 'expense', name: string) => void;
  deleteFinanceCategory: (type: 'income' | 'expense', name: string) => void;
  addFinance: (entry: Omit<FinanceEntry, 'id' | 'createdAt'>) => void;
  deleteFinance: (id: string) => void;
  saveNote: (note: Note) => void;
  deleteNote: (id: string) => void;
  stampCards: StampCard[];
  activeStampCardId: string;
  setActiveStampCard: (id: string) => void;
  /** Member loyalitas & poin yang ditukar pada transaksi berjalan. */
  members: LoyaltyMember[];
  loyaltyPhone: string;
  loyaltyMember: LoyaltyMember | null;
  loyaltyPointsUsed: number;
  loyaltyMaxPoints: number;
  loyaltyDiscount: number;
  loyaltyEarnPreview: number;
  setLoyaltyPhone: (phone: string) => void;
  setLoyaltyRedeem: (points: number) => void;
  registerMember: (name: string) => LoyaltyMember | null;
  clearLoyalty: () => void;
  createStampCard: (input: { name: string; phone: string; expiresAt: string }) => StampCard;
  deleteStampCard: (id: string) => void;
  addStamp: (raw: string) => StampResult;
  redeemStamp: (id: string) => StampResult;
  /** Voucher diskon (opsional, dari layar kasir). */
  /** Supplier/pemasok barang (fitur opsional). */
  suppliers: Supplier[];
  createSupplier: (input: { name: string; phone: string; address?: string; note?: string }) => Supplier;
  updateSupplier: (id: string, patch: Partial<Pick<Supplier, 'name' | 'phone' | 'address' | 'note'>>) => void;
  deleteSupplier: (id: string) => void;
  vouchers: Voucher[];
  activeVoucher: Voucher | null;
  voucherDiscount: number;
  createVoucher: (input: VoucherInput) => Voucher;
  deleteVoucher: (id: string) => void;
  applyVoucher: (raw: string) => { ok: boolean; message: string };
  clearVoucher: () => void;
  addItem: (product: Product, choice?: { addOns?: string[]; addOnPrice?: number }) => void;
  setQty: (lineKey: string, qty: number) => void;
  removeItem: (lineKey: string) => void;
  clearCart: () => void;
  setDiscountType: (type: DiscountType) => void;
  setDiscountValue: (value: number) => void;
  setCustomer: (value: string) => void;
  saveProduct: (product: Product) => void;
  deleteProduct: (id: string) => void;
  addStock: (id: string, qty: number) => void;
  reduceStock: (ids: string[], qty?: number) => void;
  updateSettings: (patch: Partial<StoreSettings>) => void;
  checkout: (input: CheckoutInput) => Transaction;
  settleReceivable: (id: string, input: { method: PaymentMethod; paid?: number }) => void;
  setReceivablePhone: (id: string, phone: string) => void;
  setOrderStatus: (id: string, status: OrderStatus) => void;
  /** Ubah status cucian pada Mode Laundry. */
  setLaundryStatus: (id: string, status: LaundryStatus) => void;
  /** Unit rental (PS/billiard/hotel/homestay) & sesi berjalan. */
  rentalUnits: RentalUnit[];
  rentals: Rental[];
  saveRentalUnit: (unit: RentalUnit) => void;
  deleteRentalUnit: (id: string) => void;
  startRental: (input: {
    unitId: string;
    customer: string;
    phone?: string;
    duration: number;
    method?: PaymentMethod;
  }) => Rental;
  addRentalItem: (rentalId: string, item: RentalFnBItem) => boolean;
  setRentalItemQty: (rentalId: string, productId: string, qty: number) => void;
  /** Pindahkan isi keranjang kasir menjadi tagihan F&B sesi/kamar. */
  addCartToRental: (rentalId: string) => { ok: boolean; message: string };
  finishRental: (rentalId: string, method?: PaymentMethod) => Transaction | null;
  deleteTransactions: (ids: string[]) => void;
  /** Kembalikan transaksi dari draft hapus ke laporan. */
  restoreTransactions: (items: Transaction[]) => void;
  resetTransactions: () => void;
  resetAll: () => void;
};

const StoreContext = createContext<StoreValue | null>(null);

/** Daftar tersimpan yang rusak/format lama diubah jadi array aman agar halaman tidak crash. */
function asObjectArray<T>(value: unknown, fallback: T[] = []): T[] {
  return Array.isArray(value)
    ? (value.filter((item) => item !== null && typeof item === 'object') as T[])
    : fallback;
}

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const asFiniteNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const normalizeProductList = (value: unknown, fallback: Product[]): Product[] =>
  asObjectArray<Product>(value, fallback)
    .filter((product) => typeof product.id === 'string' && typeof product.name === 'string')
    .map((product) => ({
      ...product,
      name: asString(product.name),
      sku: asString(product.sku),
      category: asString(product.category, 'Lainnya'),
      emoji: asString(product.emoji, '🛒'),
      price: asFiniteNumber(product.price),
      cost: asFiniteNumber(product.cost),
      stock: asFiniteNumber(product.stock),
      active: product.active !== false,
      bundleItems: Array.isArray(product.bundleItems) ? product.bundleItems : undefined,
      addOns: Array.isArray(product.addOns) ? product.addOns : undefined,
      recipe: Array.isArray(product.recipe) ? product.recipe : undefined,
      wholesaleTiers: Array.isArray(product.wholesaleTiers) ? product.wholesaleTiers : undefined,
      detectLabels: Array.isArray(product.detectLabels) ? product.detectLabels : undefined,
    }));

const normalizeProducts = (value: unknown): Product[] => normalizeProductList(value, seedProducts);

const normalizeModeCatalogs = (value: unknown): ModeCatalogMap => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const next: ModeCatalogMap = {};
  BUSINESS_MODES.forEach((mode) => {
    if (Array.isArray(record[mode.id])) {
      next[mode.id] = normalizeProductList(record[mode.id], []);
    }
  });
  return next;
};

const asPaymentMethod = (value: unknown): PaymentMethod =>
  value === 'qris' || value === 'transfer' ? value : 'cash';

const normalizePayments = (value: unknown): PaymentSplit[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const list = value
    .filter((part): part is Partial<PaymentSplit> => Boolean(part) && typeof part === 'object')
    .map((part) => ({
      id: asString(part.id),
      label: asString(part.label),
      method: asPaymentMethod(part.method),
      amount: asFiniteNumber(part.amount),
    }));
  return list.length ? list : undefined;
};

const normalizeSplitInvoices = (value: unknown): SplitInvoice[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const list = value
    .filter((part): part is Partial<SplitInvoice> => Boolean(part) && typeof part === 'object')
    .map((part) => ({
      orderNo: asString(part.orderNo),
      label: asString(part.label),
      method: asPaymentMethod(part.method),
      amount: asFiniteNumber(part.amount),
    }));
  return list.length ? list : undefined;
};

const normalizeTransactions = (value: unknown): Transaction[] =>
  asObjectArray<Transaction>(value).map((tx) => ({
    ...tx,
    orderNo: asString(tx.orderNo),
    customer: asString(tx.customer),
    createdAt: asString(tx.createdAt),
    discountType: tx.discountType === 'amount' ? 'amount' : 'percent',
    method: asPaymentMethod(tx.method),
    subtotal: asFiniteNumber(tx.subtotal),
    discount: asFiniteNumber(tx.discount),
    tax: asFiniteNumber(tx.tax),
    tip: asFiniteNumber(tx.tip),
    total: asFiniteNumber(tx.total),
    paid: asFiniteNumber(tx.paid),
    change: asFiniteNumber(tx.change),
    shipping: tx.shipping === undefined ? undefined : asFiniteNumber(tx.shipping),
    payments: normalizePayments(tx.payments),
    splitInvoices: normalizeSplitInvoices(tx.splitInvoices),
    items: Array.isArray(tx.items)
      ? tx.items
          .filter((item) => item !== null && typeof item === 'object')
          .map((item) => ({
            ...item,
            name: asString(item.name),
            qty: asFiniteNumber(item.qty),
            price: asFiniteNumber(item.price),
            cost: item.cost === undefined ? undefined : asFiniteNumber(item.cost),
            emoji: asString(item.emoji, '🛒'),
          }))
      : [],
  }));

const normalizeCart = (value: unknown): CartItem[] =>
  asObjectArray<CartItem>(value)
    .filter(
      (item) =>
        typeof item.productId === 'string' &&
        typeof item.name === 'string' &&
        Number.isFinite(item.qty) &&
        Number.isFinite(item.price),
    );

const normalizeFinanceEntries = (value: unknown): FinanceEntry[] =>
  asObjectArray<FinanceEntry>(value).map((entry) => ({
    ...entry,
    category: asString(entry.category),
    note: asString(entry.note),
    amount: asFiniteNumber(entry.amount),
    date: asString(entry.date, asString(entry.createdAt)),
    type: entry.type === 'income' ? 'income' : 'expense',
  }));

const normalizePayrolls = (value: unknown): Payroll[] =>
  asObjectArray<Payroll>(value).map((payroll) => ({
    ...payroll,
    name: asString(payroll.name),
    period: payroll.period === 'weekly' ? 'weekly' : 'monthly',
    amount: asFiniteNumber(payroll.amount),
    dueDate: asString(payroll.dueDate),
  }));

const normalizeNotes = (value: unknown): Note[] =>
  asObjectArray<Note>(value).map((note) => ({
    ...note,
    title: asString(note.title),
    body: asString(note.body),
    attachments: Array.isArray(note.attachments) ? note.attachments : undefined,
  }));

const normalizeRatings = (value: unknown): Rating[] =>
  asObjectArray<Rating>(value).map((rating) => ({
    ...rating,
    orderNo: asString(rating.orderNo),
    stars: asFiniteNumber(rating.stars),
  }));

const normalizeFeedbacks = (value: unknown): Feedback[] =>
  asObjectArray<Feedback>(value).map((feedback) => ({
    ...feedback,
    orderNo: asString(feedback.orderNo),
    text: asString(feedback.text),
  }));

const normalizeStampCards = (value: unknown): StampCard[] =>
  asObjectArray<StampCard>(value).map((card) => ({
    ...card,
    token: asString(card.token),
    name: asString(card.name),
    phone: asString(card.phone),
    expiresAt: asString(card.expiresAt),
    stamps: asFiniteNumber(card.stamps),
    redeemed: asFiniteNumber(card.redeemed),
  }));

const normalizeSuppliers = (value: unknown): Supplier[] =>
  asObjectArray<Supplier>(value).map((supplier) => ({
    ...supplier,
    name: asString(supplier.name),
    phone: asString(supplier.phone),
  }));

const normalizeRentalUnits = (value: unknown): RentalUnit[] =>
  asObjectArray<RentalUnit>(value).map((unit) => ({
    ...unit,
    name: asString(unit.name),
    category: asString(unit.category),
    rate: asFiniteNumber(unit.rate),
    defaultDuration: asFiniteNumber(unit.defaultDuration, 1),
    kind: unit.kind === 'lodging' ? 'lodging' : 'session',
    paymentRule: unit.paymentRule === 'prepay' ? 'prepay' : 'postpay',
  }));

const normalizeRentals = (value: unknown): Rental[] =>
  asObjectArray<Rental>(value).map((rental) => ({
    ...rental,
    unitName: asString(rental.unitName),
    customer: asString(rental.customer),
    startedAt: asString(rental.startedAt),
    fnbItems: Array.isArray(rental.fnbItems) ? rental.fnbItems : [],
  }));

const normalizeVouchers = (value: unknown): Voucher[] =>
  asObjectArray<Voucher>(value).map((voucher) => ({
    ...voucher,
    code: asString(voucher.code),
    value: asFiniteNumber(voucher.value),
    minSpend: asFiniteNumber(voucher.minSpend),
    maxUses: asFiniteNumber(voucher.maxUses),
    uses: asFiniteNumber(voucher.uses),
  }));

const normalizeMembers = (value: unknown): LoyaltyMember[] =>
  asObjectArray<LoyaltyMember>(value).map((member) => ({
    ...member,
    name: asString(member.name),
    phone: asString(member.phone),
    points: asFiniteNumber(member.points),
    totalSpend: asFiniteNumber(member.totalSpend),
    visits: asFiniteNumber(member.visits),
  }));

const normalizeFinanceCategories = (value: unknown): FinanceCategories => {
  const record = value && typeof value === 'object' ? (value as Partial<FinanceCategories>) : {};
  const pick = (list: unknown, fallback: string[]) => {
    const picked = Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
    return picked.length ? picked : [...fallback];
  };
  return {
    income: pick(record.income, defaultFinanceCategories.income),
    expense: pick(record.expense, defaultFinanceCategories.expense),
  };
};

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const COLOR_SETTING_KEYS = new Set<keyof StoreSettings>([
  'accentColor',
  'glassColor1',
  'glassColor2',
  'qrisColor1',
  'qrisColor2',
  'receiptAccent',
  'stampColor1',
  'stampColor2',
]);

/** Gabungkan pengaturan tersimpan dengan default; tipe yang salah diganti nilai aman. */
function sanitizeSettings(value: unknown): StoreSettings {
  const stored =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const merged = { ...defaultSettings };
  const target = merged as unknown as Record<string, unknown>;
  (Object.keys(defaultSettings) as (keyof StoreSettings)[]).forEach((key) => {
    const fallback = defaultSettings[key];
    const raw = stored[key as string];
    if (raw === undefined) return;
    if (Array.isArray(fallback)) {
      if (Array.isArray(raw)) {
        target[key as string] = raw.filter((item): item is string => typeof item === 'string');
      }
    } else if (typeof fallback === 'boolean') {
      if (typeof raw === 'boolean') target[key as string] = raw;
    } else if (typeof fallback === 'number') {
      if (typeof raw === 'number' && Number.isFinite(raw)) target[key as string] = raw;
    } else if (typeof fallback === 'string') {
      if (typeof raw === 'string' && (!COLOR_SETTING_KEYS.has(key) || HEX_COLOR_RE.test(raw.trim()))) {
        target[key as string] = raw;
      }
    }
  });
  // Nilai lama/rusak diganti nilai aman supaya tampilan tidak crash.
  if (!Array.isArray(merged.menuBanners)) merged.menuBanners = [];
  merged.menuBanners = merged.menuBanners.filter((src): src is string => typeof src === 'string');
  if (!Array.isArray(merged.detectLabels)) merged.detectLabels = [...defaultSettings.detectLabels];
  merged.detectLabels = merged.detectLabels.filter((label): label is string => typeof label === 'string');
  merged.name = asString(merged.name).trim() ? merged.name : defaultSettings.name;
  merged.footerText = asString(merged.footerText, defaultSettings.footerText);
  merged.menuBannerCaption = asString(merged.menuBannerCaption, defaultSettings.menuBannerCaption);
  // Versi lama: ukuran default tersimpan 22% (sebelum logo bawaan) atau 20% (sebelum jadi 17%).
  if (!merged.qrisLogo && (merged.qrisLogoSize === 22 || merged.qrisLogoSize === 20)) {
    merged.qrisLogoSize = DEFAULT_QRIS_LOGO_SIZE;
  }
  return merged;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = usePersisted<Product[]>('kasir.products.v1', seedProducts, normalizeProducts);
  // Katalog per mode usaha + salinan katalog toko biasa sebelum masuk mode.
  const [modeCatalogs, setModeCatalogs] = usePersisted<ModeCatalogMap>(
    'kasir.modeCatalogs.v1',
    {},
    normalizeModeCatalogs,
  );
  const [modeBaseProducts, setModeBaseProducts] = usePersisted<Product[]>(
    'kasir.modeBaseProducts.v1',
    [],
    (value) => normalizeProductList(value, []),
  );
  const [storedSettings, setSettings] = usePersisted<StoreSettings>('kasir.settings.v1', defaultSettings);
  // Merge with defaults so settings saved by older versions keep working.
  const settings = useMemo<StoreSettings>(() => sanitizeSettings(storedSettings), [storedSettings]);
  const [transactions, setTransactions] = usePersisted<Transaction[]>(
    'kasir.transactions.v1',
    [],
    normalizeTransactions,
  );
  const [cart, setCart] = usePersisted<CartItem[]>('kasir.cart.v1', [], normalizeCart);
  const [discountType, setDiscountType] = usePersisted<DiscountType>(
    'kasir.discountType.v1',
    'percent',
    (value) => (value === 'amount' ? 'amount' : 'percent'),
  );
  const [discountValue, setDiscountValue] = usePersisted<number>(
    'kasir.discountValue.v1',
    0,
    (value) => Math.max(0, asFiniteNumber(value)),
  );
  const [customer, setCustomer] = usePersisted<string>('kasir.customer.v1', '', (value) => asString(value));
  const [financeEntries, setFinanceEntries] = usePersisted<FinanceEntry[]>(
    'kasir.finance.v1',
    [],
    normalizeFinanceEntries,
  );
  const [payrolls, setPayrolls] = usePersisted<Payroll[]>('kasir.payrolls.v1', [], normalizePayrolls);
  const [notes, setNotes] = usePersisted<Note[]>('kasir.notes.v1', [], normalizeNotes);
  const [ratings, setRatings] = usePersisted<Rating[]>('kasir.ratings.v1', [], normalizeRatings);
  const [feedbacks, setFeedbacks] = usePersisted<Feedback[]>('kasir.feedbacks.v1', [], normalizeFeedbacks);
  const [financeCategories, setFinanceCategories] = usePersisted<FinanceCategories>(
    'kasir.financeCategories.v1',
    defaultFinanceCategories,
    normalizeFinanceCategories,
  );
  const [stampCards, setStampCards] = usePersisted<StampCard[]>(
    'kasir.stampCards.v1',
    [],
    normalizeStampCards,
  );
  const [activeStampCardId, setActiveStampCardId] = usePersisted<string>(
    'kasir.activeStampCard.v1',
    '',
    (value) => asString(value),
  );
  const [suppliers, setSuppliers] = usePersisted<Supplier[]>('kasir.suppliers.v1', [], normalizeSuppliers);
  const [rentalUnits, setRentalUnits] = usePersisted<RentalUnit[]>(
    'kasir.rentalUnits.v1',
    [],
    normalizeRentalUnits,
  );
  const [rentals, setRentals] = usePersisted<Rental[]>('kasir.rentals.v1', [], normalizeRentals);
  const [vouchers, setVouchers] = usePersisted<Voucher[]>('kasir.vouchers.v1', [], normalizeVouchers);
  const [activeVoucherCode, setActiveVoucherCode] = usePersisted<string>(
    'kasir.activeVoucher.v1',
    '',
    (value) => asString(value),
  );
  const [members, setMembers] = usePersisted<LoyaltyMember[]>('kasir.members.v1', [], normalizeMembers);
  const [loyaltyPhone, setLoyaltyPhone] = usePersisted<string>(
    'kasir.loyaltyPhone.v1',
    '',
    (value) => asString(value),
  );
  const [loyaltyRedeem, setLoyaltyRedeem] = usePersisted<number>(
    'kasir.loyaltyRedeem.v1',
    0,
    (value) => Math.max(0, asFiniteNumber(value)),
  );

  // Sesi prepay lama yang sudah aktif sebelum perbaikan bisa belum punya
  // transaksi uang muka. Catat sekarang dengan waktu bayar aslinya agar kas
  // laci dan rekap shift tetap benar.
  useEffect(() => {
    const missing = rentals.filter((rental) => {
      if (rental.status !== 'active' || rental.paymentRule !== 'prepay') return false;
      if ((rental.paidAmount ?? 0) <= 0) return false;
      const dpId = `rental-dp-${rental.id}`;
      return !transactions.some((tx) => tx.items?.some((item) => item.productId === dpId));
    });
    if (!missing.length) return;
    const extra: Transaction[] = [];
    missing.forEach((rental) => {
      const at = rental.paidAt || rental.startedAt;
      const key = todayKey(at);
      const seq = [...transactions, ...extra].filter((tx) => todayKey(tx.createdAt) === key).length + 1;
      const orderNo = `DP-${key.slice(2).replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
      extra.push(rentalDownPaymentTx(rental, rental.method ?? 'cash', settings.cashier, orderNo, at));
    });
    setTransactions((prev) => [...extra, ...prev]);
  }, [rentals, transactions, settings.cashier, setTransactions]);

  // Data lama: piutang yang dilunasi sebelum pembaruan belum punya
  // settledReceivableAt. Tandai ulang dari paidAt agar tetap tampil di riwayat.
  useEffect(() => {
    setTransactions((prev) => {
      const next = migrateSettledReceivables(prev);
      return next === prev ? prev : next;
    });
  }, [setTransactions]);

  const cartSubtotal = useMemo(
    () => Math.round(cart.reduce((sum, item) => sum + item.price * item.qty, 0)),
    [cart],
  );
  const loyaltyMember = useMemo(() => findMember(members, loyaltyPhone), [members, loyaltyPhone]);
  const manualDiscount = useMemo(() => {
    const raw = discountType === 'percent' ? (cartSubtotal * discountValue) / 100 : discountValue;
    return Math.min(Math.max(0, Math.round(raw)), cartSubtotal);
  }, [cartSubtotal, discountType, discountValue]);
  const activeVoucher = useMemo(
    () =>
      settings.voucherEnabled
        ? vouchers.find((voucher) => voucher.code === activeVoucherCode) ?? null
        : null,
    [settings.voucherEnabled, vouchers, activeVoucherCode],
  );
  const voucherDiscount = activeVoucher ? voucherDiscountFor(activeVoucher, cartSubtotal) : 0;
  // Poin yang benar-benar dipakai: dibatasi sisa poin member dan 50% tagihan.
  const loyaltyMaxPoints = maxRedeemPoints(loyaltyMember, cartSubtotal, manualDiscount + voucherDiscount);
  const loyaltyPointsUsed = Math.max(0, Math.min(Math.round(loyaltyRedeem), loyaltyMaxPoints));
  const loyaltyDiscount = loyaltyMember ? redeemValue(loyaltyPointsUsed) : 0;

  const totals = useMemo<Totals>(() => {
    const subtotal = cartSubtotal;
    const discount = Math.min(manualDiscount + loyaltyDiscount + voucherDiscount, subtotal);
    const taxable = subtotal - discount;
    const tax = Math.round((taxable * (settings.taxPercent || 0)) / 100);
    const costTotal = Math.round(cart.reduce((sum, item) => sum + (item.cost ?? 0) * item.qty, 0));
    return {
      subtotal,
      discount,
      taxable,
      tax,
      total: taxable + tax,
      itemCount: cart.reduce((sum, item) => sum + item.qty, 0),
      costTotal,
      grossProfit: taxable - costTotal,
    };
  }, [cart, cartSubtotal, manualDiscount, loyaltyDiscount, voucherDiscount, settings.taxPercent]);

  // Perkiraan poin yang didapat dari transaksi berjalan (dipakai panel Kasir).
  const loyaltyEarnPreview = loyaltyMember
    ? earnPoints(totals.total, tierOf(loyaltyMember.totalSpend + totals.total))
    : 0;

  const createVoucher = useCallback(
    (input: VoucherInput): Voucher => {
      const now = new Date().toISOString();
      const wanted = normalizeVoucherCode(input.code ?? '');
      let code =
        isVoucherCode(wanted) && !vouchers.some((voucher) => voucher.code === wanted)
          ? wanted
          : newVoucherCode();
      while (vouchers.some((voucher) => voucher.code === code)) {
        code = newVoucherCode();
      }
      const voucher: Voucher = {
        id: uid('vch'),
        code,
        discountType: input.discountType,
        value: Math.max(0, Math.round(input.value)),
        minSpend: Math.max(0, Math.round(input.minSpend ?? 0)),
        expiresAt: input.expiresAt || todayKey(),
        maxUses: Math.max(0, Math.round(input.maxUses ?? 0)),
        uses: 0,
        createdAt: now,
        updatedAt: now,
      };
      setVouchers((prev) => [voucher, ...prev]);
      return voucher;
    },
    [vouchers, setVouchers],
  );

  const deleteVoucher = useCallback(
    (id: string) => {
      const target = vouchers.find((voucher) => voucher.id === id);
      setVouchers((prev) => prev.filter((voucher) => voucher.id !== id));
      if (target && target.code === activeVoucherCode) setActiveVoucherCode('');
    },
    [vouchers, activeVoucherCode, setVouchers, setActiveVoucherCode],
  );

  const applyVoucher = useCallback(
    (raw: string): { ok: boolean; message: string } => {
      if (!settings.voucherEnabled) {
        return { ok: false, message: 'Voucher nonaktif. Aktifkan dulu di panel voucher.' };
      }
      const code = normalizeVoucherCode(raw);
      const voucher = vouchers.find((entry) => entry.code === code);
      if (!voucher) return { ok: false, message: `Kode voucher ${code} tidak ditemukan.` };
      const status = voucherStatus(voucher);
      if (status === 'expired') return { ok: false, message: `Voucher ${code} sudah kadaluarsa.` };
      if (status === 'used') return { ok: false, message: `Voucher ${code} sudah habis dipakai.` };
      if (status === 'reserved' && code !== activeVoucherCode) {
        return { ok: false, message: `Voucher ${code} sudah terpakai dan menunggu pembayaran.` };
      }
      if (voucher.minSpend > 0 && cartSubtotal < voucher.minSpend) {
        return { ok: false, message: `Voucher butuh belanja minimal ${rupiah(voucher.minSpend)}.` };
      }
      setActiveVoucherCode(code);
      // Voucher langsung berstatus terpakai sejak dipindai, sampai pembayaran diverifikasi.
      if (!voucher.reservedAt) {
        const now = new Date().toISOString();
        setVouchers((prev) =>
          prev.map((entry) =>
            entry.id === voucher.id ? { ...entry, reservedAt: now, updatedAt: now } : entry,
          ),
        );
      }
      return {
        ok: true,
        message: `Voucher ${code} terpakai, menunggu pembayaran: potongan ${rupiah(voucherDiscountFor(voucher, cartSubtotal))}.`,
      };
    },
    [settings.voucherEnabled, vouchers, cartSubtotal, activeVoucherCode, setActiveVoucherCode, setVouchers],
  );

  const clearVoucher = useCallback(() => {
    const code = activeVoucherCode;
    setActiveVoucherCode('');
    if (!code) return;
    // Voucher dilepas sebelum bayar: kembalikan statusnya jadi aktif.
    const now = new Date().toISOString();
    setVouchers((prev) =>
      prev.map((voucher) =>
        voucher.code === code && voucher.reservedAt
          ? { ...voucher, reservedAt: undefined, updatedAt: now }
          : voucher,
      ),
    );
  }, [activeVoucherCode, setActiveVoucherCode, setVouchers]);

  const addItem = useCallback(
    (product: Product, choice?: { addOns?: string[]; addOnPrice?: number }) => {
      const addOnPrice = Math.max(0, Math.round(choice?.addOnPrice ?? 0));
      const addOns = choice?.addOns?.filter(Boolean) ?? [];
      const originalPrice = productDiscount(product) > 0 ? product.price : undefined;
      const stock = availableStock(product, products);
      // Produk dengan add-on berbeda menjadi baris keranjang sendiri.
      const key = addOns.length ? `${product.id}::${addOns.join('|')}` : product.id;
      // Bip pendek hanya bila produk benar-benar masuk keranjang (stok masih ada).
      const inCart = cart.find((item) => (item.key ?? item.productId) === key)?.qty ?? 0;
      const totalForProduct = cart
        .filter((item) => item.productId === product.id)
        .reduce((sum, item) => sum + item.qty, 0);
      if (Number.isFinite(stock) && totalForProduct >= stock) return;
      if (settings.addToCartBeepEnabled && inCart < stock) playAddBeep();
      const nextQty = inCart + 1;
      // Harga grosir dipakai otomatis saat jumlah item mencapai minimal qty.
      const price = wholesaleUnitPrice(product, nextQty, settings.wholesaleEnabled) + addOnPrice;
      setCart((prev) => {
        const existing = prev.find((item) => (item.key ?? item.productId) === key);
        if (existing) {
          if (existing.qty >= stock) return prev;
          return prev.map((item) => {
            if ((item.key ?? item.productId) !== key) return item;
            const qty = item.qty + 1;
            return {
              ...item,
              qty,
              price: wholesaleUnitPrice(product, qty, settings.wholesaleEnabled) + addOnPrice,
            };
          });
        }
        return [
          ...prev,
          {
            productId: product.id,
            key,
            name: product.name,
            price,
            qty: 1,
            emoji: product.emoji,
            image: product.image,
            cost: productCost(product, products),
            originalPrice,
            bundleItems: isBundle(product) ? product.bundleItems : undefined,
            digital: isUnlimitedStock(product) || undefined,
            addOns: addOns.length ? addOns : undefined,
            addOnPrice: addOnPrice || undefined,
            unit: product.unit?.trim() || undefined,
            soldByWeight: product.soldByWeight || undefined,
          },
        ];
      });
    },
    [products, cart, setCart, settings.wholesaleEnabled, settings.addToCartBeepEnabled],
  );

  const setQty = useCallback(
    (lineKey: string, qty: number) => {
      setCart((prev) => {
        const line = prev.find((item) => (item.key ?? item.productId) === lineKey);
        if (!line) return prev;
        const product = products.find((item) => item.id === line.productId);
        const stock = product ? availableStock(product, products) : 0;
        // Stok dipakai bersama oleh semua varian add-on produk yang sama.
        const otherQty = prev
          .filter((item) => item.productId === line.productId && (item.key ?? item.productId) !== lineKey)
          .reduce((sum, item) => sum + item.qty, 0);
        // Jumlah pecahan (produk berbasis berat) dibatasi 3 desimal.
        const wanted = Math.round((Number(qty) || 0) * 1000) / 1000;
        const safeQty = Math.max(0, Math.min(wanted, stock - otherQty));
        return safeQty === 0
          ? prev.filter((item) => (item.key ?? item.productId) !== lineKey)
          : prev.map((item) => {
              if ((item.key ?? item.productId) !== lineKey) return item;
              const price = product
                ? wholesaleUnitPrice(product, safeQty, settings.wholesaleEnabled) +
                  (item.addOnPrice ?? 0)
                : item.price;
              return { ...item, qty: safeQty, price };
            });
      });
    },
    [products, setCart, settings.wholesaleEnabled],
  );

  const removeItem = useCallback(
    (lineKey: string) =>
      setCart((prev) => prev.filter((item) => (item.key ?? item.productId) !== lineKey)),
    [setCart],
  );

  const clearCart = useCallback(() => {
    setCart([]);
    setDiscountValue(0);
    setCustomer('');
  }, [setCart, setDiscountValue, setCustomer]);

  const saveProduct = useCallback(
    (product: Product) => {
      setProducts((prev) => {
        const exists = prev.some((item) => item.id === product.id);
        return exists ? prev.map((item) => (item.id === product.id ? product : item)) : [product, ...prev];
      });
      const exists = products.some((item) => item.id === product.id);
      recordActivity({
        action: exists ? 'Ubah produk' : 'Tambah produk',
        detail: `${product.name} • stok ${product.stock}`,
        actor: settings.cashier,
      });
    },
    [products, setProducts, settings.cashier],
  );

  const deleteProduct = useCallback(
    (id: string) => {
      const target = products.find((item) => item.id === id);
      setProducts((prev) => prev.filter((item) => item.id !== id));
      setCart((prev) => prev.filter((item) => item.productId !== id));
      recordActivity({
        action: 'Hapus produk',
        detail: target?.name ?? id,
        tone: 'warn',
        actor: settings.cashier,
      });
    },
    [products, setProducts, setCart, settings.cashier],
  );

  const addStock = useCallback(
    (id: string, qty: number) => {
      setProducts((prev) =>
        prev.map((item) => (item.id === id ? { ...item, stock: Math.max(0, item.stock + qty) } : item)),
      );
      const target = products.find((item) => item.id === id);
      recordActivity({
        action: qty >= 0 ? 'Tambah stok' : 'Kurangi stok',
        detail: `${target?.name ?? id} • ${qty >= 0 ? '+' : ''}${qty}`,
        actor: settings.cashier,
      });
    },
    [products, setProducts, settings.cashier],
  );

  const reduceStock = useCallback(
    (ids: string[], qty?: number) => {
      const target = new Set(ids);
      setProducts((prev) =>
        prev.map((product) => {
          if (!target.has(product.id)) return product;
          const amount = qty && qty > 0 ? qty : product.stock;
          return { ...product, stock: Math.max(0, product.stock - amount) };
        }),
      );
    },
    [setProducts],
  );

  const updateSettings = useCallback(
    (patch: Partial<StoreSettings>) => {
      const modeKeys = [
        'barbershopModeEnabled',
        'steamModeEnabled',
        'pharmacyModeEnabled',
        'workshopModeEnabled',
        'mixModeEnabled',
      ] as const;
      const touchesMode = modeKeys.some((key) => patch[key] !== undefined);
      if (touchesMode) {
        const prevActive = activeBusinessModes(settings);
        const flags: Record<BusinessMode, boolean> = {
          barbershop: patch.barbershopModeEnabled ?? settings.barbershopModeEnabled,
          steam: patch.steamModeEnabled ?? settings.steamModeEnabled,
          pharmacy: patch.pharmacyModeEnabled ?? settings.pharmacyModeEnabled,
          workshop: patch.workshopModeEnabled ?? settings.workshopModeEnabled,
        };
        const nextMix = patch.mixModeEnabled ?? settings.mixModeEnabled;
        const turnedOn = BUSINESS_MODES.find(
          (mode) => patch[MODE_SETTING_KEYS[mode.id]] === true,
        );
        if (!nextMix) {
          // Tanpa Mode Mix hanya satu mode usaha yang boleh aktif.
          const keep = turnedOn ?? BUSINESS_MODES.find((mode) => flags[mode.id]);
          BUSINESS_MODES.forEach((mode) => {
            flags[mode.id] = keep ? mode.id === keep.id : false;
          });
        }
        const nextActive = BUSINESS_MODES.filter((mode) => flags[mode.id]).map((mode) => mode.id);
        const nextSaved = stashModeProducts(products, prevActive, modeCatalogs);
        let targetProducts = products;
        let nextBase = modeBaseProducts;
        if (!nextActive.length) {
          if (prevActive.length) {
            // Keluar dari semua mode: kembalikan katalog toko biasa.
            targetProducts = modeBaseProducts.length ? modeBaseProducts : seedProducts;
            nextBase = [];
          }
        } else {
          if (!prevActive.length) nextBase = products;
          targetProducts = buildModeProducts(nextActive, nextSaved);
        }
        setModeCatalogs(nextSaved);
        setModeBaseProducts(nextBase);
        setSettings((prev) => ({
          ...defaultSettings,
          ...prev,
          ...patch,
          barbershopModeEnabled: flags.barbershop,
          steamModeEnabled: flags.steam,
          pharmacyModeEnabled: flags.pharmacy,
          workshopModeEnabled: flags.workshop,
          mixModeEnabled: nextMix,
        }));
        if (targetProducts !== products) {
          setProducts(targetProducts);
          const ids = new Set(targetProducts.map((product) => product.id));
          setCart((prev) => prev.filter((item) => ids.has(item.productId)));
        }
        if (
          prevActive.join('|') !== nextActive.join('|') ||
          (patch.mixModeEnabled !== undefined && nextActive.length > 0)
        ) {
          const names = BUSINESS_MODES.filter((mode) => nextActive.includes(mode.id))
            .map((mode) => mode.shortLabel)
            .join(' + ');
          recordActivity({
            action: 'Mode usaha',
            detail: nextActive.length
              ? `Aktif: ${names}${nextMix ? ' (Mix)' : ''} • ${targetProducts.length} produk`
              : 'Kembali ke katalog toko biasa',
            tone: 'info',
            actor: settings.cashier,
          });
        }
      } else {
        setSettings((prev) => ({ ...defaultSettings, ...prev, ...patch }));
      }
      // Saat fitur grosir dinyalakan/dimatikan, harga satuan di keranjang
      // dihitung ulang supaya langsung mengikuti harga grosir atau harga normal.
      if (patch.wholesaleEnabled !== undefined) {
        const enabled = patch.wholesaleEnabled;
        setCart((prev) =>
          prev.map((item) => {
            const product = products.find((entry) => entry.id === item.productId);
            if (!product) return item;
            return {
              ...item,
              price: wholesaleUnitPrice(product, item.qty, enabled) + (item.addOnPrice ?? 0),
            };
          }),
        );
      }
    },
    [
      setSettings,
      setCart,
      setProducts,
      setModeCatalogs,
      setModeBaseProducts,
      products,
      settings,
      modeCatalogs,
      modeBaseProducts,
    ],
  );

  const createSupplier = useCallback(
    (input: { name: string; phone: string; address?: string; note?: string }): Supplier => {
      const now = new Date().toISOString();
      const supplier: Supplier = {
        id: uid('sup'),
        name: input.name.trim(),
        phone: input.phone.trim(),
        address: input.address?.trim() || undefined,
        note: input.note?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      setSuppliers((prev) => [supplier, ...prev]);
      return supplier;
    },
    [setSuppliers],
  );

  const updateSupplier = useCallback(
    (id: string, patch: Partial<Pick<Supplier, 'name' | 'phone' | 'address' | 'note'>>) => {
      setSuppliers((prev) =>
        prev.map((supplier) =>
          supplier.id === id
            ? {
                ...supplier,
                ...patch,
                name: patch.name !== undefined ? patch.name.trim() : supplier.name,
                phone: patch.phone !== undefined ? patch.phone.trim() : supplier.phone,
                address:
                  patch.address !== undefined ? patch.address.trim() || undefined : supplier.address,
                note: patch.note !== undefined ? patch.note.trim() || undefined : supplier.note,
                updatedAt: new Date().toISOString(),
              }
            : supplier,
        ),
      );
    },
    [setSuppliers],
  );

  const deleteSupplier = useCallback(
    (id: string) => {
      setSuppliers((prev) => prev.filter((supplier) => supplier.id !== id));
      // Lepas tautan supplier dari produk yang memakainya.
      setProducts((prev) =>
        prev.map((product) =>
          product.supplierId === id ? { ...product, supplierId: undefined } : product,
        ),
      );
    },
    [setSuppliers, setProducts],
  );

  const setLoyaltyPhoneValue = useCallback(
    (phone: string) => {
      setLoyaltyPhone(normalizePhone(phone));
      setLoyaltyRedeem(0);
    },
    [setLoyaltyPhone, setLoyaltyRedeem],
  );

  /** Daftarkan member baru (atau perbarui nama) dari nomor HP yang sedang diisi. */
  const registerMember = useCallback(
    (name: string): LoyaltyMember | null => {
      const phone = normalizePhone(loyaltyPhone);
      if (!phone) return null;
      const existing = members.find((member) => member.phone === phone);
      if (existing) {
        const trimmed = name.trim();
        if (!trimmed || trimmed === existing.name) return existing;
        const updated = { ...existing, name: trimmed, updatedAt: new Date().toISOString() };
        setMembers((prev) => prev.map((member) => (member.id === existing.id ? updated : member)));
        return updated;
      }
      const now = new Date().toISOString();
      const member: LoyaltyMember = {
        id: uid('mem'),
        name: name.trim() || `Member ${phone.slice(-4)}`,
        phone,
        points: 0,
        totalSpend: 0,
        visits: 0,
        createdAt: now,
        updatedAt: now,
      };
      setMembers((prev) => [member, ...prev]);
      return member;
    },
    [loyaltyPhone, members, setMembers],
  );

  const clearLoyalty = useCallback(() => {
    setLoyaltyPhone('');
    setLoyaltyRedeem(0);
  }, [setLoyaltyPhone, setLoyaltyRedeem]);

  const checkout = useCallback(
    (input: CheckoutInput): Transaction => {
      if (!cart.length) throw new Error('Keranjang masih kosong.');
      const tip = Math.max(0, Math.round(input.tip ?? 0));
      const shipping = Math.max(0, Math.round(input.shipping ?? 0));
      const total = totals.total + tip + shipping;

      const payments = (input.payments ?? [])
        .map((part) => ({ ...part, amount: Math.max(0, Math.round(part.amount)) }))
        .filter((part) => part.amount > 0);
      const deferred = Boolean(input.deferred);
      // Alur "Bayar sebelum diproses": pesanan wajib lunas dulu, tidak boleh piutang.
      if (deferred && settings.payBeforeProcess) {
        throw new Error(
          'Alur pembayaran: bayar sebelum diproses. Pesanan harus dibayar lunas dulu sebelum diproses.',
        );
      }
      const splitMode = !deferred && payments.length > 0;
      if (splitMode) {
        const splitSum = payments.reduce((sum, part) => sum + part.amount, 0);
        if (splitSum !== total) {
          throw new Error(
            `Total split ${rupiah(splitSum)} belum sama dengan tagihan ${rupiah(total)}.`,
          );
        }
      }

      // Transfer dianggap lunas penuh saat kasir mengonfirmasi dana masuk, tanpa kembalian.
      const transferDue = deferred || splitMode ? 0 : input.method === 'transfer' ? total : 0;
      const cashDue = deferred
        ? 0
        : splitMode
          ? payments.filter((part) => part.method === 'cash').reduce((sum, part) => sum + part.amount, 0)
          : input.method === 'cash'
            ? total
            : 0;
      const qrisDue = deferred
        ? 0
        : splitMode
          ? payments.filter((part) => part.method === 'qris').reduce((sum, part) => sum + part.amount, 0)
          : input.method === 'qris'
            ? total
            : 0;
      const cashReceived = cashDue > 0 ? Math.max(0, Math.round(input.paid)) : 0;
      if (cashDue > 0 && cashReceived < cashDue) {
        throw new Error(
          splitMode
            ? `Uang tunai kurang ${rupiah(cashDue - cashReceived)} dari bagian tunai.`
            : 'Uang tunai kurang dari total tagihan.',
        );
      }
      const paidTotal = qrisDue + transferDue + (cashDue > 0 ? cashReceived : 0);
      const changeTotal = cashDue > 0 ? cashReceived - cashDue : 0;

      let qrisPayload: string | undefined;
      if (!deferred && qrisDue > 0) {
        if (!settings.staticQris) {
          throw new Error('QRIS statis belum diunggah. Buka Pengaturan → Pembayaran QRIS.');
        }
        const tipParam =
          !splitMode && tip > 0 && input.tipType
            ? {
                type: input.tipType,
                value: input.tipType === 'percent' ? Math.max(0, input.tipPercent ?? 0) : tip,
              }
            : undefined;
        // Tag 54 harus berisi tagihan TANPA tip: nominal tip dikirim terpisah lewat
        // tag 55/56, atau digabung kembali oleh `toDynamicQris` bila opsi itu mati.
        // Tanpa pengurangan ini tip terhitung dua kali (di nominal uang dan di tag 56).
        const qrisBase = tipParam ? Math.max(0, qrisDue - tip) : qrisDue;
        qrisPayload = toDynamicQris(settings.staticQris, qrisBase, tipParam, {
          separateTipTag: settings.qrisTipTags,
        }).payload;
      }

      const key = todayKey();
      const seq = transactions.filter((tx) => todayKey(tx.createdAt) === key).length + 1;
      const orderNo = `INV-${key.slice(2).replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
      // Pecah split: invoice bagian hanya rincian pembayaran, omzet & stok tetap
      // dihitung sekali dari tagihan induk.
      const splitInvoices: SplitInvoice[] | undefined =
        splitMode && input.separateInvoices
          ? payments.map((part, index) => ({
              orderNo: `${orderNo}-${splitSuffix(index)}`,
              label: part.label,
              method: part.method,
              amount: part.amount,
            }))
          : undefined;
      const stampCard = input.stampCardId
        ? stampCards.find((card) => card.id === input.stampCardId)
        : undefined;
      // Tier & poin dihitung setelah belanja ini ikut menambah total belanja.
      const memberTier = loyaltyMember
        ? tierOf(loyaltyMember.totalSpend + total)
        : undefined;
      const earnedPoints = memberTier ? earnPoints(total, memberTier) : 0;
      const tx: Transaction = {
        id: uid('tx'),
        orderNo,
        createdAt: new Date().toISOString(),
        items: cart,
        subtotal: totals.subtotal,
        discount: totals.discount,
        discountType,
        discountValue,
        taxPercent: settings.taxPercent,
        tax: totals.tax,
        tip,
        tipType: input.tipType,
        tipPercent: input.tipPercent,
        costTotal: totals.costTotal,
        grossProfit: totals.grossProfit,
        total,
        shipping: shipping || undefined,
        platformName: (input.platformName ?? '').trim() || undefined,
        platformFee: Math.max(0, Math.round(Number(input.platformFee) || 0)) || undefined,
        method: deferred ? 'cash' : splitMode ? (cashDue > 0 ? 'cash' : 'qris') : input.method,
        paid: deferred ? 0 : paidTotal,
        change: deferred ? 0 : changeTotal,
        payments: splitMode ? payments : undefined,
        splitInvoices,
        paymentStatus: deferred ? 'unpaid' : 'paid',
        paidAt: deferred ? undefined : new Date().toISOString(),
        orderType: input.orderType ?? 'dine-in',
        orderStatus: settings.laundryEnabled ? 'done' : DEFAULT_ORDER_STATUS,
        statusUpdatedAt: new Date().toISOString(),
        laundryStatus: settings.laundryEnabled ? 'received' : undefined,
        laundryUpdatedAt: settings.laundryEnabled ? new Date().toISOString() : undefined,
        tableNo: (input.tableNo ?? '').trim() || undefined,
        queueNo: (input.queueNo ?? '').trim() || undefined,
        resi: (input.resi ?? '').trim() || undefined,
        shippingLink: (input.shippingLink ?? '').trim() || undefined,
        schedule: input.schedule || undefined,
        orderImage: input.orderImage,
        customer: customer.trim(),
        customerPhone: (input.customerPhone ?? '').trim() || undefined,
        cashier: settings.cashier,
        qrisPayload,
        giveawayUrl: input.giveaway?.url,
        giveawayMessage: input.giveaway?.message,
        note: input.note,
        stampToken: stampCard?.token,
        stampName: stampCard?.name,
        stampCount: stampCard ? stampProgress(stampCard, settings) : undefined,
        stampGoal: stampCard ? stampGoal(settings) : undefined,
        stampReward: stampCard ? settings.stampReward : undefined,
        loyaltyPhone: loyaltyMember?.phone,
        loyaltyTier: memberTier,
        loyaltyPointsRedeemed: loyaltyPointsUsed || undefined,
        loyaltyPointsEarned: earnedPoints || undefined,
        loyaltyDiscount: loyaltyDiscount || undefined,
        voucherCode: activeVoucher?.code,
      };

      setTransactions((prev) => [tx, ...prev]);
      recordActivity({
        action: deferred ? 'Pesanan bayar nanti' : 'Transaksi',
        detail: `${tx.orderNo} • ${rupiah(total)} • ${tx.method.toUpperCase()}`,
        tone: 'success',
        actor: settings.cashier,
      });
      if (activeVoucher) {
        // Pembayaran terverifikasi: pemakaian dihitung dan kunci dilepas.
        setVouchers((prev) =>
          prev.map((voucher) =>
            voucher.id === activeVoucher.id
              ? {
                  ...voucher,
                  uses: voucher.uses + 1,
                  reservedAt: undefined,
                  updatedAt: new Date().toISOString(),
                }
              : voucher,
          ),
        );
        setActiveVoucherCode('');
      }
      setProducts((prev) => {
        const next = prev.map((product) => ({ ...product }));
        cart.forEach((item) => {
          const product = next.find((entry) => entry.id === item.productId);
          // Produk digital tidak punya stok fisik yang perlu dikurangi.
          if (!product || product.digital) return;
          if (product.bundleItems?.length) {
            product.bundleItems.forEach((component) => {
              const target = next.find((entry) => entry.id === component.productId);
              if (!target || target.digital) return;
              const perBundle = Math.max(1, Math.round(component.qty));
              target.stock = Math.max(0, target.stock - perBundle * item.qty);
            });
            return;
          }
          product.stock = Math.max(0, product.stock - item.qty);
        });
        return next;
      });
      if (loyaltyMember && memberTier) {
        const nextSpend = loyaltyMember.totalSpend + total;
        setMembers((prev) =>
          prev.map((member) =>
            member.id === loyaltyMember.id
              ? {
                  ...member,
                  points: Math.max(0, member.points - loyaltyPointsUsed) + earnedPoints,
                  totalSpend: nextSpend,
                  visits: member.visits + 1,
                  updatedAt: new Date().toISOString(),
                }
              : member,
          ),
        );
        setLoyaltyPhone('');
        setLoyaltyRedeem(0);
      }
      setCart([]);
      setDiscountValue(0);
      setCustomer('');
      return tx;
    },
    [
      cart,
      totals,
      settings,
      discountType,
      discountValue,
      customer,
      transactions,
      stampCards,
      loyaltyMember,
      loyaltyPointsUsed,
      loyaltyDiscount,
      activeVoucher,
      setMembers,
      setLoyaltyPhone,
      setLoyaltyRedeem,
      setVouchers,
      setActiveVoucherCode,
      setTransactions,
      setProducts,
      setCart,
      setDiscountValue,
      setCustomer,
    ],
  );

  /** Lunasi piutang: pilih metode pembayaran, lalu status berubah menjadi lunas. */
  const settleReceivable = useCallback(
    (id: string, input: { method: PaymentMethod; paid?: number }) => {
      setTransactions((prev) =>
        prev.map((tx) => {
          if (tx.id !== id || tx.paymentStatus !== 'unpaid') return tx;
          const paid =
            input.method === 'cash' ? Math.max(tx.total, Math.round(input.paid ?? tx.total)) : tx.total;
          let qrisPayload = tx.qrisPayload;
          if (input.method === 'qris' && settings.staticQris) {
            try {
              qrisPayload = toDynamicQris(settings.staticQris, tx.total, undefined, {
                separateTipTag: settings.qrisTipTags,
              }).payload;
            } catch {
              qrisPayload = undefined;
            }
          }
          const paidAt = new Date().toISOString();
          return {
            ...tx,
            paymentStatus: 'paid',
            method: input.method,
            paid,
            change: input.method === 'cash' ? paid - tx.total : 0,
            qrisPayload,
            paidAt,
            settledReceivableAt: paidAt,
          };
        }),
      );
      const target = transactions.find((tx) => tx.id === id && tx.paymentStatus === 'unpaid');
      if (target) {
        recordActivity({
          action: 'Pelunasan piutang',
          detail: `${target.orderNo} • ${rupiah(target.total)} • ${input.method.toUpperCase()}`,
          tone: 'success',
          actor: settings.cashier,
        });
      }
    },
    [setTransactions, transactions, settings.staticQris, settings.qrisTipTags, settings.cashier],
  );

  /** Simpan nomor WhatsApp pelanggan pada piutang agar bisa ditagih ulang. */
  const setReceivablePhone = useCallback(
    (id: string, phone: string) => {
      const trimmed = phone.trim();
      setTransactions((prev) =>
        prev.map((tx) => (tx.id === id ? { ...tx, customerPhone: trimmed || undefined } : tx)),
      );
    },
    [setTransactions],
  );

  const setOrderStatus = useCallback(
    (id: string, status: OrderStatus) => {
      setTransactions((prev) =>
        prev.map((tx) => {
          if (tx.id !== id) return tx;
          // Alur "Bayar sebelum diproses": pesanan belum lunas tidak boleh diproses.
          if (settings.payBeforeProcess && tx.paymentStatus === 'unpaid') return tx;
          // Dapur harus menandai pesanan siap dulu; kasir tidak bisa mengambil
          // makanan langsung dari antrean atau saat masih dikerjakan.
          if (status === 'done' && orderStatusOf(tx) !== 'ready') return tx;
          return { ...tx, orderStatus: status, statusUpdatedAt: new Date().toISOString() };
        }),
      );
    },
    [setTransactions, settings.payBeforeProcess],
  );

  const setLaundryStatus = useCallback(
    (id: string, status: LaundryStatus) => {
      setTransactions((prev) =>
        prev.map((tx) =>
          tx.id === id
            ? { ...tx, laundryStatus: status, laundryUpdatedAt: new Date().toISOString() }
            : tx,
        ),
      );
      const target = transactions.find((tx) => tx.id === id);
      recordActivity({
        action: 'Status laundry',
        detail: `${target?.queueNo || target?.orderNo || id} • ${LAUNDRY_STATUS_LABEL[status]}`,
        actor: settings.cashier,
      });
    },
    [setTransactions, transactions, settings.cashier],
  );

  const addFinance = useCallback(
    (entry: Omit<FinanceEntry, 'id' | 'createdAt'>) => {
      setFinanceEntries((prev) => [
        { ...entry, id: uid('fin'), createdAt: new Date().toISOString() },
        ...prev,
      ]);
    },
    [setFinanceEntries],
  );

  const deleteFinance = useCallback(
    (id: string) => setFinanceEntries((prev) => prev.filter((entry) => entry.id !== id)),
    [setFinanceEntries],
  );

  const addPayroll = useCallback(
    (entry: Omit<Payroll, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      setPayrolls((prev) =>
        [...prev, { ...entry, id: uid('gaji'), createdAt: now, updatedAt: now }].sort((a, b) =>
          a.dueDate.localeCompare(b.dueDate),
        ),
      );
    },
    [setPayrolls],
  );

  const updatePayroll = useCallback(
    (id: string, patch: Partial<Payroll>) => {
      setPayrolls((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item,
        ),
      );
    },
    [setPayrolls],
  );

  const deletePayroll = useCallback(
    (id: string) => setPayrolls((prev) => prev.filter((item) => item.id !== id)),
    [setPayrolls],
  );

  const saveNote = useCallback(
    (note: Note) => {
      setNotes((prev) =>
        prev.some((item) => item.id === note.id)
          ? prev.map((item) => (item.id === note.id ? note : item))
          : [note, ...prev],
      );
    },
    [setNotes],
  );

  const deleteNote = useCallback(
    (id: string) => setNotes((prev) => prev.filter((note) => note.id !== id)),
    [setNotes],
  );

  const setActiveStampCard = useCallback((id: string) => setActiveStampCardId(id), [setActiveStampCardId]);

  const createStampCard = useCallback(
    (input: { name: string; phone: string; expiresAt: string }) => {
      const now = new Date().toISOString();
      const card: StampCard = {
        id: uid('stc'),
        token: newStampToken(),
        name: input.name.trim(),
        phone: input.phone.trim(),
        expiresAt: input.expiresAt,
        stamps: 0,
        redeemed: 0,
        createdAt: now,
        updatedAt: now,
      };
      setStampCards((prev) => [card, ...prev]);
      setActiveStampCardId(card.id);
      return card;
    },
    [setStampCards, setActiveStampCardId],
  );

  const deleteStampCard = useCallback(
    (id: string) => {
      setStampCards((prev) => prev.filter((card) => card.id !== id));
      setActiveStampCardId((prev) => (prev === id ? '' : prev));
    },
    [setStampCards, setActiveStampCardId],
  );

  /** Tambah satu stempel dari hasil pindai QR kartu (kamera atau unggah gambar). */
  const addStamp = useCallback(
    (raw: string): StampResult => {
      const token = readStampToken(raw);
      const card = token ? stampCards.find((item) => item.token === token) : undefined;
      if (!card) {
        return { ok: false, message: 'Kartu stempel tidak dikenali. Pastikan QR berasal dari toko ini.' };
      }
      if (isStampExpired(card)) {
        return { ok: false, message: `Kartu ${card.name || card.token} sudah kadaluarsa sejak ${card.expiresAt}.` };
      }
      const goal = stampGoal(settings);
      if ((card.stamps ?? 0) >= goal) {
        return {
          ok: false,
          message: `Kartu sudah penuh ${goal}/${goal}. Tukar hadiah dulu sebelum menambah stempel.`,
          card,
          full: true,
        };
      }
      const next: StampCard = {
        ...card,
        stamps: Math.min(goal, (card.stamps ?? 0) + 1),
        updatedAt: new Date().toISOString(),
      };
      setStampCards((prev) => prev.map((item) => (item.id === card.id ? next : item)));
      setActiveStampCardId(card.id);
      return {
        ok: true,
        message: `Stempel ${next.stamps}/${goal} untuk ${card.name || card.token}.`,
        card: next,
        full: next.stamps >= goal,
      };
    },
    [stampCards, settings, setStampCards, setActiveStampCardId],
  );

  /** Tukar hadiah saat kartu penuh: stempel direset dan jumlah penukaran ditambah. */
  const redeemStamp = useCallback(
    (id: string): StampResult => {
      const card = stampCards.find((item) => item.id === id);
      if (!card) return { ok: false, message: 'Kartu stempel tidak ditemukan.' };
      const goal = stampGoal(settings);
      if ((card.stamps ?? 0) < goal) {
        return { ok: false, message: `Stempel belum penuh (${card.stamps}/${goal}).` };
      }
      const next: StampCard = {
        ...card,
        stamps: 0,
        redeemed: (card.redeemed ?? 0) + 1,
        updatedAt: new Date().toISOString(),
      };
      setStampCards((prev) => prev.map((item) => (item.id === id ? next : item)));
      return {
        ok: true,
        message: `Hadiah ditukar: ${settings.stampReward || 'produk gratis'}. Stempel direset ke 0.`,
        card: next,
      };
    },
    [stampCards, settings, setStampCards],
  );

  const addFinanceCategory = useCallback(
    (type: 'income' | 'expense', name: string) => {
      const clean = name.trim();
      if (!clean) return;
      setFinanceCategories((prev) => {
        const list = prev[type];
        if (list.some((item) => item.toLowerCase() === clean.toLowerCase())) return prev;
        return { ...prev, [type]: [...list, clean] };
      });
    },
    [setFinanceCategories],
  );

  const deleteFinanceCategory = useCallback(
    (type: 'income' | 'expense', name: string) => {
      setFinanceCategories((prev) => {
        if (prev[type].length <= 1) return prev;
        return { ...prev, [type]: prev[type].filter((item) => item !== name) };
      });
    },
    [setFinanceCategories],
  );

  const addRating = useCallback(
    (rating: Omit<Rating, 'id' | 'createdAt'>) => {
      setRatings((prev) => {
        if (prev.some((item) => item.orderNo === rating.orderNo)) return prev;
        return [{ ...rating, id: uid('rt'), createdAt: new Date().toISOString() }, ...prev];
      });
    },
    [setRatings],
  );

  const addFeedback = useCallback(
    (feedback: Omit<Feedback, 'id' | 'createdAt'>) => {
      const text = feedback.text.trim();
      if (!text) return;
      setFeedbacks((prev) => {
        const existing = prev.find((item) => item.orderNo === feedback.orderNo);
        if (existing) {
          return prev.map((item) =>
            item.id === existing.id ? { ...item, text, createdAt: new Date().toISOString() } : item,
          );
        }
        return [{ ...feedback, text, id: uid('fb'), createdAt: new Date().toISOString() }, ...prev];
      });
    },
    [setFeedbacks],
  );

  const deleteTransactions = useCallback(
    (ids: string[]) => {
      const remove = new Set(ids);
      setTransactions((prev) => prev.filter((tx) => !remove.has(tx.id)));
      recordActivity({
        action: 'Hapus transaksi',
        detail: `${ids.length} transaksi dihapus`,
        tone: 'warn',
        actor: settings.cashier,
      });
    },
    [setTransactions, settings.cashier],
  );

  const restoreTransactions = useCallback(
    (items: Transaction[]) => {
      if (!items.length) return;
      setTransactions((prev) => {
        const existing = new Set(prev.map((tx) => tx.id));
        const restored = items.filter((tx) => !existing.has(tx.id));
        if (!restored.length) return prev;
        return [...restored, ...prev].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
      });
      recordActivity({
        action: 'Pulihkan transaksi',
        detail: `${items.length} transaksi dikembalikan dari draft`,
        tone: 'info',
        actor: settings.cashier,
      });
    },
    [setTransactions, settings.cashier],
  );

  const resetTransactions = useCallback(() => {
    setTransactions([]);
    recordActivity({ action: 'Hapus semua transaksi', tone: 'warn', actor: settings.cashier });
  }, [setTransactions, settings.cashier]);

  const saveRentalUnit = useCallback(
    (unit: RentalUnit) => {
      const now = new Date().toISOString();
      const next: RentalUnit = { ...unit, updatedAt: now, createdAt: unit.createdAt || now };
      setRentalUnits((prev) =>
        prev.some((item) => item.id === next.id)
          ? prev.map((item) => (item.id === next.id ? next : item))
          : [...prev, next],
      );
      recordActivity({
        action: 'Simpan unit rental',
        detail: `${next.name} • ${next.category} • tarif ${rupiah(next.rate)} / ${rentalUnitLabel(next.kind)}`,
        actor: settings.cashier,
      });
    },
    [setRentalUnits, settings.cashier],
  );

  const deleteRentalUnit = useCallback(
    (id: string) => {
      // Unit yang masih dipakai sesi aktif tidak boleh dihapus.
      if (rentals.some((rental) => rental.unitId === id && rental.status === 'active')) return;
      const target = rentalUnits.find((unit) => unit.id === id);
      setRentalUnits((prev) => prev.filter((unit) => unit.id !== id));
      recordActivity({
        action: 'Hapus unit rental',
        detail: target?.name ?? id,
        tone: 'warn',
        actor: settings.cashier,
      });
    },
    [rentals, rentalUnits, setRentalUnits, settings.cashier],
  );

  const startRental = useCallback(
    (input: {
      unitId: string;
      customer: string;
      phone?: string;
      duration: number;
      method?: PaymentMethod;
    }): Rental => {
      const unit = rentalUnits.find((item) => item.id === input.unitId);
      if (!unit) throw new Error('Unit rental tidak ditemukan.');
      if (rentals.some((item) => item.unitId === unit.id && item.status === 'active')) {
        throw new Error(`${unit.name} masih dipakai sesi lain.`);
      }
      const now = new Date().toISOString();
      const plannedUnits = Math.max(1, Math.round(input.duration || unit.defaultDuration || 1));
      const paidAmount = unit.paymentRule === 'prepay' ? Math.round(unit.rate * plannedUnits) : 0;
      const method: PaymentMethod = input.method ?? 'cash';
      const rental: Rental = {
        id: uid('rnt'),
        unitId: unit.id,
        unitName: unit.name,
        category: unit.category,
        kind: unit.kind,
        customer: input.customer.trim(),
        phone: input.phone?.trim() || undefined,
        startedAt: now,
        plannedUnits,
        rate: unit.rate,
        paymentRule: unit.paymentRule,
        fnbItems: [],
        status: 'active',
        paidAmount: paidAmount || undefined,
        paidAt: paidAmount ? now : undefined,
        createdAt: now,
        updatedAt: now,
      };
      setRentals((prev) => [rental, ...prev]);
      // Uang muka dicatat sebagai transaksi lunas saat sesi dimulai supaya
      // langsung masuk kas laci dan rekap shift berjalan.
      if (paidAmount > 0) {
        const key = todayKey(now);
        const seq = transactions.filter((tx) => todayKey(tx.createdAt) === key).length + 1;
        const orderNo = `DP-${key.slice(2).replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
        const dpTx = rentalDownPaymentTx(rental, method, settings.cashier, orderNo, now);
        setTransactions((prev) => [dpTx, ...prev]);
      }
      recordActivity({
        action: 'Mulai rental',
        detail: `${unit.name} • ${rental.customer || 'Pelanggan umum'} • ${plannedUnits} ${rentalUnitLabel(unit.kind)}${paidAmount > 0 ? ` • DP ${rupiah(paidAmount)} ${method.toUpperCase()}` : ''}`,
        actor: settings.cashier,
      });
      return rental;
    },
    [rentalUnits, rentals, transactions, setRentals, setTransactions, settings.cashier],
  );

  const addRentalItem = useCallback(
    (rentalId: string, item: RentalFnBItem): boolean => {
      const rental = rentals.find((entry) => entry.id === rentalId && entry.status === 'active');
      const product = products.find((entry) => entry.id === item.productId);
      if (!rental || !product || !product.active) return false;
      const stock = availableStock(product, products);
      const reservedElsewhere = rentalReservedQty(rentals, product.id, rental.id);
      const allowed = Number.isFinite(stock) ? Math.max(0, stock - reservedElsewhere) : stock;
      const existingQty = rental.fnbItems.find((row) => row.productId === item.productId)?.qty ?? 0;
      const qty = Math.max(1, Math.round(item.qty || 1));
      if (allowed <= 0 || existingQty + qty > allowed) return false;
      setRentals((prev) =>
        prev.map((entry) => {
          if (entry.id !== rentalId || entry.status !== 'active') return entry;
          const existing = entry.fnbItems.find((row) => row.productId === item.productId);
          const fnbItems = existing
            ? entry.fnbItems.map((row) =>
                row.productId === item.productId ? { ...row, qty: row.qty + qty } : row,
              )
            : [...entry.fnbItems, { ...item, qty }];
          return { ...entry, fnbItems, updatedAt: new Date().toISOString() };
        }),
      );
      return true;
    },
    [products, rentals, setRentals],
  );

  const setRentalItemQty = useCallback(
    (rentalId: string, productId: string, qty: number) => {
      setRentals((prev) =>
        prev.map((rental) => {
          if (rental.id !== rentalId || rental.status !== 'active') return rental;
          const product = products.find((entry) => entry.id === productId);
          if (!product) {
            return {
              ...rental,
              fnbItems: rental.fnbItems.filter((row) => row.productId !== productId),
              updatedAt: new Date().toISOString(),
            };
          }
          const stock = availableStock(product, products);
          const reservedElsewhere = rentalReservedQty(rentals, productId, rental.id);
          const allowed = Number.isFinite(stock) ? Math.max(0, stock - reservedElsewhere) : Math.round(qty);
          const nextQty = Math.max(0, Math.min(Math.round(qty), allowed));
          const fnbItems = nextQty
            ? rental.fnbItems.map((row) =>
                row.productId === productId ? { ...row, qty: nextQty } : row,
              )
            : rental.fnbItems.filter((row) => row.productId !== productId);
          return { ...rental, fnbItems, updatedAt: new Date().toISOString() };
        }),
      );
    },
    [products, rentals, setRentals],
  );

  const addCartToRental = useCallback(
    (rentalId: string): { ok: boolean; message: string } => {
      const rental = rentals.find((item) => item.id === rentalId && item.status === 'active');
      if (!rental) return { ok: false, message: 'Sesi/kamar tidak ditemukan atau sudah selesai.' };
      if (cart.length === 0) return { ok: false, message: 'Keranjang masih kosong.' };
      // Gabungkan jumlah per produk (add-on bisa membuat beberapa baris).
      const cartQty = new Map<string, number>();
      cart.forEach((line) =>
        cartQty.set(line.productId, (cartQty.get(line.productId) ?? 0) + line.qty),
      );
      for (const [productId, qty] of cartQty) {
        const product = products.find((entry) => entry.id === productId);
        const line = cart.find((entry) => entry.productId === productId);
        if (!product || !product.active) {
          return {
            ok: false,
            message: `${line?.name ?? 'Produk'} tidak ditemukan atau nonaktif.`,
          };
        }
        const stock = availableStock(product, products);
        if (!Number.isFinite(stock)) continue;
        const reservedElsewhere = rentalReservedQty(rentals, productId, rental.id);
        const existingInRental = rental.fnbItems.find((row) => row.productId === productId)?.qty ?? 0;
        const remaining = Math.max(0, stock - reservedElsewhere - existingInRental);
        if (remaining <= 0) {
          return {
            ok: false,
            message: `Stok ${product.name} habis. Kurangi atau hapus dari keranjang.`,
          };
        }
        if (qty > remaining) {
          return {
            ok: false,
            message: `Stok ${product.name} tersisa ${remaining}. Kurangi jumlah di keranjang.`,
          };
        }
      }
      setRentals((prev) =>
        prev.map((item) => {
          if (item.id !== rentalId || item.status !== 'active') return item;
          const merged = item.fnbItems.map((row) => ({ ...row }));
          cart.forEach((line) => {
            const existing = merged.find((row) => row.productId === line.productId);
            if (existing) existing.qty += line.qty;
            else
              merged.push({
                productId: line.productId,
                name: line.name,
                price: line.price,
                qty: line.qty,
                emoji: line.emoji,
              });
          });
          return { ...item, fnbItems: merged, updatedAt: new Date().toISOString() };
        }),
      );
      setCart([]);
      setDiscountValue(0);
      setCustomer('');
      recordActivity({
        action: 'F&B ke tagihan rental',
        detail: `${rental.unitName} • ${cart.reduce((sum, line) => sum + line.qty, 0)} item`,
        actor: settings.cashier,
      });
      return { ok: true, message: 'Keranjang dipindahkan ke tagihan sesi/kamar rental.' };
    },
    [rentals, cart, products, setRentals, setCart, setDiscountValue, setCustomer, settings.cashier],
  );

  const finishRental = useCallback(
    (rentalId: string, method: PaymentMethod = 'cash'): Transaction | null => {
      const rental = rentals.find((item) => item.id === rentalId && item.status === 'active');
      if (!rental) return null;
      const nowIso = new Date().toISOString();
      const bill = rentalBill(rental);
      const unitLabel = rentalUnitLabel(rental.kind);
      const category = rentalCategory(rental.category);
      const key = todayKey(nowIso);
      const seq = transactions.filter((tx) => todayKey(tx.createdAt) === key).length + 1;
      const orderNo = `INV-${key.slice(2).replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
      let fnbCostTotal = 0;
      const fnbItems: CartItem[] = rental.fnbItems.map((item) => {
        const product = products.find((entry) => entry.id === item.productId);
        const cost = product ? productCost(product, products) : 0;
        fnbCostTotal += cost * item.qty;
        return {
          productId: item.productId,
          name: item.name,
          price: item.price,
          qty: item.qty,
          emoji: item.emoji,
          cost,
        };
      });
      // Uang muka sudah dicatat sebagai transaksi saat sesi dimulai, jadi
      // transaksi check-out hanya berisi sisa tagihan yang dibayar sekarang.
      const due = bill.due;
      const rentRemaining = Math.max(0, bill.rentCost - bill.paid);
      const items: CartItem[] = [
        ...(rentRemaining > 0
          ? [
              {
                productId: `rental-${rental.id}`,
                key: `rental-${rental.id}`,
                name: `${rental.unitName} • sisa sewa ${bill.billedUnits} ${unitLabel}`,
                price: rentRemaining,
                qty: 1,
                emoji: category.emoji,
                cost: 0,
              },
            ]
          : []),
        ...fnbItems,
      ];
      const total = bill.total;
      const tx: Transaction = {
        id: uid('tx'),
        orderNo,
        createdAt: nowIso,
        items,
        subtotal: due,
        discount: 0,
        discountType: 'amount',
        discountValue: 0,
        taxPercent: 0,
        tax: 0,
        costTotal: fnbCostTotal,
        grossProfit: due - fnbCostTotal,
        total: due,
        method,
        paid: due,
        change: 0,
        customer: rental.customer,
        customerPhone: rental.phone,
        cashier: settings.cashier,
        orderType: 'dine-in',
        orderStatus: 'done',
        statusUpdatedAt: nowIso,
        paymentStatus: 'paid',
        paidAt: nowIso,
        rental: true,
        rentalInfo: {
          unitName: rental.unitName,
          category: rental.category,
          kind: rental.kind,
          startedAt: rental.startedAt,
          finishedAt: nowIso,
          plannedUnits: rental.plannedUnits,
          usedUnits: bill.usedUnits,
          billedUnits: bill.billedUnits,
          elapsedMs: bill.elapsedMs,
          rate: rental.rate,
          paymentRule: rental.paymentRule,
          rentCost: bill.rentCost,
          fnbItems: rental.fnbItems.map((item) => ({ ...item })),
          fnbTotal: bill.fnbTotal,
          total: bill.total,
          downPayment: bill.paid,
          duePaid: bill.due,
          method,
        },
      };
      setRentals((prev) =>
        prev.map((item) =>
          item.id === rentalId
            ? {
                ...item,
                status: 'done',
                finishedAt: nowIso,
                paidAmount: total,
                paidAt: nowIso,
                method,
                total,
                orderNo,
                updatedAt: nowIso,
              }
            : item,
        ),
      );
      // Stok F&B yang masuk tagihan rental dikurangi saat check-out, sama
      // seperti penjualan biasa (bundle mengurangi stok komponennya).
      if (rental.fnbItems.length) {
        setProducts((prev) => {
          const next = prev.map((product) => ({ ...product }));
          rental.fnbItems.forEach((item) => {
            const product = next.find((entry) => entry.id === item.productId);
            if (!product || product.digital) return;
            if (product.bundleItems?.length) {
              product.bundleItems.forEach((component) => {
                const target = next.find((entry) => entry.id === component.productId);
                if (!target || target.digital) return;
                const perBundle = Math.max(1, Math.round(component.qty));
                target.stock = Math.max(0, target.stock - perBundle * item.qty);
              });
              return;
            }
            product.stock = Math.max(0, product.stock - item.qty);
          });
          return next;
        });
      }
      setTransactions((prev) => [tx, ...prev]);
      recordActivity({
        action: 'Selesai rental',
        detail: `${rental.unitName} • ${orderNo} • ${rupiah(total)} • ${method.toUpperCase()}`,
        tone: 'success',
        actor: settings.cashier,
      });
      return tx;
    },
    [rentals, transactions, products, settings.cashier, setRentals, setTransactions, setProducts],
  );

  const resetAll = useCallback(() => {
    setProducts(seedProducts);
    setModeCatalogs({});
    setModeBaseProducts([]);
    setTransactions([]);
    setCart([]);
    setSettings(defaultSettings);
    setDiscountValue(0);
    setCustomer('');
    setFinanceEntries([]);
    setPayrolls([]);
    setNotes([]);
    setStampCards([]);
    setActiveStampCardId('');
    setVouchers([]);
    setActiveVoucherCode('');
    setSuppliers([]);
    setRentalUnits([]);
    setRentals([]);
    setRatings([]);
    setFeedbacks([]);
    setFinanceCategories(defaultFinanceCategories);
  }, [setProducts, setModeCatalogs, setModeBaseProducts, setTransactions, setCart, setSettings, setDiscountValue, setCustomer, setFinanceEntries, setNotes, setRatings, setFeedbacks, setFinanceCategories, setStampCards, setActiveStampCardId, setVouchers, setActiveVoucherCode, setSuppliers, setRentalUnits, setRentals]);

  const value: StoreValue = {
    products,
    settings,
    transactions,
    cart,
    discountType,
    discountValue,
    customer,
    totals,
    financeEntries,
    payrolls,
    addPayroll,
    updatePayroll,
    deletePayroll,
    notes,
    ratings,
    addRating,
    feedbacks,
    addFeedback,
    financeCategories,
    addFinanceCategory,
    deleteFinanceCategory,
    addFinance,
    deleteFinance,
    saveNote,
    deleteNote,
    stampCards,
    activeStampCardId,
    setActiveStampCard,
    members,
    loyaltyPhone,
    loyaltyMember,
    loyaltyPointsUsed,
    loyaltyMaxPoints,
    loyaltyDiscount,
    loyaltyEarnPreview,
    setLoyaltyPhone: setLoyaltyPhoneValue,
    setLoyaltyRedeem,
    registerMember,
    clearLoyalty,
    createStampCard,
    deleteStampCard,
    addStamp,
    redeemStamp,
    suppliers,
    createSupplier,
    updateSupplier,
    deleteSupplier,
    vouchers,
    activeVoucher,
    voucherDiscount,
    createVoucher,
    deleteVoucher,
    applyVoucher,
    clearVoucher,
    addItem,
    setQty,
    removeItem,
    clearCart,
    setDiscountType,
    setDiscountValue,
    setCustomer,
    saveProduct,
    deleteProduct,
    addStock,
    reduceStock,
    updateSettings,
    checkout,
    settleReceivable,
    setReceivablePhone,
    setOrderStatus,
    setLaundryStatus,
    rentalUnits,
    rentals,
    saveRentalUnit,
    deleteRentalUnit,
    startRental,
    addRentalItem,
    setRentalItemQty,
    addCartToRental,
    finishRental,
    deleteTransactions,
    restoreTransactions,
    resetTransactions,
    resetAll,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore harus dipakai di dalam StoreProvider');
  return ctx;
}
