import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * Penangkap error render global. Tanpa ini, satu kesalahan tampilan membuat
 * seluruh aplikasi menjadi layar putih; dengan ini kasir mendapat pesan dan
 * tombol muat ulang tanpa kehilangan data di localStorage.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Kesalahan tampilan aplikasi:', error, info);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const message = this.state.error.message || 'Kesalahan tidak diketahui';
    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: '#f8fafc',
          color: '#0f172a',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 520,
            padding: 24,
            borderRadius: 16,
            border: '1px solid #fecaca',
            background: '#ffffff',
            boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>Terjadi kesalahan tampilan</div>
          <p style={{ margin: '0 0 14px', lineHeight: 1.55, fontSize: 14 }}>
            Data toko tetap tersimpan di perangkat ini. Muat ulang aplikasi untuk melanjutkan. Bila kesalahan
            muncul lagi, buka halaman lain atau kirim pesan di bawah ke pengembang.
          </p>
          <pre
            style={{
              margin: '0 0 16px',
              padding: 12,
              borderRadius: 10,
              background: '#f1f5f9',
              fontSize: 12,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {message}
          </pre>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                border: 0,
                borderRadius: 10,
                padding: '10px 16px',
                background: '#0f172a',
                color: '#ffffff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Muat ulang
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.hash = '';
                window.location.reload();
              }}
              style={{
                border: '1px solid #cbd5e1',
                borderRadius: 10,
                padding: '10px 16px',
                background: '#ffffff',
                color: '#0f172a',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Kembali ke Kasir
            </button>
          </div>
        </div>
      </div>
    );
  }
}
