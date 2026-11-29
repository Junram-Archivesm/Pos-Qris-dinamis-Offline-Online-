export const DEFAULT_GIVEAWAY_MESSAGE =
  'URL ini bersifat resmi dari kami, tenang saja link yang kami berikan mengarahkan kalian ke e wallet untuk men-claim hadiah yang kamu dapatkan😊, selamat kamu mendapatkan give dari kami🎊🎁.';

/** Adds https:// when the cashier typed a bare domain, keeps valid schemes. */
export function normalizeGiveawayUrl(raw: string): string {
  const value = (raw || '').trim();
  if (!value) return '';
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
}

export function isGiveawayUrl(raw: string): boolean {
  if (!raw || !raw.trim()) return false;
  try {
    const parsed = new URL(normalizeGiveawayUrl(raw));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Compact host + path for receipts and chips. */
export function shortGiveawayUrl(raw: string, max = 58): string {
  const clean = normalizeGiveawayUrl(raw).replace(/^https?:\/\//i, '');
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}
