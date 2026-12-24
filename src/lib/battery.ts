import { useEffect, useState } from 'react';

/** Status baterai perangkat dari Battery Status API. `null` bila API tidak ada. */
export type BatteryState = { level: number; charging: boolean } | null;

type BatteryManagerLike = EventTarget & {
  level: number;
  charging: boolean;
};

/**
 * Baca status baterai dan ikuti perubahan level/daya. Peramban tanpa
 * `navigator.getBattery` (mis. Safari/iOS) mengembalikan `null`.
 */
export function useBattery(): BatteryState {
  const [battery, setBattery] = useState<BatteryState>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') return;
    let manager: BatteryManagerLike | null = null;
    let cancelled = false;
    const update = () => {
      if (!cancelled && manager) {
        setBattery({ level: manager.level, charging: manager.charging });
      }
    };
    nav
      .getBattery()
      .then((item) => {
        if (cancelled) return;
        manager = item;
        update();
        item.addEventListener('levelchange', update);
        item.addEventListener('chargingchange', update);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (manager) {
        manager.removeEventListener('levelchange', update);
        manager.removeEventListener('chargingchange', update);
      }
    };
  }, []);
  return battery;
}
