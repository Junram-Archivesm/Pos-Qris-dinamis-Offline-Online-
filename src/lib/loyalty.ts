/**
 * Aturan program loyalitas (member) yang jalan sepenuhnya offline:
 * poin dikumpulkan dari total belanja, tier naik dari akumulasi belanja,
 * dan poin bisa ditukar jadi potongan harga saat checkout.
 */
import type { LoyaltyMember, LoyaltyTier } from '../types';

/** Nilai tukar 1 poin dalam rupiah. */
export const LOYALTY_POINT_VALUE = 100;

/** Poin yang didapat tiap Rp1.000 belanja (sebelum bonus tier). */
export const LOYALTY_EARN_PER_1000 = 1;

/** Potongan poin maksimal 50% dari tagihan setelah diskon manual. */
export const LOYALTY_MAX_SHARE = 0.5;

/** Minimal poin yang bisa ditukar dalam satu transaksi. */
export const LOYALTY_MIN_REDEEM = 10;

type TierRule = {
  tier: LoyaltyTier;
  minSpend: number;
  multiplier: number;
  label: string;
  hint: string;
};

/** Urut dari tier terendah ke tertinggi. */
export const LOYALTY_TIERS: TierRule[] = [
  { tier: 'Bronze', minSpend: 0, multiplier: 1, label: 'Bronze', hint: 'Poin normal' },
  { tier: 'Silver', minSpend: 500_000, multiplier: 1.25, label: 'Silver', hint: 'Bonus poin 25%' },
  { tier: 'Gold', minSpend: 2_000_000, multiplier: 1.5, label: 'Gold', hint: 'Bonus poin 50%' },
];

export function tierRule(tier: LoyaltyTier): TierRule {
  return LOYALTY_TIERS.find((rule) => rule.tier === tier) ?? LOYALTY_TIERS[0];
}

export function tierOf(totalSpend: number): LoyaltyTier {
  const spend = Math.max(0, totalSpend);
  return [...LOYALTY_TIERS].reverse().find((rule) => spend >= rule.minSpend)?.tier ?? 'Bronze';
}

/** Tier berikutnya dan sisa belanja untuk naik level (null bila sudah tertinggi). */
export function nextTier(totalSpend: number): { tier: LoyaltyTier; remaining: number } | null {
  const next = LOYALTY_TIERS.find((rule) => rule.minSpend > Math.max(0, totalSpend));
  if (!next) return null;
  return { tier: next.tier, remaining: Math.max(0, next.minSpend - Math.max(0, totalSpend)) };
}

/** Poin yang didapat dari nominal belanja sesuai bonus tier. */
export function earnPoints(amount: number, tier: LoyaltyTier): number {
  const base = (Math.max(0, amount) / 1000) * LOYALTY_EARN_PER_1000;
  return Math.max(0, Math.round(base * tierRule(tier).multiplier));
}

/** Rupiah hasil penukaran poin. */
export function redeemValue(points: number): number {
  return Math.max(0, Math.round(points)) * LOYALTY_POINT_VALUE;
}

/**
 * Poin maksimal yang boleh ditukar: dibatasi sisa poin member dan 50% dari
 * tagihan setelah diskon manual. 0 berarti penukaran belum memenuhi syarat.
 */
export function maxRedeemPoints(member: LoyaltyMember | null, subtotal: number, discount: number): number {
  if (!member) return 0;
  const room = Math.max(0, Math.floor((subtotal - discount) * LOYALTY_MAX_SHARE));
  const byAmount = Math.floor(room / LOYALTY_POINT_VALUE);
  const points = Math.min(member.points, byAmount);
  return points >= LOYALTY_MIN_REDEEM ? points : 0;
}

/** Nomor HP disimpan sebagai digit saja supaya mudah dicari kasir. */
export function normalizePhone(value: string): string {
  return value.replace(/\D/g, '').slice(0, 15);
}

export function findMember(members: LoyaltyMember[], phone: string): LoyaltyMember | null {
  const target = normalizePhone(phone);
  if (!target) return null;
  return members.find((member) => member.phone === target) ?? null;
}

export function tierLabel(tier: LoyaltyTier): string {
  return tierRule(tier).label;
}
