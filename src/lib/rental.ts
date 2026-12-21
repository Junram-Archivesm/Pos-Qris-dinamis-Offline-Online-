/**
 * Mode Rental & Penginapan: tarif sesi berdurasi (PS / billiard per jam) dan
 * penginapan per malam (hotel / homestay), aturan pembayaran, serta hitungan
 * tagihan sesi/kamar termasuk F&B.
 */
import type { Rental, RentalKind, RentalPaymentRule, RentalUnit } from '../types';

export type RentalCategoryInfo = {
  id: string;
  label: string;
  kind: RentalKind;
  emoji: string;
  unitLabel: string;
};

export const RENTAL_CATEGORIES: RentalCategoryInfo[] = [
  { id: 'PS', label: 'PS', kind: 'session', emoji: '🎮', unitLabel: 'jam' },
  { id: 'Billiard', label: 'Billiard', kind: 'session', emoji: '🎱', unitLabel: 'jam' },
  { id: 'Hotel', label: 'Hotel', kind: 'lodging', emoji: '🏨', unitLabel: 'malam' },
  { id: 'Homestay', label: 'Homestay', kind: 'lodging', emoji: '🏡', unitLabel: 'malam' },
];

export const RENTAL_KIND_LABEL: Record<RentalKind, string> = {
  session: 'Sesi berdurasi (per jam)',
  lodging: 'Penginapan (per malam)',
};

export const RENTAL_PAYMENT_LABEL: Record<RentalPaymentRule, string> = {
  prepay: 'Bayar di muka',
  postpay: 'Bayar di akhir',
};

export function rentalCategory(category: string): RentalCategoryInfo {
  return (
    RENTAL_CATEGORIES.find((item) => item.id.toLowerCase() === category.toLowerCase()) ?? {
      id: category || 'Rental',
      label: category || 'Rental',
      kind: 'session',
      emoji: '🎫',
      unitLabel: 'jam',
    }
  );
}

export function rentalKindForCategory(category: string): RentalKind {
  return rentalCategory(category).kind;
}

export function rentalUnitLabel(kind: RentalKind): string {
  return kind === 'lodging' ? 'malam' : 'jam';
}

export function rentalKindLabel(kind: RentalKind): string {
  return kind === 'lodging' ? 'Per malam' : 'Per jam';
}

const HOUR_MS = 3_600_000;
const NIGHT_MS = 86_400_000;

function unitMs(kind: RentalKind): number {
  return kind === 'lodging' ? NIGHT_MS : HOUR_MS;
}

/**
 * Jumlah unit yang ditagihkan. Sesi/malam dihitung dari waktu berjalan, minimal
 * 1. Untuk bayar di muka, durasi yang direncanakan menjadi minimum tagihan.
 */
export function rentalBilledUnits(rental: Rental, at = Date.now()): number {
  const started = new Date(rental.startedAt).getTime();
  const elapsed = Math.max(0, at - started);
  const used = Math.max(1, Math.ceil(elapsed / unitMs(rental.kind)));
  if (rental.paymentRule === 'prepay') {
    return Math.max(Math.max(1, Math.round(rental.plannedUnits || 1)), used);
  }
  return used;
}

export function rentalFnBTotal(rental: Rental): number {
  return (rental.fnbItems ?? []).reduce((sum, item) => sum + item.price * item.qty, 0);
}

export type RentalBill = {
  elapsedMs: number;
  /** Unit yang terpakai menurut waktu berjalan (minimal 1). */
  usedUnits: number;
  /** Unit yang ditagihkan (memperhitungkan bayar di muka). */
  billedUnits: number;
  rentCost: number;
  fnbTotal: number;
  total: number;
  paid: number;
  due: number;
  /** Perkiraan waktu selesai sesuai durasi rencana. */
  plannedEndAt: number;
  overtimeMs: number;
};

export function rentalBill(rental: Rental, at = Date.now()): RentalBill {
  const started = new Date(rental.startedAt).getTime();
  const elapsedMs = Math.max(0, at - started);
  const usedUnits = Math.max(1, Math.ceil(elapsedMs / unitMs(rental.kind)));
  const billedUnits = rentalBilledUnits(rental, at);
  const rentCost = Math.round(rental.rate * billedUnits);
  const fnb = rentalFnBTotal(rental);
  const total = rentCost + fnb;
  const paid = Math.max(0, rental.paidAmount ?? 0);
  const plannedEndAt = started + Math.max(1, rental.plannedUnits || 1) * unitMs(rental.kind);
  return {
    elapsedMs,
    usedUnits,
    billedUnits,
    rentCost,
    fnbTotal: fnb,
    total,
    paid,
    due: Math.max(0, total - paid),
    plannedEndAt,
    overtimeMs: Math.max(0, at - plannedEndAt),
  };
}

/** Label durasi berjalan, mis. "1 jam 12 menit" atau "2 hari 3 jam". */
export function elapsedLabel(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} hari ${hours} jam`;
  if (hours > 0) return `${hours} jam ${minutes} menit`;
  return `${minutes} menit`;
}

/** Estimasi biaya awal saat mulai (durasi rencana × tarif). */
export function rentalEstimate(unit: Pick<RentalUnit, 'rate' | 'defaultDuration'>): number {
  return Math.round(unit.rate * Math.max(1, Math.round(unit.defaultDuration || 1)));
}

/** Jumlah produk yang sudah dipesan di sesi/kamar aktif lain (belum dipotong dari stok). */
export function rentalReservedQty(
  rentals: Rental[],
  productId: string,
  excludeRentalId?: string,
): number {
  return rentals.reduce((sum, rental) => {
    if (rental.status !== 'active' || rental.id === excludeRentalId) return sum;
    const row = (rental.fnbItems ?? []).find((item) => item.productId === productId);
    return sum + (row?.qty ?? 0);
  }, 0);
}
