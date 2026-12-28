/**
 * Beranda: grid semua menu yang tersedia. Tiap kartu berisi penjelasan singkat
 * dan tombol suara untuk membacakannya. Klik kartu membuka halaman terkait.
 */
import { useStore } from '../state/store';
import { DEFAULT_QRIS_LOGO } from '../lib/qrRender';
import { announce } from '../lib/voice';
import { Icon, type IconName } from '../components/Icons';

export type HomeMenuItem = {
  key: string;
  label: string;
  description: string;
  icon: IconName;
  /** Menu alat yang membuka modal, bukan halaman. */
  tool?: 'voucher' | 'stamp';
};

export function HomePage({
  items,
  onNavigate,
  onOpenTool,
}: {
  items: HomeMenuItem[];
  onNavigate: (key: string) => void;
  onOpenTool: (tool: 'voucher' | 'stamp') => void;
}) {
  const { settings } = useStore();
  const logoSrc = settings.qrisLogo || DEFAULT_QRIS_LOGO;
  const storeName = settings.name?.trim() || 'Toko Anda';

  function select(item: HomeMenuItem) {
    if (item.tool) onOpenTool(item.tool);
    else onNavigate(item.key);
  }

  return (
    <div className="page-stack home-page">
      <section className="home-hero">
        <div className="home-hero-main">
          <span className="home-hero-logo">
            <img src={logoSrc} alt="" />
          </span>
          <div>
            <span className="home-eyebrow">Beranda • {storeName}</span>
            <h1>Pilih menu yang ingin dibuka</h1>
            <p>
              Setiap kartu berisi penjelasan singkat. Tekan tombol suara di kartu untuk membacakan
              penjelasannya, lalu klik kartunya untuk membuka menu.
            </p>
          </div>
        </div>
      </section>

      <section className="home-grid" aria-label="Grid menu Beranda">
        {items.map((item) => (
          <article className="home-card" key={item.key}>
            <button
              type="button"
              className="home-card-main"
              onClick={() => select(item)}
              aria-label={`Buka ${item.label}`}
            >
              <span className="home-card-icon" aria-hidden="true">
                <Icon name={item.icon} size={20} />
              </span>
              <span className="home-card-copy">
                <strong>{item.label}</strong>
                <span>{item.description}</span>
              </span>
              <span className="home-card-go" aria-hidden="true">
                <Icon name="arrowRight" size={15} />
              </span>
            </button>
            <button
              type="button"
              className="home-card-speak"
              onClick={() => announce(`${item.label}. ${item.description}`, { force: true })}
              aria-label={`Bacakan penjelasan ${item.label}`}
              title="Bacakan penjelasan"
            >
              <Icon name="megaphone" size={14} />
            </button>
          </article>
        ))}
      </section>
    </div>
  );
}
