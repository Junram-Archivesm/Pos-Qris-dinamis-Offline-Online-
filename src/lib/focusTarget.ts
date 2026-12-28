/** Tautan notifikasi ke halaman dan item yang harus dibuka/difokuskan. */
export type FocusKind =
  | 'transaction'
  | 'order'
  | 'receivable'
  | 'product'
  | 'note'
  | 'payroll'
  | 'activity';

export type FocusLink = {
  kind: FocusKind;
  id: string;
};

export type FocusRequest = FocusLink & {
  /** Berubah tiap klik supaya halaman yang sama tetap membuka item baru. */
  nonce: number;
};

export type NotificationTarget =
  | 'orders'
  | 'receivables'
  | 'products'
  | 'notes'
  | 'finance'
  | 'transactions'
  | 'activity'
  | 'settings';
