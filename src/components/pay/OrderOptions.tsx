import type { OrderType } from '../../types';
import { plainNumber } from '../../lib/format';
import { ORDER_TYPE_LABEL } from '../../lib/orders';
import { MarketplaceFeeFields } from './MarketplaceFeeFields';
import type { MarketplaceFeeState } from './useMarketplaceFee';

/** Blok jenis pesanan: makan di tempat, bawa pulang, atau online. */
export function OrderOptions({
  orderType,
  tableNo,
  queueNo,
  resi,
  shippingLink,
  schedule,
  shipping,
  onOrderType,
  onTableNo,
  onQueueNo,
  onResi,
  onShippingLink,
  onSchedule,
  onShipping,
  onChange,
  locked,
  autoQueue,
  marketplaceFee,
}: {
  orderType: OrderType;
  tableNo: string;
  queueNo: string;
  resi: string;
  shippingLink: string;
  schedule: string;
  shipping: string;
  onOrderType: (next: OrderType) => void;
  onTableNo: (value: string) => void;
  onQueueNo: (value: string) => void;
  onResi: (value: string) => void;
  onShippingLink: (value: string) => void;
  onSchedule: (value: string) => void;
  onShipping: (value: string) => void;
  onChange: () => void;
  /** Semua item digital: jenis pesanan dikunci ke Online. */
  locked?: boolean;
  /** Switch auto no antrean: nomor antrean dibuat otomatis untuk semua pesanan. */
  autoQueue?: boolean;
  /** State marketplace + biaya platform untuk pesanan online. */
  marketplaceFee: MarketplaceFeeState;
}) {
  return (
    <div className="order-block">
      <div className="order-head">
        <span>Jenis pesanan</span>
        <strong>{ORDER_TYPE_LABEL[orderType]}</strong>
      </div>
      <div className="pay-tabs order-tabs">
        {(
          [
            ['dine-in', 'Makan di tempat'],
            ['take-away', 'Bawa pulang'],
            ['online', 'Online'],
          ] as [OrderType, string][]
        ).map(([type, label]) => (
          <button
            key={type}
            type="button"
            className={orderType === type ? 'active' : ''}
            disabled={locked}
            onClick={() => {
              onOrderType(type);
              onChange();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {orderType === 'dine-in' ? (
        <>
          <label className="field">
            <span>
              Nomor meja <em>(opsional)</em>
            </span>
            <input
              value={tableNo}
              onChange={(event) => onTableNo(event.target.value)}
              placeholder="12 / A3"
              maxLength={12}
            />
          </label>
          {autoQueue && (
            <label className="field">
              <span>
                Nomor antrean <em>(otomatis)</em>
              </span>
              <input
                value={queueNo}
                onChange={(event) => onQueueNo(event.target.value)}
                placeholder="A-001"
                className="mono"
                maxLength={12}
              />
            </label>
          )}
        </>
      ) : (
        <div className="order-grid">
          <label className="field">
            <span>
              Nomor antrean {autoQueue ? <em>(otomatis)</em> : <em>(opsional)</em>}
            </span>
            <input
              value={queueNo}
              onChange={(event) => onQueueNo(event.target.value)}
              placeholder="A-001"
              className="mono"
              maxLength={12}
            />
          </label>
          {orderType === 'online' && (
            <>
              <label className="field">
                <span>
                  Nomor resi <em>(opsional)</em>
                </span>
                <input
                  value={resi}
                  onChange={(event) => onResi(event.target.value)}
                  placeholder="JP1234567890"
                  className="mono"
                  maxLength={32}
                />
              </label>
              <label className="field">
                <span>
                  Link pengiriman <em>(opsional)</em>
                </span>
                <input
                  type="text"
                  inputMode="url"
                  value={shippingLink}
                  onChange={(event) => onShippingLink(event.target.value)}
                  placeholder="https://..."
                  maxLength={300}
                />
              </label>
              <label className="field">
                <span>
                  Jadwal antar <em>(opsional)</em>
                </span>
                <input
                  type="datetime-local"
                  value={schedule}
                  onChange={(event) => onSchedule(event.target.value)}
                />
              </label>
              <label className="field">
                <span>
                  Ongkir <em>(opsional)</em>
                </span>
                <div className="cash-input compact">
                  <span className="cash-prefix">Rp</span>
                  <input
                    inputMode="numeric"
                    value={shipping ? plainNumber(Number(shipping)) : ''}
                    onChange={(event) => onShipping(event.target.value.replace(/\D/g, '').slice(0, 7))}
                    placeholder="0"
                  />
                </div>
              </label>
            </>
          )}
        </div>
      )}
      {orderType === 'online' && <MarketplaceFeeFields fee={marketplaceFee} />}
      <div className="field-note">
        {locked
          ? 'Semua item pesanan adalah produk digital — jenis pesanan otomatis Online.'
          : autoQueue
            ? 'Nomor antrean terisi otomatis untuk setiap pesanan. Panggilan antrean tersedia dari halaman Pesanan saat pesanan siap.'
          : orderType === 'dine-in'
          ? 'Nomor meja ikut tercetak di struk agar pelayan mudah mengantar pesanan.'
          : orderType === 'take-away'
            ? 'Panggilan antrean dilakukan saat pesanan siap — statusnya diatur dari layar dapur.'
            : 'Pesanan online tampil di dapur lengkap dengan nomor antrean, resi, link pengiriman, dan jadwal antar.'}
      </div>
    </div>
  );
}
