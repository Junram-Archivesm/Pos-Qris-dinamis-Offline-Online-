import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { setupAutoUpdate } from './lib/pwaUpdate';
import './styles.css';

try {
  const storedTheme = localStorage.getItem('kasir.theme.v1');
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme =
    storedTheme === 'dark' || (!storedTheme && prefersDark) ? 'dark' : 'light';
} catch {
  /* ignore storage errors */
}

// Muat ulang sekali saat service worker baru aktif, agar bundel terbaru dipakai.
setupAutoUpdate();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
