import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CartItem } from '../../types';
import { rupiah } from '../../lib/format';
import {
  detectPlatformFee,
  MARKETPLACE_LABEL,
  type MarketplaceId,
} from '../../lib/marketplace';

export type MarketplaceFeeStatus = 'idle' | 'loading' | 'found' | 'manual' | 'not-found';

/**
 * State + deteksi otomatis biaya platform marketplace untuk pesanan online.
 * Deteksi berjalan ulang (dengan jeda singkat) saat platform atau nilai
 * pesanan berubah. Kasir tetap bisa menimpa angka hasil AI secara manual.
 */
export function useMarketplaceFee(input: {
  enabled: boolean;
  subtotal: number;
  items: CartItem[];
}) {
  const { enabled, subtotal, items } = input;
  const [platform, setPlatformState] = useState<MarketplaceId>('');
  const [customName, setCustomName] = useState('');
  const [feeText, setFeeText] = useState('');
  const [status, setStatus] = useState<MarketplaceFeeStatus>('idle');
  const [message, setMessage] = useState('');
  const [engineLabel, setEngineLabel] = useState('');
  const seq = useRef(0);

  const reset = useCallback(() => {
    seq.current += 1;
    setPlatformState('');
    setCustomName('');
    setFeeText('');
    setStatus('idle');
    setMessage('');
    setEngineLabel('');
  }, []);

  const itemsKey = useMemo(
    () => items.map((item) => `${item.productId}:${item.qty}:${item.price}`).join('|'),
    [items],
  );

  useEffect(() => {
    const request = ++seq.current;
    if (!enabled || !platform) {
      setStatus('idle');
      setMessage('');
      setEngineLabel('');
      return;
    }
    const name = platform === 'other' ? customName.trim() : MARKETPLACE_LABEL[platform];
    if (!name) {
      setStatus('idle');
      setMessage('Isi nama platform terlebih dahulu, atau pilih platform dari daftar.');
      setEngineLabel('');
      return;
    }
    if (!(subtotal > 0)) {
      setStatus('idle');
      setMessage('Subtotal pesanan masih kosong.');
      setEngineLabel('');
      return;
    }
    setFeeText('');
    setStatus('loading');
    setMessage('Mendeteksi biaya platform dengan AI secara real-time…');
    setEngineLabel('');
    const timer = window.setTimeout(() => {
      void detectPlatformFee({
        platform: name,
        subtotal,
        items: items.map((item) => ({ name: item.name, qty: item.qty, price: item.price })),
      }).then((result) => {
        if (request !== seq.current) return;
        setEngineLabel(result.engineLabel);
        if (result.detected) {
          setFeeText(String(result.fee));
          setStatus('found');
          setMessage(
            `Perkiraan AI ${result.engineLabel}: ${rupiah(result.fee)}${
              result.note ? ` • ${result.note}` : ''
            }`,
          );
        } else {
          setStatus('not-found');
          setMessage(result.reason);
        }
      });
    }, 600);
    return () => window.clearTimeout(timer);
    // itemsKey mewakili isi keranjang; items tidak perlu jadi dependensi langsung.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, platform, customName, subtotal, itemsKey]);

  const setPlatform = useCallback((next: MarketplaceId) => {
    setPlatformState(next);
    setFeeText('');
    setStatus('idle');
    setMessage('');
    setEngineLabel('');
  }, []);

  /** Isi manual dari kasir membatalkan hasil AI yang masih dalam perjalanan. */
  const setManualFee = useCallback((value: string) => {
    seq.current += 1;
    setFeeText(value);
    setStatus('manual');
    setMessage(value ? 'Biaya platform diisi manual.' : '');
    setEngineLabel('');
  }, []);

  const platformName =
    !platform ? '' : platform === 'other' ? customName.trim() : MARKETPLACE_LABEL[platform];
  const platformFee = Math.max(0, Math.round(Number(feeText) || 0));

  return {
    platform,
    customName,
    feeText,
    status,
    message,
    engineLabel,
    platformName,
    platformFee,
    setPlatform,
    setCustomName,
    setManualFee,
    reset,
  };
}

export type MarketplaceFeeState = ReturnType<typeof useMarketplaceFee>;
