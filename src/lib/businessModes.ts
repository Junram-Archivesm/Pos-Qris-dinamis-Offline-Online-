/**
 * Mode usaha (barbershop/salon, steam motor & mobil, apotek/farmasi, bengkel
 * motor & mobil). Tiap mode punya katalog produk & stok sendiri; saat switch
 * mode dinyalakan, daftar produk aktif langsung diganti ke katalog mode itu.
 * Mode Mix (opsional) menggabungkan katalog beberapa mode yang aktif bersamaan.
 */
import type { Product, StoreSettings } from '../types';

export type BusinessMode = 'barbershop' | 'steam' | 'pharmacy' | 'workshop';

export type BusinessModeSettingKey =
  | 'barbershopModeEnabled'
  | 'steamModeEnabled'
  | 'pharmacyModeEnabled'
  | 'workshopModeEnabled';

export type BusinessModeMeta = {
  id: BusinessMode;
  label: string;
  shortLabel: string;
  description: string;
  emoji: string;
  prefix: string;
  code: string;
};

export type ModeCatalogMap = Partial<Record<BusinessMode, Product[]>>;

export const BUSINESS_MODES: BusinessModeMeta[] = [
  {
    id: 'barbershop',
    label: 'Mode Barbershop / Salon',
    shortLabel: 'Barbershop / Salon',
    emoji: '💈',
    prefix: 'bsp-',
    code: '1',
    description:
      'Katalog layanan potong rambut, cukur, perawatan, creambath, pewarnaan, dan salon dengan stok kuota layanan.',
  },
  {
    id: 'steam',
    label: 'Mode Steam Motor & Mobil',
    shortLabel: 'Steam Motor & Mobil',
    emoji: '🚿',
    prefix: 'stm-',
    code: '2',
    description:
      'Paket cuci steam motor & mobil, detailing interior, poles body, dan perawatan kendaraan dengan stok paket.',
  },
  {
    id: 'pharmacy',
    label: 'Mode Apotek / Farmasi',
    shortLabel: 'Apotek / Farmasi',
    emoji: '💊',
    prefix: 'apt-',
    code: '3',
    description:
      'Obat bebas, vitamin, alat kesehatan, dan perlengkapan farmasi dengan stok barang yang siap dijual.',
  },
  {
    id: 'workshop',
    label: 'Mode Bengkel Motor & Mobil',
    shortLabel: 'Bengkel Motor & Mobil',
    emoji: '🔧',
    prefix: 'bng-',
    code: '4',
    description:
      'Jasa servis, sparepart, oli, aki, ban, dan perlengkapan bengkel dengan stok sparepart serta kuota servis.',
  },
];

export const MODE_SETTING_KEYS: Record<BusinessMode, BusinessModeSettingKey> = {
  barbershop: 'barbershopModeEnabled',
  steam: 'steamModeEnabled',
  pharmacy: 'pharmacyModeEnabled',
  workshop: 'workshopModeEnabled',
};

function modeProduct(
  mode: BusinessModeMeta,
  index: number,
  name: string,
  sku: string,
  price: number,
  cost: number,
  stock: number,
  category: string,
  emoji: string,
  extras: Partial<Product> = {},
): Product {
  const id = `${mode.prefix}${String(index).padStart(2, '0')}`;
  const barcode = `899${mode.code}${String(index).padStart(2, '0')}0000000`;
  return {
    id,
    name,
    sku,
    barcode,
    price,
    cost,
    stock,
    category,
    emoji,
    active: true,
    ...extras,
  };
}

const BARBERSHOP = BUSINESS_MODES[0];
const STEAM = BUSINESS_MODES[1];
const PHARMACY = BUSINESS_MODES[2];
const WORKSHOP = BUSINESS_MODES[3];

/** Katalog bawaan tiap mode usaha (barang/layanan + stok awal). */
export const MODE_CATALOGS: Record<BusinessMode, Product[]> = {
  barbershop: [
    modeProduct(BARBERSHOP, 1, 'Potong Rambut Pria', 'BSP-001', 35000, 8000, 40, 'Potong Rambut', '💈'),
    modeProduct(BARBERSHOP, 2, 'Potong Rambut Wanita', 'BSP-002', 60000, 15000, 30, 'Potong Rambut', '✂️'),
    modeProduct(BARBERSHOP, 3, 'Cukur Jenggot / Shaving', 'BSP-003', 25000, 5000, 30, 'Cukur', '🪒'),
    modeProduct(BARBERSHOP, 4, 'Cuci Rambut & Blow', 'BSP-004', 30000, 7000, 35, 'Perawatan', '🚿'),
    modeProduct(BARBERSHOP, 5, 'Creambath', 'BSP-005', 55000, 15000, 20, 'Perawatan', '🧴'),
    modeProduct(BARBERSHOP, 6, 'Cat Rambut', 'BSP-006', 90000, 30000, 15, 'Pewarnaan', '🎨'),
    modeProduct(BARBERSHOP, 7, 'Smoothing / Rebonding', 'BSP-007', 150000, 50000, 8, 'Pewarnaan', '✨'),
    modeProduct(BARBERSHOP, 8, 'Facial Pria', 'BSP-008', 45000, 12000, 18, 'Perawatan', '🧖'),
  ],
  steam: [
    modeProduct(STEAM, 1, 'Steam Motor', 'STM-001', 15000, 4000, 50, 'Cuci Steam', '🏍️'),
    modeProduct(STEAM, 2, 'Steam Mobil Kecil', 'STM-002', 35000, 10000, 30, 'Cuci Steam', '🚗'),
    modeProduct(STEAM, 3, 'Steam Mobil Besar', 'STM-003', 45000, 13000, 20, 'Cuci Steam', '🚙'),
    modeProduct(STEAM, 4, 'Cuci + Semir Ban', 'STM-004', 25000, 6000, 35, 'Tambahan', '🛞'),
    modeProduct(STEAM, 5, 'Detailing Interior', 'STM-005', 75000, 25000, 12, 'Detailing', '🧽'),
    modeProduct(STEAM, 6, 'Poles Body', 'STM-006', 120000, 40000, 10, 'Detailing', '✨'),
    modeProduct(STEAM, 7, 'Cuci Mesin Motor', 'STM-007', 30000, 8000, 18, 'Tambahan', '🔧'),
    modeProduct(STEAM, 8, 'Paket Cuci + Wax', 'STM-008', 60000, 18000, 15, 'Detailing', '🧴'),
  ],
  pharmacy: [
    modeProduct(PHARMACY, 1, 'Paracetamol 500mg (10 tablet)', 'APT-001', 8000, 5000, 80, 'Obat Bebas', '💊'),
    modeProduct(PHARMACY, 2, 'Ibuprofen 400mg (10 tablet)', 'APT-002', 12000, 8000, 60, 'Obat Bebas', '💊'),
    modeProduct(PHARMACY, 3, 'Obat Batuk Sirup 60ml', 'APT-003', 18000, 12000, 40, 'Obat Bebas', '🧴'),
    modeProduct(PHARMACY, 4, 'Vitamin C 500mg (10 tablet)', 'APT-004', 15000, 9000, 55, 'Vitamin', '🍊'),
    modeProduct(PHARMACY, 5, 'Vitamin D3 1000 IU', 'APT-005', 25000, 16000, 35, 'Vitamin', '☀️'),
    modeProduct(PHARMACY, 6, 'Oralit Sachet', 'APT-006', 3000, 1800, 120, 'Obat Bebas', '🧂'),
    modeProduct(PHARMACY, 7, 'Plester Luka', 'APT-007', 12000, 8000, 70, 'Alat Kesehatan', '🩹'),
    modeProduct(PHARMACY, 8, 'Masker Medis (50 pcs)', 'APT-008', 35000, 24000, 45, 'Alat Kesehatan', '😷'),
    modeProduct(PHARMACY, 9, 'Thermometer Digital', 'APT-009', 85000, 60000, 12, 'Alat Kesehatan', '🌡️'),
    modeProduct(PHARMACY, 10, 'Alkohol Swab (100 pcs)', 'APT-010', 18000, 11000, 40, 'Alat Kesehatan', '🧪'),
  ],
  workshop: [
    modeProduct(WORKSHOP, 1, 'Jasa Servis Ringan', 'BNG-001', 50000, 15000, 30, 'Jasa Servis', '🔧'),
    modeProduct(WORKSHOP, 2, 'Jasa Servis Besar', 'BNG-002', 120000, 40000, 15, 'Jasa Servis', '🛠️'),
    modeProduct(WORKSHOP, 3, 'Ganti Oli Mesin', 'BNG-003', 65000, 45000, 25, 'Oli & Cairan', '🛢️'),
    modeProduct(WORKSHOP, 4, 'Oli Mesin 1 Liter', 'BNG-004', 55000, 40000, 40, 'Oli & Cairan', '🛢️'),
    modeProduct(WORKSHOP, 5, 'Busi Motor', 'BNG-005', 25000, 15000, 50, 'Sparepart', '⚡'),
    modeProduct(WORKSHOP, 6, 'Kampas Rem Motor', 'BNG-006', 45000, 28000, 30, 'Sparepart', '🛑'),
    modeProduct(WORKSHOP, 7, 'Ban Tubeless Motor', 'BNG-007', 150000, 110000, 16, 'Sparepart', '🛞'),
    modeProduct(WORKSHOP, 8, 'Aki Motor', 'BNG-008', 180000, 140000, 10, 'Sparepart', '🔋'),
    modeProduct(WORKSHOP, 9, 'Servis CVT / Tune Up', 'BNG-009', 85000, 30000, 18, 'Jasa Servis', '⚙️'),
    modeProduct(WORKSHOP, 10, 'Tambal Ban', 'BNG-010', 15000, 5000, 50, 'Jasa Servis', '🩹'),
  ],
};

/** Mode usaha yang sedang menyala sesuai pengaturan. */
export function activeBusinessModes(
  settings: Pick<StoreSettings, BusinessModeSettingKey>,
): BusinessMode[] {
  return BUSINESS_MODES.filter((mode) => settings[MODE_SETTING_KEYS[mode.id]]).map(
    (mode) => mode.id,
  );
}

/** Mode pemilik sebuah produk mode (berdasarkan awalan ID), atau null. */
export function modeOfProductId(id: string): BusinessMode | null {
  return BUSINESS_MODES.find((mode) => id.startsWith(mode.prefix))?.id ?? null;
}

/** Salinan katalog bawaan satu mode (agar state tidak berbagi referensi). */
export function defaultModeCatalog(mode: BusinessMode): Product[] {
  return (MODE_CATALOGS[mode] ?? []).map((product) => ({ ...product }));
}

/**
 * Gabungkan katalog untuk mode-mode yang aktif. Katalog tersimpan dipakai bila
 * ada (termasuk perubahan stok/pengguna), sisanya memakai katalog bawaan.
 */
export function buildModeProducts(modes: BusinessMode[], saved: ModeCatalogMap): Product[] {
  const result: Product[] = [];
  const seen = new Set<string>();
  modes.forEach((mode) => {
    const list = saved[mode] ?? defaultModeCatalog(mode);
    list.forEach((product) => {
      if (seen.has(product.id)) return;
      seen.add(product.id);
      result.push({ ...product });
    });
  });
  return result;
}

/**
 * Simpan produk yang sedang tampil ke katalog mode pemiliknya sebelum mode
 * diganti. Produk buatan pengguna tanpa awalan mode ikut mode aktif pertama.
 */
export function stashModeProducts(
  current: Product[],
  activeModes: BusinessMode[],
  saved: ModeCatalogMap,
): ModeCatalogMap {
  if (!activeModes.length) return saved;
  const next: ModeCatalogMap = { ...saved };
  if (activeModes.length === 1) {
    next[activeModes[0]] = current.map((product) => ({ ...product }));
    return next;
  }
  activeModes.forEach((mode) => {
    next[mode] = [];
  });
  current.forEach((product) => {
    const owner = modeOfProductId(product.id) ?? activeModes[0];
    if (!activeModes.includes(owner)) return;
    next[owner] = [...(next[owner] ?? []), { ...product }];
  });
  return next;
}
