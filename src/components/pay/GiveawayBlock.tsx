import type { StoreSettings } from '../../types';
import { DEFAULT_GIVEAWAY_MESSAGE, shortGiveawayUrl } from '../../lib/giveaway';
import { Icon } from '../Icons';

/** Blok giveaway pelanggan setia di layar pembayaran. */
export function GiveawayBlock({
  settings,
  on,
  onToggle,
}: {
  settings: StoreSettings;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <div className={`giveaway-block ${on ? 'on' : ''}`}>
      <div className="giveaway-head">
        <span className="giveaway-title">
          🎁 Giveaway pelanggan setia <em>(opsional)</em>
        </span>
        <button
          type="button"
          className={`giveaway-switch ${on ? 'on' : ''}`}
          onClick={onToggle}
          aria-pressed={on}
        >
          <span className="giveaway-knob" />
          {on ? 'Disertakan' : 'Tanpa giveaway'}
        </button>
      </div>
      <p className="giveaway-message">{settings.giveawayMessage.trim() || DEFAULT_GIVEAWAY_MESSAGE}</p>
      <div className="giveaway-url">
        <Icon name="share" size={13} /> {shortGiveawayUrl(settings.giveawayUrl)}
      </div>
      <div className="giveaway-hint">
        {on
          ? 'Tautan hadiah akan dicetak pada struk transaksi ini.'
          : 'Struk transaksi ini tidak memuat tautan hadiah.'}
      </div>
    </div>
  );
}
