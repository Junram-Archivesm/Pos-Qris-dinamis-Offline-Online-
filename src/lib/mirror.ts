import type {
  CartItem,
  MirrorSnapshot,
  OrderType,
  PaymentMethod,
  Product,
  StoreSettings,
  Totals,
  Transaction,
} from '../types';

export const MIRROR_KEY = 'kasir.mirror.v1';
const CHANNEL_NAME = 'kasir-mirror-live';

type CartSource = {
  cart: CartItem[];
  totals: Totals;
  settings: StoreSettings;
  customer: string;
  /** Katalog produk, dipakai untuk menamai komponen paket bundling. */
  products?: Product[];
};

export function mirrorUrl(): string {
  return `${window.location.origin}${window.location.pathname}#pelanggan`;
}

/** Layar dapur khusus staf: kartu pesanan + tombol status. */
export function kitchenMirrorUrl(): string {
  return `${window.location.origin}${window.location.pathname}#dapur`;
}

/** Live mirror menu untuk pelanggan, lengkap dengan banner promosi. */
export function menuMirrorUrl(): string {
  return `${window.location.origin}${window.location.pathname}#menu`;
}

/** Live mirror laporan untuk dibagikan ke layar lain. */
export function reportMirrorUrl(): string {
  return `${window.location.origin}${window.location.pathname}#laporan`;
}

function itemsOf(cart: CartItem[], products: Product[] = []) {
  return cart.map((item) => ({
    name: item.name,
    qty: item.qty,
    price: item.price,
    emoji: item.emoji,
    image: item.image,
    // Transparansi pelanggan: paket bundling ikut menampilkan isi komponennya.
    bundle: item.bundleItems?.length
      ? item.bundleItems.map((entry) => ({
          name: products.find((product) => product.id === entry.productId)?.name ?? 'Produk',
          qty: Math.max(1, Math.round(entry.qty)),
        }))
      : undefined,
  }));
}

export function buildCartSnapshot({ cart, totals, settings, customer, products }: CartSource): MirrorSnapshot {
  return {
    storeName: settings.name,
    status: 'cart',
    items: itemsOf(cart, products),
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    taxPercent: settings.taxPercent,
    tip: 0,
    total: totals.total,
    itemCount: totals.itemCount,
    customer: customer.trim(),
    updatedAt: Date.now(),
  };
}

export function buildPaymentSnapshot({
  cart,
  totals,
  settings,
  customer,
  products,
  tip,
  method,
  qrisPayload,
  qrisAmount,
  shipping = 0,
  orderType,
  queueNo,
  tableNo,
  transfer,
}: CartSource & {
  tip: number;
  method?: PaymentMethod;
  qrisPayload?: string;
  qrisAmount?: number;
  shipping?: number;
  orderType?: OrderType;
  queueNo?: string;
  tableNo?: string;
  /** Rekening tujuan transfer yang tampil di layar pelanggan. */
  transfer?: { name: string; bank: string; number: string };
}): MirrorSnapshot {
  const safeTip = Math.max(0, Math.round(tip));
  const safeShipping = Math.max(0, Math.round(shipping));
  return {
    storeName: settings.name,
    status: 'payment',
    items: itemsOf(cart, products),
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    taxPercent: settings.taxPercent,
    tip: safeTip,
    total: totals.total + safeTip + safeShipping,
    itemCount: totals.itemCount,
    customer: customer.trim(),
    method: method === 'qris' && qrisPayload ? 'qris' : method === 'transfer' ? 'transfer' : 'cash',
    transfer: method === 'transfer' ? transfer : undefined,
    qrisPayload,
    qrisAmount: qrisPayload && qrisAmount ? Math.round(qrisAmount) : undefined,
    orderType,
    queueNo,
    tableNo,
    updatedAt: Date.now(),
  };
}

export function buildPaidSnapshot(
  tx: Transaction,
  storeName: string,
  products: Product[] = [],
): MirrorSnapshot {
  return {
    storeName,
    status: 'paid',
    items: itemsOf(tx.items, products),
    subtotal: tx.subtotal,
    discount: tx.discount,
    tax: tx.tax,
    taxPercent: tx.taxPercent,
    tip: tx.tip ?? 0,
    total: tx.total,
    itemCount: tx.items.reduce((sum, item) => sum + item.qty, 0),
    customer: tx.customer,
    orderNo: tx.orderNo,
    method: tx.method,
    paid: tx.paid,
    change: tx.change,
    giveawayUrl: tx.giveawayUrl,
    giveawayMessage: tx.giveawayMessage,
    orderType: tx.orderType,
    queueNo: tx.queueNo,
    tableNo: tx.tableNo,
    orderStatus: tx.orderStatus,
    updatedAt: Date.now(),
  };
}

export function publishMirror(snapshot: MirrorSnapshot): void {
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify(snapshot));
  } catch {
    /* storage may be blocked */
  }
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage(snapshot);
    channel.close();
  } catch {
    /* BroadcastChannel unsupported: the storage event still syncs tabs */
  }
}

export function readMirror(): MirrorSnapshot | null {
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    return raw ? (JSON.parse(raw) as MirrorSnapshot) : null;
  } catch {
    return null;
  }
}

export function subscribeMirror(handler: (snapshot: MirrorSnapshot) => void): () => void {
  function handleStorage(event: StorageEvent) {
    if (event.key !== MIRROR_KEY) return;
    const snapshot = readMirror();
    if (snapshot) handler(snapshot);
  }

  window.addEventListener('storage', handleStorage);

  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent) => {
      if (event.data) handler(event.data as MirrorSnapshot);
    };
  } catch {
    channel = null;
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    channel?.close();
  };
}
