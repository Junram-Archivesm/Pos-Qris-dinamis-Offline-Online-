/**
 * Pemberi tahu pesanan di layar kasir: toast maskot saat pesanan baru masuk
 * dan saat dapur mengubah statusnya (sinkron lewat localStorage/pairing).
 */
import { useEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { ORDER_STATUS_LABEL, ORDER_TYPE_LABEL, isKitchenOrder, orderStatusOf } from '../lib/orders';
import { rupiah } from '../lib/format';
import { consumeOrderVoiceAnnounced, notifyEvent } from '../lib/notify';
import type { OrderStatus } from '../types';

export function OrderNotifier({ onOpenOrders }: { onOpenOrders: () => void }) {
  const { transactions, settings } = useStore();
  const seen = useRef<Map<string, OrderStatus>>(new Map());
  const ready = useRef(false);

  useEffect(() => {
    if (!ready.current) {
      transactions.forEach((tx) => seen.current.set(tx.id, orderStatusOf(tx)));
      ready.current = true;
      return;
    }

    transactions.forEach((tx) => {
      const status = orderStatusOf(tx);
      // Pesanan yang seluruhnya digital tidak melewati dapur, jadi tanpa notifikasi antrean.
      if (!isKitchenOrder(tx)) {
        seen.current.set(tx.id, status);
        return;
      }
      const label = tx.queueNo || tx.orderNo;
      const previous = seen.current.get(tx.id);

      if (previous === undefined) {
        // Suara pembayaran sudah menyebut "pesanan baru", jadi tidak diulang.
        const voiceAlreadyDone = consumeOrderVoiceAnnounced(tx.id);
        notifyEvent({
          title: `Pesanan baru ${label}`,
          message: `${ORDER_TYPE_LABEL[tx.orderType ?? 'dine-in']}${
            tx.tableNo ? ` • meja ${tx.tableNo}` : ''
          } • ${rupiah(tx.total)}`,
          tone: 'info',
          motion: 'happy',
          push: true,
          tag: `order-${tx.id}`,
          voice: !voiceAlreadyDone,
          actionLabel: 'Buka antrean',
          onAction: onOpenOrders,
        });
      } else if (previous !== status) {
        notifyEvent({
          title: `Pesanan ${label} → ${ORDER_STATUS_LABEL[status]}`,
          message:
            status === 'ready'
              ? 'Makanan sudah matang dan siap diambil kasir.'
              : status === 'done'
                ? 'Pesanan sudah diserahkan ke pelanggan.'
                : status === 'working'
                  ? 'Dapur mulai mengerjakan pesanan.'
                  : 'Pesanan dikembalikan ke antrean.',
          tone: status === 'ready' || status === 'done' ? 'success' : 'info',
          motion: status === 'ready' || status === 'done' ? 'happy' : 'due',
          push: status === 'ready',
          tag: `order-${tx.id}-${status}`,
          actionLabel: 'Lihat pesanan',
          onAction: onOpenOrders,
        });
      }

      seen.current.set(tx.id, status);
    });

    seen.current.forEach((_, id) => {
      if (!transactions.some((tx) => tx.id === id)) seen.current.delete(id);
    });
  }, [transactions, onOpenOrders]);

  // Pengaturan notifikasi dipakai ToastCenter; komponen ini hanya memancarkan event.
  void settings.notificationsEnabled;
  return null;
}
