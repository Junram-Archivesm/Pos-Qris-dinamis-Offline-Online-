/**
 * Ikon checkout (kartu pembayaran + centang) untuk tombol "Bayar Sekarang".
 * Centangnya tergambar ulang berkala lewat CSS (.checkout-tick).
 */
export function CheckoutIcon({
  size = 20,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={`checkout-icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2.6" y="5" width="18.8" height="13.4" rx="3.2" />
      <path d="M2.6 9.4h18.8" />
      <path d="M8 14.8l2.5 2.5L16.4 11.4" className="checkout-tick" />
    </svg>
  );
}
