import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { qrOptionsFromSettings, renderQrDataUrl } from '../lib/qrRender';

export function QrImage({
  value,
  size = 260,
  className,
}: {
  value: string;
  size?: number;
  className?: string;
}) {
  const { settings } = useStore();
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSrc('');
    setError('');
    renderQrDataUrl(value, Math.max(size * 2, 320), qrOptionsFromSettings(settings))
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setError('Gagal membuat QR code.');
      });
    return () => {
      cancelled = true;
    };
  }, [value, size, settings]);

  if (error) {
    return (
      <div className="qr-placeholder" style={{ width: size, height: size }}>
        {error}
      </div>
    );
  }
  if (!src) {
    return <div className="qr-placeholder" style={{ width: size, height: size }} />;
  }
  return <img src={src} alt="QR code pembayaran" width={size} height={size} className={className} />;
}
