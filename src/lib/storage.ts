import { useEffect, useState } from 'react';

/** Event yang dipancarkan setelah data dari perangkat lain ditulis ke localStorage. */
export const APPLY_EVENT = 'kasir:apply';

export function notifyAppliedData(): void {
  try {
    window.dispatchEvent(new Event(APPLY_EVENT));
  } catch {
    /* ignore */
  }
}

/**
 * Persisted state that also stays in sync across browser tabs, so a sale on one
 * tab (e.g. the cashier screen) appears on another (e.g. the owner report) live.
 */
export function usePersisted<T>(
  key: string,
  initial: T | (() => T),
  sanitize?: (value: unknown) => T,
) {
  const clean = (value: unknown): T => (sanitize ? sanitize(value) : (value as T));
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return clean(JSON.parse(raw));
    } catch {
      /* ignore corrupted storage */
    }
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage may be full or blocked */
    }
  }, [key, value]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== key || event.newValue === null) return;
      try {
        setValue(clean(JSON.parse(event.newValue)));
      } catch {
        /* ignore malformed payloads from other tabs */
      }
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [key]);

  // Data yang ditulis oleh sinkronisasi antar perangkat langsung dipakai tanpa reload.
  useEffect(() => {
    function handleApply() {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) return;
        setValue((prev) => (JSON.stringify(prev) === raw ? prev : clean(JSON.parse(raw))));
      } catch {
        /* ignore malformed payloads */
      }
    }
    window.addEventListener(APPLY_EVENT, handleApply);
    return () => window.removeEventListener(APPLY_EVENT, handleApply);
  }, [key]);

  return [value, setValue] as const;
}

/** Re-renders on an interval so clocks and "x menit lalu" labels stay live. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
