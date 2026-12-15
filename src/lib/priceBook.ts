/**
 * Kamus bahan lokal (offline).
 *
 * Menyimpan perkiraan harga bahan pokok di perangkat. Kamus ini dipakai untuk
 * mendeteksi bahan resep tanpa internet, dan bisa dibagikan ke warung lain
 * lewat teks "nama|satuan|harga" (koperasi kasir).
 */
import type { RecipeItem } from '../types';
import { uid } from './format';

export type PriceUnit = 'kg' | 'liter' | 'pcs';

export type PriceBookEntry = {
  name: string;
  unit: PriceUnit;
  unitCost: number;
};

const KEY = 'kasir.priceBook.v1';

export const DEFAULT_PRICE_BOOK: PriceBookEntry[] = [
  { name: 'kopi bubuk', unit: 'kg', unitCost: 180000 },
  { name: 'susu', unit: 'liter', unitCost: 18000 },
  { name: 'gula', unit: 'kg', unitCost: 16000 },
  { name: 'es batu', unit: 'kg', unitCost: 5000 },
  { name: 'tepung', unit: 'kg', unitCost: 12000 },
  { name: 'telur', unit: 'pcs', unitCost: 2500 },
  { name: 'nasi', unit: 'kg', unitCost: 14000 },
  { name: 'ayam', unit: 'kg', unitCost: 38000 },
  { name: 'minyak', unit: 'liter', unitCost: 17000 },
  { name: 'bawang merah', unit: 'kg', unitCost: 35000 },
  { name: 'bawang putih', unit: 'kg', unitCost: 40000 },
  { name: 'cabai', unit: 'kg', unitCost: 45000 },
  { name: 'garam', unit: 'kg', unitCost: 8000 },
  { name: 'kecap', unit: 'liter', unitCost: 25000 },
  { name: 'mie', unit: 'pcs', unitCost: 3500 },
  { name: 'roti', unit: 'pcs', unitCost: 8000 },
  { name: 'keju', unit: 'kg', unitCost: 120000 },
  { name: 'cokelat', unit: 'kg', unitCost: 90000 },
  { name: 'matcha', unit: 'kg', unitCost: 250000 },
  { name: 'teh', unit: 'kg', unitCost: 60000 },
  { name: 'lemon', unit: 'kg', unitCost: 25000 },
  { name: 'kentang', unit: 'kg', unitCost: 18000 },
  { name: 'tahu', unit: 'pcs', unitCost: 1000 },
  { name: 'pisang', unit: 'kg', unitCost: 15000 },
  { name: 'mentega', unit: 'kg', unitCost: 45000 },
  { name: 'krim', unit: 'liter', unitCost: 30000 },
  { name: 'air mineral', unit: 'pcs', unitCost: 3000 },
];

function normalizeUnit(value: unknown): PriceUnit {
  const unit = String(value ?? '').toLowerCase().trim();
  if (unit === 'kg' || unit === 'kilogram') return 'kg';
  if (unit === 'liter' || unit === 'l' || unit === 'lt') return 'liter';
  return 'pcs';
}

function validEntry(value: unknown): PriceBookEntry | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as { name?: unknown; unit?: unknown; unitCost?: unknown };
  const name = String(raw.name ?? '').trim().slice(0, 60);
  if (!name) return null;
  const cost = Math.max(0, Math.round(Number(raw.unitCost) || 0));
  return { name, unit: normalizeUnit(raw.unit), unitCost: cost };
}

/** Isi kamus dari perangkat; bila belum pernah diisi, pakai daftar bawaan. */
export function readPriceBook(): PriceBookEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const list = parsed.map(validEntry).filter((item): item is PriceBookEntry => item !== null);
        if (list.length) return list;
      }
    }
  } catch {
    /* localStorage penuh atau rusak */
  }
  return DEFAULT_PRICE_BOOK.map((entry) => ({ ...entry }));
}

export function savePriceBook(entries: PriceBookEntry[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(0, 200)));
  } catch {
    /* penyimpanan penuh atau diblokir */
  }
}

export function resetPriceBook(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Teks berbagi: satu bahan per baris, format "nama|satuan|harga". */
export function priceBookText(entries: PriceBookEntry[]): string {
  return entries.map((entry) => `${entry.name}|${entry.unit}|${entry.unitCost}`).join('\n');
}

/** Baca teks berbagi dari warung lain (pemisah |, ;, atau tab). */
export function parsePriceBookText(text: string): PriceBookEntry[] {
  const result: PriceBookEntry[] = [];
  text.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const parts = trimmed.split(/[|;\t]/).map((part) => part.trim());
    if (parts.length < 3) return;
    const name = parts[0].slice(0, 60);
    const unit = normalizeUnit(parts[1]);
    const cost = Math.max(0, Math.round(Number(parts[2].replace(/[^\d]/g, '')) || 0));
    if (!name || cost <= 0) return;
    result.push({ name, unit, unitCost: cost });
  });
  return result;
}

/** Gabungkan daftar impor ke kamus yang ada (nama + satuan sama = harga diperbarui). */
export function mergePriceBook(current: PriceBookEntry[], incoming: PriceBookEntry[]): PriceBookEntry[] {
  const map = new Map<string, PriceBookEntry>();
  [...current, ...incoming].forEach((entry) => {
    map.set(`${entry.name.toLowerCase()}|${entry.unit}`, entry);
  });
  return [...map.values()];
}

type UnitInfo = { base: PriceUnit; factor: number };

const UNIT_ALIASES: Record<string, UnitInfo> = {
  kg: { base: 'kg', factor: 1 },
  kilogram: { base: 'kg', factor: 1 },
  g: { base: 'kg', factor: 0.001 },
  gr: { base: 'kg', factor: 0.001 },
  gram: { base: 'kg', factor: 0.001 },
  ons: { base: 'kg', factor: 0.1 },
  liter: { base: 'liter', factor: 1 },
  l: { base: 'liter', factor: 1 },
  lt: { base: 'liter', factor: 1 },
  ml: { base: 'liter', factor: 0.001 },
  mili: { base: 'liter', factor: 0.001 },
  pcs: { base: 'pcs', factor: 1 },
  buah: { base: 'pcs', factor: 1 },
  butir: { base: 'pcs', factor: 1 },
  biji: { base: 'pcs', factor: 1 },
  potong: { base: 'pcs', factor: 1 },
  ekor: { base: 'pcs', factor: 1 },
  lembar: { base: 'pcs', factor: 1 },
  bungkus: { base: 'pcs', factor: 1 },
  botol: { base: 'pcs', factor: 1 },
  gelas: { base: 'pcs', factor: 1 },
  porsi: { base: 'pcs', factor: 1 },
  sachet: { base: 'pcs', factor: 1 },
  siung: { base: 'pcs', factor: 1 },
};

function tokensOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3);
}

function findEntry(name: string, book: PriceBookEntry[]): PriceBookEntry | null {
  const lower = name.toLowerCase();
  const words = tokensOf(name);
  let bestEntry: PriceBookEntry | null = null;
  let bestScore = 0;
  for (const entry of book) {
    const entryLower = entry.name.toLowerCase();
    const entryWords = tokensOf(entry.name);
    let score = 0;
    if (lower.includes(entryLower) || entryLower.includes(lower)) score = 100 - Math.abs(lower.length - entryLower.length);
    else {
      const shared = entryWords.filter((word) => words.some((item) => item === word || item.startsWith(word) || word.startsWith(item)));
      const need = Math.max(1, Math.ceil(entryWords.length / 2));
      if (shared.length >= need) score = shared.length * 10;
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }
  return bestEntry;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export type LocalRecipeResult = {
  items: RecipeItem[];
  note: string;
  engine: 'lokal';
};

/**
 * Deteksi bahan resep tanpa internet dari teks bebas, mis.
 * "200 g nasi, 1 butir telur, 50 g ayam". Bahan yang tidak ada di kamus
 * diberi harga 0 agar pengguna mengisi sendiri.
 */
export function estimateRecipeLocal(description: string, book: PriceBookEntry[]): LocalRecipeResult {
  const text = description.trim();
  if (!text) throw new Error('Tulis bahan resep lebih dulu. Contoh: 200 g nasi, 1 butir telur.');
  const segments = text
    .split(/[,;\n]+|\s+dan\s+/i)
    .map((part) => part.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 30);
  const items: RecipeItem[] = [];
  segments.forEach((segment) => {
    const match = segment.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
    if (!match) return;
    const qty = Number(match[1].replace(',', '.'));
    if (!Number.isFinite(qty) || qty <= 0) return;
    const rest = match[2].trim();
    if (!rest) return;
    const words = rest.split(/\s+/);
    let unitInfo: UnitInfo = { base: 'pcs', factor: 1 };
    let name = rest;
    if (words.length > 1) {
      const alias = UNIT_ALIASES[words[0].toLowerCase()];
      if (alias) {
        unitInfo = alias;
        name = words.slice(1).join(' ');
      }
    }
    name = name.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return;
    const entry = findEntry(name, book);
    let baseQty = qty * unitInfo.factor;
    let unit: string = unitInfo.base;
    let unitCost = 0;
    let estimated = true;
    if (entry) {
      // Bila satuan kamus berbeda jenis (mis. kg vs liter), pakai satuan kamus
      // dan anggap angka pengguna sudah dalam satuan itu.
      if (entry.unit === unitInfo.base) {
        unit = entry.unit;
        unitCost = entry.unitCost;
        estimated = false;
      } else if (entry.unit === 'pcs' && unitInfo.base === 'pcs') {
        unit = 'pcs';
        unitCost = entry.unitCost;
        estimated = false;
      } else {
        unit = entry.unit;
        baseQty = qty;
        unitCost = entry.unitCost;
        estimated = false;
      }
    }
    items.push({
      id: uid('rcp'),
      name,
      qty: round3(baseQty),
      unit,
      unitCost,
      wastePercent: 0,
      estimated,
    });
  });
  if (!items.length) {
    throw new Error('Tidak ada bahan dengan jumlah yang terbaca. Tulis seperti "200 g nasi, 1 butir telur".');
  }
  const unknown = items.filter((item) => item.estimated).length;
  return {
    items,
    engine: 'lokal',
    note:
      unknown > 0
        ? `Dideteksi tanpa internet dari kamus bahan lokal. ${unknown} bahan belum ada di kamus — lengkapi harganya manual.`
        : 'Dideteksi tanpa internet dari kamus bahan lokal. Periksa lagi harga sesuai toko Anda.',
  };
}
