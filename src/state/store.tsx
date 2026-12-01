import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import type {
  CartItem,
  DiscountType,
  Feedback,
  FinanceEntry,
  Note,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentSplit,
  Product,
  Rating,
  SplitInvoice,
  StoreSettings,
  Totals,
  Transaction,
} from '../types';
import { availableStock, isBundle, isUnlimitedStock, productCost } from '../lib/catalog';
import { DEFAULT_ORDER_STATUS } from '../lib/orders';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, transactionProfit } from '../lib/finance';

export { transactionProfit };
import { usePersisted } from '../lib/storage';
import { rupiah, todayKey, uid } from '../lib/format';
import { sampleStaticQris, toDynamicQris } from '../lib/qris';
import { DEFAULT_GIVEAWAY_MESSAGE } from '../lib/giveaway';
import { productDiscount, productPrice } from '../lib/productPricing';

export const CATEGORIES = ['Kopi', 'Non-Kopi', 'Makanan', 'Snack', 'Dessert'];

function barcodeFor(id: string): string {
  return `899${id.replace(/\D/g, '').padStart(10, '0')}`;
}

/** Akhiran nomor invoice pecahan split: A, B, C… lalu 27, 28, … */
function splitSuffix(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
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
  taxPercent: 0,
  footerNote: 'Terima kasih atas kunjungan Anda. Sampai jumpa lagi!',
  staticQris: sampleStaticQris('KOPI SENJA'),
  qrisUploadedAt: '',
  qrisLogo: '',
  qrisLogoSize: 22,
  qrisColorMode: 'classic',
  qrisColor1: '#0f172a',
  qrisColor2: '#1d4ed8',
  qrisGradient: 'diagonal',
  qrisShape: 'square',
  qrisTipTags: false,
  footerText: '© 2026 Kopi Senja • Dibuat untuk pelanggan kami.',
  cashier: 'Rina',
  giveawayEnabled: false,
  giveawayUrl: '',
  giveawayMessage: DEFAULT_GIVEAWAY_MESSAGE,
  voiceEnabled: true,
  voiceEngine: 'soundoftext',
  animationsEnabled: true,
  accentColor: '#a84e1c',
  surfaceTone: 'warm',
  notificationsEnabled: true,
  menuBanner: '',
  menuBannerCaption: 'Promo spesial hari ini — tanyakan ke kasir untuk paket hemat.',
  chatAutoplayVoice: true,
  detectEnabled: false,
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
  schedule?: string;
  /** Ongkir/ongkos kirim yang ikut ditagihkan. */
  shipping?: number;
  /** Split bill: rincian pembayaran per bagian. */
  payments?: PaymentSplit[];
  /** Pecah split bill: tiap bagian dapat nomor invoice & struk sendiri. */
  separateInvoices?: boolean;
  /** Simpan sebagai piutang: belum dibayar, dibayar nanti dari halaman Piutang. */
  deferred?: boolean;
};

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
  setOrderStatus: (id: string, status: OrderStatus) => void;
  deleteTransactions: (ids: string[]) => void;
  resetTransactions: () => void;
  resetAll: () => void;
};

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = usePersisted<Product[]>('kasir.products.v1', seedProducts);
  const [storedSettings, setSettings] = usePersisted<StoreSettings>('kasir.settings.v1', defaultSettings);
  // Merge with defaults so settings saved by older versions keep working.
  const settings = useMemo<StoreSettings>(() => ({ ...defaultSettings, ...storedSettings }), [storedSettings]);
  const [transactions, setTransactions] = usePersisted<Transaction[]>('kasir.transactions.v1', []);
  const [cart, setCart] = usePersisted<CartItem[]>('kasir.cart.v1', []);
  const [discountType, setDiscountType] = usePersisted<DiscountType>('kasir.discountType.v1', 'percent');
  const [discountValue, setDiscountValue] = usePersisted<number>('kasir.discountValue.v1', 0);
  const [customer, setCustomer] = usePersisted<string>('kasir.customer.v1', '');
  const [financeEntries, setFinanceEntries] = usePersisted<FinanceEntry[]>('kasir.finance.v1', []);
  const [notes, setNotes] = usePersisted<Note[]>('kasir.notes.v1', []);
  const [ratings, setRatings] = usePersisted<Rating[]>('kasir.ratings.v1', []);
  const [feedbacks, setFeedbacks] = usePersisted<Feedback[]>('kasir.feedbacks.v1', []);
  const [financeCategories, setFinanceCategories] = usePersisted<FinanceCategories>(
    'kasir.financeCategories.v1',
    defaultFinanceCategories,
  );

  const totals = useMemo<Totals>(() => {
    const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
    const rawDiscount = discountType === 'percent' ? (subtotal * discountValue) / 100 : discountValue;
    const discount = Math.min(Math.max(0, Math.round(rawDiscount)), subtotal);
    const taxable = subtotal - discount;
    const tax = Math.round((taxable * (settings.taxPercent || 0)) / 100);
    const costTotal = cart.reduce((sum, item) => sum + (item.cost ?? 0) * item.qty, 0);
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
  }, [cart, discountType, discountValue, settings.taxPercent]);

  const addItem = useCallback(
    (product: Product, choice?: { addOns?: string[]; addOnPrice?: number }) => {
      const addOnPrice = Math.max(0, Math.round(choice?.addOnPrice ?? 0));
      const addOns = choice?.addOns?.filter(Boolean) ?? [];
      const price = productPrice(product) + addOnPrice;
      const originalPrice = productDiscount(product) > 0 ? product.price : undefined;
      const stock = availableStock(product, products);
      // Produk dengan add-on berbeda menjadi baris keranjang sendiri.
      const key = addOns.length ? `${product.id}::${addOns.join('|')}` : product.id;
      setCart((prev) => {
        const existing = prev.find((item) => (item.key ?? item.productId) === key);
        if (existing) {
          if (existing.qty >= stock) return prev;
          return prev.map((item) =>
            (item.key ?? item.productId) === key ? { ...item, qty: item.qty + 1 } : item,
          );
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
          },
        ];
      });
    },
    [products, setCart],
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
        const safeQty = Math.max(0, Math.min(qty, stock - otherQty));
        return safeQty === 0
          ? prev.filter((item) => (item.key ?? item.productId) !== lineKey)
          : prev.map((item) =>
              (item.key ?? item.productId) === lineKey ? { ...item, qty: safeQty } : item,
            );
      });
    },
    [products, setCart],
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
