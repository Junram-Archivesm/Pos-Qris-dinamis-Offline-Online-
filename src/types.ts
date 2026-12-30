export type Category = 'Kopi' | 'Non-Kopi' | 'Makanan' | 'Snack' | 'Dessert' | string;

/** Satu komponen di dalam paket bundling: produk apa dan berapa unit per paket. */
export type BundleItem = { productId: string; qty: number };

/** Satu pilihan add-on, mis. "Level 3" atau "Less Ice". */
export type AddOnOption = { id: string; name: string; price: number };

/** Kelompok add-on produk, mis. "Level pedas" dengan pilihan 1–10. */
export type AddOnGroup = { id: string; name: string; options: AddOnOption[] };

/** Satu bahan pada resep untuk menghitung HPP produk. */
export type RecipeItem = {
  id: string;
  name: string;
  /** Jumlah bahan yang dipakai (mis. 0,2 untuk 200 gram bila satuan kg). */
  qty: number;
  /** Satuan bahan: kg, liter, pcs, gram, ml, dan sebagainya. */
  unit: string;
  /** Harga per satuan tersebut (rupiah). */
  unitCost: number;
  /** Susut/terbuang saat persiapan dalam persen (opsional). */
  wastePercent?: number;
  /** Bahan ini diusulkan AI (bukan disebut pengguna) — harga masih perkiraan. */
  estimated?: boolean;
};

export type Product = {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  price: number;
  cost: number;
  stock: number;
  category: Category;
  emoji: string;
  image?: string;
  /** Deskripsi singkat produk; tampil saat produk diketuk di mirror menu pelanggan. */
  description?: string;
  discountType?: DiscountType;
  discountValue?: number;
  active: boolean;
  /** Opsional: produk ini adalah paket berisi beberapa produk lain. */
  bundleItems?: BundleItem[];
  /** Opsional: produk digital (tanpa stok fisik, stok tidak berkurang). */
  digital?: boolean;
  /** Opsional: tanggal kadaluarsa produk (YYYY-MM-DD). */
  expiryDate?: string;
  /** Opsional: satuan jual, mis. "pcs", "kg", "gram", "liter". */
  unit?: string;
  /** Opsional: dijual berdasarkan berat, jumlah boleh pecahan (0,25 kg). */
  soldByWeight?: boolean;
  /** Opsional: add-on yang dipilih kasir saat menambahkan produk. */
  addOns?: AddOnGroup[];
  /** Opsional: label kelas model deteksi objek yang mewakili produk ini. */
  detectLabels?: string[];
  /** Opsional: resep bahan untuk menghitung HPP otomatis. */
  recipe?: RecipeItem[];
  /** Jumlah porsi/hasil jadi dari satu resep penuh (default 1). */
  recipeYield?: number;
  /** Opsional: supplier pemasok produk (fitur supplier aktif). */
  supplierId?: string;
  /** Opsional: harga grosir bertingkat berdasarkan jumlah item (fitur grosir aktif). */
  wholesaleTiers?: WholesaleTier[];
};

/** Harga grosir: minimal jumlah item dan harga per unit saat mencapai jumlah itu. */
export type WholesaleTier = {
  minQty: number;
  price: number;
};

/** Data supplier/pemasok barang (fitur opsional). */
export type Supplier = {
  id: string;
  name: string;
  phone: string;
  address?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
};

export type OrderType = 'dine-in' | 'take-away' | 'online';

/** Koneksi printer thermal: WiFi, Bluetooth, atau USB. */
export type PrinterConnection = 'wifi' | 'bluetooth' | 'usb';

/**
 * Alur pesanan: antrean → dikerjakan dapur → siap diambil kasir (`ready`) →
 * sudah diserahkan ke pelanggan (`done`). Kasir hanya bisa menyerahkan pesanan
 * yang sudah ditandai `ready` oleh dapur.
 */
export type OrderStatus = 'queued' | 'working' | 'ready' | 'done';

/** Alur cucian pada Mode Laundry (terpisah dari antrean penyiapan biasa). */
export type LaundryStatus = 'received' | 'washing' | 'drying' | 'ironing' | 'ready' | 'done';

/** Mode Rental & Penginapan: sesi berdurasi (PS/billiard) atau per malam (hotel/homestay). */
export type RentalKind = 'session' | 'lodging';

/** Aturan pembayaran unit rental: bayar di muka atau bayar di akhir. */
export type RentalPaymentRule = 'prepay' | 'postpay';

/** Unit yang disewakan: meja PS, meja billiard, kamar hotel, atau homestay. */
export type RentalUnit = {
  id: string;
  name: string;
  /** Kategori: PS, Billiard, Hotel, atau Homestay. */
  category: string;
  kind: RentalKind;
  /** Tarif per jam (sesi) atau per malam (penginapan). */
  rate: number;
  /** Durasi default dalam jam (sesi) atau malam (penginapan). */
  defaultDuration: number;
  paymentRule: RentalPaymentRule;
  createdAt: string;
  updatedAt: string;
};

/** Satu item F&B yang ikut ditagihkan ke sesi atau kamar. */
export type RentalFnBItem = {
  productId: string;
  name: string;
  price: number;
  qty: number;
  emoji: string;
};

export type RentalStatus = 'active' | 'done';

/** Snapshot rincian check-out rental untuk struk thermal (sewa, F&B, uang muka, sisa bayar). */
export type RentalReceiptInfo = {
  unitName: string;
  category: string;
  kind: RentalKind;
  startedAt: string;
  finishedAt: string;
  plannedUnits: number;
  usedUnits: number;
  billedUnits: number;
  elapsedMs: number;
  rate: number;
  paymentRule: RentalPaymentRule;
  rentCost: number;
  fnbItems: RentalFnBItem[];
  fnbTotal: number;
  total: number;
  /** Uang muka / pembayaran di muka sebelum check-out. */
  downPayment: number;
  /** Sisa bayar yang dilunasi saat check-out. */
  duePaid: number;
  method: PaymentMethod;
};

/** Sesi rental atau masa inap kamar yang sedang berjalan / sudah selesai. */
export type Rental = {
  id: string;
  unitId: string;
  unitName: string;
  category: string;
  kind: RentalKind;
  customer: string;
  phone?: string;
  startedAt: string;
  /** Durasi yang direncanakan saat mulai (jam atau malam). */
  plannedUnits: number;
  rate: number;
  paymentRule: RentalPaymentRule;
  fnbItems: RentalFnBItem[];
  status: RentalStatus;
  /** Nominal yang sudah dibayar di muka (0 bila bayar di akhir). */
  paidAmount?: number;
  paidAt?: string;
  finishedAt?: string;
  method?: PaymentMethod;
  total?: number;
  orderNo?: string;
  createdAt: string;
  updatedAt: string;
};

/** Satu bagian pembayaran saat split bill dipakai. */
export type PaymentSplit = {
  id: string;
  label: string;
  method: PaymentMethod;
  amount: number;
};

/** Invoice pecahan split bill: tiap bagian punya nomor & struk sendiri. */
export type SplitInvoice = {
  /** Nomor invoice bagian, mis. INV-261129-003-B. */
  orderNo: string;
  label: string;
  method: PaymentMethod;
  amount: number;
};

export type CartItem = {
  productId: string;
  /** Kunci baris keranjang: produk + kombinasi add-on (default = productId). */
  key?: string;
  name: string;
  price: number;
  qty: number;
  emoji: string;
  image?: string;
  cost?: number;
  originalPrice?: number;
  /** Paket bundling: komponen yang stoknya ikut berkurang saat dibayar. */
  bundleItems?: BundleItem[];
  digital?: boolean;
  /** Label add-on terpilih, mis. ["Level 3", "Less Ice"]. */
  addOns?: string[];
  /** Total harga add-on per unit. */
  addOnPrice?: number;
  /** Satuan jual produk saat masuk keranjang (mis. "kg"). */
  unit?: string;
  /** Baris keranjang dijual berdasarkan berat: jumlah boleh pecahan. */
  soldByWeight?: boolean;
};

export type DiscountType = 'percent' | 'amount';

export type PaymentMethod = 'cash' | 'qris' | 'transfer';

export type Totals = {
  subtotal: number;
  discount: number;
  taxable: number;
  tax: number;
  total: number;
  itemCount: number;
  costTotal: number;
  grossProfit: number;
};

export type Transaction = {
  id: string;
  orderNo: string;
  createdAt: string;
  items: CartItem[];
  subtotal: number;
  discount: number;
  discountType: DiscountType;
  discountValue: number;
  taxPercent: number;
  tax: number;
  tip?: number;
  tipType?: 'fixed' | 'percent';
  tipPercent?: number;
  costTotal?: number;
  grossProfit?: number;
  total: number;
  method: PaymentMethod;
  paid: number;
  change: number;
  customer: string;
  /** Nomor WhatsApp pelanggan untuk menagih piutang — opsional. */
  customerPhone?: string;
  cashier: string;
  qrisPayload?: string;
  giveawayUrl?: string;
  giveawayMessage?: string;
  note?: string;
  /** Jenis pesanan: makan di tempat, bawa pulang, atau pesanan online. */
  orderType?: OrderType;
  /** Nomor meja (mis. "12" atau "A3") — opsional. */
  tableNo?: string;
  /** Nomor antrean pengantaran/pengambilan. */
  queueNo?: string;
  /** Nomor resi pengiriman — opsional. */
  resi?: string;
  /** Link pengiriman (mis. tautan lacak kurir) — opsional. */
  shippingLink?: string;
  /** Jadwal antar/jemput (ISO) — opsional. */
  schedule?: string;
  /** Ongkir/ongkos kirim — opsional, ikut ditagihkan. */
  shipping?: number;
  /** Nama marketplace untuk pesanan online (mis. ShopeeFood, GoFood, GrabFood). */
  platformName?: string;
  /** Biaya platform marketplace yang ditanggung penjual — mengurangi laba, bukan tagihan pelanggan. */
  platformFee?: number;
  /** Gambar pesanan online (data URL) — opsional, mis. tangkapan pesanan atau bukti antar. */
  orderImage?: string;
  /** Rincian pembayaran saat split bill dipakai. */
  payments?: PaymentSplit[];
  /** Invoice per bagian bila split bill dipecah jadi beberapa invoice. */
  splitInvoices?: SplitInvoice[];
  /** Kode voucher diskon yang dipakai pada transaksi ini. */
  voucherCode?: string;
  /** Kartu stempel pelanggan yang ikut dicetak di struk (QR kedua). */
  stampToken?: string;
  stampName?: string;
  stampCount?: number;
  stampGoal?: number;
  stampReward?: string;
  /** Member loyalitas yang ikut transaksi ini. */
  loyaltyPhone?: string;
  loyaltyTier?: LoyaltyTier;
  loyaltyPointsRedeemed?: number;
  loyaltyPointsEarned?: number;
  loyaltyDiscount?: number;
  /** Status antrean pesanan. */
  orderStatus?: OrderStatus;
  statusUpdatedAt?: string;
  /** Status cucian Mode Laundry (terisi hanya untuk pesanan laundry). */
  laundryStatus?: LaundryStatus;
  laundryUpdatedAt?: string;
  /** Transaksi hasil tagihan sesi/kamar rental (tidak masuk antrean dapur). */
  rental?: boolean;
  /** Rincian check-out rental untuk struk thermal. */
  rentalInfo?: RentalReceiptInfo;
  /** Status pembayaran: transaksi "Bayar Nanti" tersimpan sebagai piutang. */
  paymentStatus?: 'paid' | 'unpaid';
  paidAt?: string;
  /** Waktu piutang dilunasi; hanya ada pada transaksi yang dulu berstatus piutang. */
  settledReceivableAt?: string;
};

export type FinanceType = 'income' | 'expense';

/** Kategori gaji: dibayar tiap minggu atau tiap bulan. */
export type PayrollPeriod = 'weekly' | 'monthly';

/**
 * Jadwal gaji karyawan. `dueDate` adalah tanggal gajian (YYYY-MM-DD) yang juga
 * dipakai pengingat toast, sedangkan `paidAt` menandai gaji yang sudah dibayar.
 */
export type Payroll = {
  id: string;
  name: string;
  period: PayrollPeriod;
  amount: number;
  dueDate: string;
  note?: string;
  paidAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type FinanceEntry = {
  id: string;
  type: FinanceType;
  category: string;
  note: string;
  amount: number;
  date: string;
  createdAt: string;
};

/**
 * Kartu stempel pelanggan. Kartu bisa dicetak/dibagikan sebagai QR berisi
 * `token`; kasir memindai QR itu untuk menambah satu stempel.
 */
export type StampCard = {
  id: string;
  /** Token unik yang dibawa QR kartu (mis. STP-7K2M9Q). */
  token: string;
  name: string;
  phone: string;
  /** Tanggal kadaluarsa (YYYY-MM-DD). */
  expiresAt: string;
  /** Jumlah stempel terkumpul. */
  stamps: number;
  /** Berapa kali hadiah sudah ditukar. */
  redeemed: number;
  createdAt: string;
  updatedAt: string;
};

/**
 * Voucher diskon yang dibuat kasir. Kode + QR-nya dibagikan ke pelanggan,
 * lalu dipakai di kasir sebagai potongan harga sekali pakai (atau beberapa kali).
 */
export type Voucher = {
  id: string;
  /** Kode unik yang dibawa QR voucher (mis. VCH-7K2M9Q). */
  code: string;
  discountType: DiscountType;
  /** Nilai diskon: persen (1–100) atau rupiah. */
  value: number;
  /** Minimal belanja agar voucher bisa dipakai (0 = tanpa minimal). */
  minSpend: number;
  /** Tanggal kadaluarsa (YYYY-MM-DD). */
  expiresAt: string;
  /** Batas pemakaian (0 = tanpa batas). */
  maxUses: number;
  /** Berapa kali voucher sudah dipakai. */
  uses: number;
  /**
   * Waktu voucher dipindai/dipasang di kasir. Selama terisi, voucher berstatus
   * terpakai dan menunggu pembayaran, supaya tidak dipakai ganda.
   */
  reservedAt?: string;
  createdAt: string;
  updatedAt: string;
};

/** Tingkat member loyalitas, naik dari akumulasi belanja. */
export type LoyaltyTier = 'Bronze' | 'Silver' | 'Gold';

/**
 * Member loyalitas toko. Disimpan di perangkat (localStorage) seperti data lain,
 * jadi tetap ada saat offline. Poin didapat dari setiap transaksi.
 */
export type LoyaltyMember = {
  id: string;
  name: string;
  /** Nomor HP sebagai identitas member (digit saja). */
  phone: string;
  points: number;
  totalSpend: number;
  visits: number;
  createdAt: string;
  updatedAt: string;
};

export type NoteAttachment = {
  id: string;
  name: string;
  type: string;
  /** Ukuran berkas setelah diolah (byte). */
  size: number;
  /** Isi berkas sebagai data URL, disimpan di perangkat. */
  dataUrl: string;
};

export type Note = {
  id: string;
  title: string;
  body: string;
  /** Tanggal rencana (opsional), format YYYY-MM-DD. */
  planDate?: string;
  /** Lampiran berkas dari perangkat (opsional). */
  attachments?: NoteAttachment[];
  createdAt: string;
  updatedAt: string;
};

export type Rating = {
  id: string;
  orderNo: string;
  stars: number;
  createdAt: string;
};

export type Feedback = {
  id: string;
  orderNo: string;
  text: string;
  createdAt: string;
};

export type MirrorStatus = 'cart' | 'payment' | 'paid';

export type MirrorItem = {
  name: string;
  qty: number;
  price: number;
  emoji: string;
  image?: string;
  /** Isi paket bundling (nama & jumlah per paket) agar pelanggan tahu komponennya. */
  bundle?: { name: string; qty: number }[];
};

export type MirrorSnapshot = {
  storeName: string;
  status: MirrorStatus;
  items: MirrorItem[];
  subtotal: number;
  discount: number;
  tax: number;
  taxPercent: number;
  tip: number;
  total: number;
  itemCount: number;
  customer: string;
  orderNo?: string;
  method?: PaymentMethod;
  paid?: number;
  change?: number;
  /** Rekening tujuan yang ditampilkan di layar pelanggan saat memilih transfer. */
  transfer?: { name: string; bank: string; number: string };
  qrisPayload?: string;
  /** Nominal yang tertanam di QR bila hanya sebagian tagihan dibayar QRIS (split bill). */
  qrisAmount?: number;
  giveawayUrl?: string;
  giveawayMessage?: string;
  orderType?: OrderType;
  queueNo?: string;
  tableNo?: string;
  orderStatus?: OrderStatus;
  updatedAt: number;
};

export type StoreSettings = {
  name: string;
  tagline: string;
  address: string;
  phone: string;
  /** Nama website toko, dipakai di kepala struk dan watermark transparan. */
  website: string;
  taxPercent: number;
  footerNote: string;
  staticQris: string;
  qrisUploadedAt: string;
  qrisLogo: string;
  qrisLogoSize: number;
  qrisColorMode: 'classic' | 'gradient';
  qrisColor1: string;
  qrisColor2: string;
  qrisGradient: 'diagonal' | 'horizontal' | 'vertical';
  qrisShape: 'square' | 'rounded' | 'dots' | 'classy';
  /** Opsional: tip/biaya admin dikirim sebagai tag 55 (02) + tag 56, bukan digabung ke tag 54. */
  qrisTipTags: boolean;
  /** Opsional: metode transfer bank ditawarkan di kasir dan tampil di layar pelanggan. */
  transferEnabled: boolean;
  /** Nama pemilik rekening penerima transfer. */
  transferName: string;
  /** Nama bank/e-wallet tujuan, mis. "BCA" atau "SeaBank". */
  transferBank: string;
  /** Nomor rekening tujuan transfer. */
  transferNumber: string;
  footerText: string;
  cashier: string;
  giveawayEnabled: boolean;
  giveawayUrl: string;
  giveawayMessage: string;
  /** Tampilkan ampao giveaway langsung di halaman mirror pelanggan. */
  giveawayMirrorOpen: boolean;
  voiceEnabled: boolean;
  voiceEngine: 'soundoftext' | 'browser';
  animationsEnabled: boolean;
  /** Bubble Screen: gelembung transparan melayang di layar (switch, opsional). */
  bubbleScreenEnabled: boolean;
  /** Warna aksen aplikasi (hex), bisa dikustom dari Pengaturan. */
  accentColor: string;
  /** Nuansa permukaan: hangat (kertas), netral, atau dingin. */
  surfaceTone: 'warm' | 'neutral' | 'cool';
  /** Efek kaca (glassmorphism) pada latar, kartu, dan header. */
  glassEnabled: boolean;
  /** Dua warna gradien kaca (hex). */
  glassColor1: string;
  glassColor2: string;
  /** Arah gradien kaca. */
  glassGradient: 'diagonal' | 'horizontal' | 'vertical' | 'radial';
  /** Kekuatan blur kaca dalam px (0–30). */
  glassBlur: number;
  /** Gambar latar kaca unggahan (data URL, kosong = pakai gradien). */
  glassImage: string;
  /** Template tampilan struk thermal (opsional). */
  receiptTemplate: 'classic' | 'minimal' | 'modern';
  /** Cetak struk otomatis setelah pembayaran berhasil (switch). */
  autoPrintReceipt: boolean;
  /** Koneksi printer thermal yang dipakai: WiFi, Bluetooth, atau USB. */
  printerConnection: PrinterConnection;
  /** Warna aksen struk (hex). Default gelap supaya tetap terbaca di printer thermal. */
  receiptAccent: string;
  /** Tampilkan info WiFi (SSID, username, password) di struk (switch, opsional). */
  wifiEnabled: boolean;
  wifiSsid: string;
  wifiUsername: string;
  wifiPassword: string;
  /** Tampilkan sosial media kustom di struk (switch, opsional). */
  socialEnabled: boolean;
  /** Teks sosial media kustom, satu baris satu akun, mis. "Instagram: @kopisenja". */
  socialText: string;
  /** Struk pintar: QR pelacakan pesanan & ajakan ulasan di bagian bawah struk. */
  /** AssistiveTouch melayang di pojok kanan bawah (opsional). */
  assistiveTouchEnabled: boolean;
  /** Kartu stempel pelanggan (opsional) — tampil di kasir & struk. */
  stampEnabled: boolean;
  /** Judul yang tercetak di kartu stempel. */
  stampTitle: string;
  /** Jumlah stempel untuk mendapat hadiah. */
  stampGoal: number;
  /** Nama hadiah gratis, mis. "1 Kopi Susu gratis". */
  stampReward: string;
  /** Masa berlaku kartu baru (hari). */
  stampValidityDays: number;
  /** Warna gradien kartu (hex). */
  stampColor1: string;
  stampColor2: string;
  /** Syarat & ketentuan kecil di kartu. */
  stampNote: string;
  /** Kirim info stempel ke WhatsApp pelanggan otomatis setiap stempel bertambah. */
  stampWaEnabled: boolean;
  /** Fitur voucher diskon + QR (opsional) — tampil di kasir. */
  voucherEnabled: boolean;
  /** Fitur supplier/pemasok barang (opsional) — data supplier & tautan ke produk. */
  supplierEnabled: boolean;
  /** Fitur harga grosir bertingkat per produk (opsional) — dipakai otomatis di kasir. */
  wholesaleEnabled: boolean;
  /** Mode Laundry (opsional): alur status cucian + pesan WhatsApp siap diambil. */
  laundryEnabled: boolean;
  /** Template pesan WhatsApp saat cucian siap diambil; mendukung {nama}, {nomor}, {toko}, {total}. */
  laundryWaTemplate: string;
  /** Mode Rental & Penginapan (opsional): papan sesi PS/billiard & kamar hotel/homestay. */
  rentalEnabled: boolean;
  /** Pesanan F&B dapat ditambahkan ke tagihan sesi atau kamar rental (switch). */
  rentalFnBEnabled: boolean;
  /** Mode usaha: katalog produk & stok otomatis berganti sesuai mode. */
  barbershopModeEnabled: boolean;
  steamModeEnabled: boolean;
  pharmacyModeEnabled: boolean;
  workshopModeEnabled: boolean;
  /** Mode Mix (opsional): gabungkan katalog beberapa mode usaha yang aktif bersamaan. */
  mixModeEnabled: boolean;
  /** Alur pembayaran: true = bayar lunas dulu sebelum diproses, false = proses dulu bayar menyusul. */
  payBeforeProcess: boolean;
  /** Bunyi bip pendek saat produk ditambahkan ke keranjang (switch, default aktif). */
  addToCartBeepEnabled: boolean;
  /** Layar penuh (full screen) untuk menyembunyikan bilah URL peramban (switch). */
  fullscreenEnabled: boolean;
  /** Tampilkan kecepatan koneksi (Mbps) di indikator jaringan layar penuh (switch). */
  networkSpeedEnabled: boolean;
  /** Notifikasi push browser + toast maskot di dalam aplikasi. */
  notificationsEnabled: boolean;
  /** Lama notifikasi yang sudah dibaca tetap tampil sebelum dihapus otomatis (bulan, 1–24). */
  notificationRetentionMonths: number;
  /** Auto tampilkan nomor antrean: setiap pesanan baru otomatis dapat nomor antrean. */
  autoQueueEnabled: boolean;
  /** Notifikasi push PWA di luar tab (pesanan baru & pesanan siap diambil). */
  pushEnabled: boolean;
  /** Kunci publik VAPID untuk langganan Web Push dari server (opsional). */
  pushVapidPublicKey: string;
  /** Banner promosi yang tampil di live mirror menu (data URL). */
  menuBanner: string;
  /** Beberapa banner promosi (data URL) — diputar bergantian di live mirror menu. */
  menuBanners: string[];
  /** Jeda perpindahan banner otomatis dalam detik (2–30). */
  menuBannerInterval: number;
  /** Keterangan singkat di bawah banner promosi. */
  menuBannerCaption: string;
  /** Putar voice note chat otomatis saat perangkat mengizinkan. */
  chatAutoplayVoice: boolean;
  /** Deteksi objek saat scan stok/kasir. */
  detectEnabled: boolean;
  /** Mesin deteksi: model ONNX di perangkat atau AI DeepSeek lewat internet. */
  detectEngine: 'model' | 'ai' | 'computer';
  /** Jeda antar permintaan deteksi AI dalam detik (2–15). */
  detectAiIntervalSec: number;
  /** Ambang keyakinan deteksi objek (0–1). */
  detectThreshold: number;
  /** Normalisasi gambar: ImageNet untuk RF-DETR, 0–1 untuk RT-DETR. */
  detectNormalize: 'imagenet' | 'unit';
  /** Slot background logit RF-DETR: terakhir (custom), pertama (legacy), atau tanpa. */
  detectBackground: 'last' | 'first' | 'none';
  /** Daftar label kelas sesuai urutan kelas model. */
  detectLabels: string[];
  /** Client ID OAuth Google untuk cadangan Drive (opsional, kosong = fitur mati). */
  driveClientId: string;
  /** Cadangan otomatis harian ke Google Drive saat aplikasi dibuka. */
  driveAutoBackup: boolean;
  /** Format tujuan cadangan: Google Sheets atau CSV biasa. */
  driveBackupFormat: 'sheet' | 'csv';
  /** Waktu ISO cadangan Drive terakhir yang berhasil. */
  driveLastBackupAt: string;
  /** Pengingat gaji (toast bermaskot) saat tanggal gajian tiba. */
  payrollReminderEnabled: boolean;
  /** Isi pesan pengingat gaji; mendukung {nama}, {kategori}, {tanggal}, {nominal}. */
  payrollReminderMessage: string;
  /** Batas RB cost (%) agar beban gaji dianggap aman & adil. */
  payrollMaxRatio: number;
  /** Nama file model aktif (byte model tersimpan di IndexedDB perangkat). */
  detectModelName: string;
  detectModelUpdatedAt: string;
};
