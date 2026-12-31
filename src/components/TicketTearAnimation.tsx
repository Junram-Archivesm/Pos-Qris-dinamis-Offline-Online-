import { useEffect, useRef, useState } from 'react';

/**
 * Animasi sobek kupon (Ticket Tear / Coupon Tear) saat voucher berhasil
 * diclaim: kertas kupon ditarik di garis perforasi, potongan kecilnya
 * terlepas lalu jatuh, dan serpihan perforasi berjatuhan.
 */
export type TicketTearDetail = {
  code: string;
  label?: string;
};

type Listener = (detail: TicketTearDetail) => void;
const listeners = new Set<Listener>();

/** Panggil dari mana saja setelah voucher berhasil dipakai/diclaim. */
export function playTicketTear(detail: TicketTearDetail): void {
  listeners.forEach((listener) => listener(detail));
}

const DURATION_MS = 2600;

export function TicketTearAnimationHost() {
  const [item, setItem] = useState<{ id: number; detail: TicketTearDetail } | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const listener: Listener = (detail) => {
      setItem({ id: Date.now(), detail });
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setItem(null);
        timerRef.current = null;
      }, DURATION_MS);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!item) return null;
  const { code, label } = item.detail;

  return (
    <div
      key={item.id}
      className="ticket-tear-layer"
      role="status"
      aria-live="polite"
      aria-label={`Voucher ${code} berhasil diclaim`}
    >
      <div className="ticket-tear-scene" aria-hidden="true">
        <div className="tear-ticket">
          <div className="tear-ticket-main">
            <span className="tear-ticket-eyebrow">VOUCHER DISKON</span>
            <strong className="tear-ticket-value">{label ?? 'Potongan harga'}</strong>
            <span className="tear-ticket-code">{code}</span>
            <span className="tear-ticket-claim">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.2 4.2L19 7" />
              </svg>
              Diclaim
            </span>
          </div>
          <div className="tear-ticket-stub">
            <span className="tear-stub-notch tear-stub-notch-top" />
            <span className="tear-stub-notch tear-stub-notch-bottom" />
            <span className="tear-stub-dots" />
            <strong>Rp</strong>
          </div>
          <span className="tear-perforation" />
        </div>

        <div className="tear-bits">
          {Array.from({ length: 10 }, (_, index) => (
            <span
              key={index}
              className="tear-bit"
              style={{
                left: `${24 + (index % 5) * 13}px`,
                animationDelay: `${0.42 + index * 0.05}s`,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
