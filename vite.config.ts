import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const previewHost = process.env.PREVIEW_HOST;

export default defineConfig({
  plugins: [
    react(),
    // PWA: aplikasi bisa dibuka & dipakai tanpa internet setelah sekali dimuat.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        id: './',
        name: 'Kasir Pro Gen Z — Point of Sale',
        short_name: 'Kasir Pro',
        description:
          'Kasir offline-first: transaksi, stok, stempel, laporan, dan mirror pelanggan tetap jalan tanpa internet.',
        lang: 'id',
        dir: 'ltr',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0b1220',
        theme_color: '#0b1220',
        categories: ['business', 'productivity'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Runtime ONNX (14 MB) sengaja tidak di-precache: sudah dibuang dari build.
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        // Ikon sudah ditambahkan otomatis dari manifest; cukup Apple touch saja di sini.
        globIgnores: ['**/ort/**', 'icons/**'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Versi baru langsung aktif dan mengambil alih tab yang terbuka;
        // src/lib/pwaUpdate.ts memuat ulang halaman sekali setelah itu.
        skipWaiting: true,
        clientsClaim: true,
        // Handler klik notifikasi & pesan push ditambahkan ke service worker.
        importScripts: ['sw-push.js'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 24, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: Number(process.env.PORT ?? 3000),
    strictPort: false,
    allowedHosts: previewHost ? [previewHost, 'localhost', '127.0.0.1'] : ['localhost', '127.0.0.1'],
    // Mode multi-perangkat: API server lokal (server.mjs) diproksi agar satu origin.
    proxy: {
      '/api': {
        target: process.env.LAN_API ?? 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: Number(process.env.PORT ?? 4173),
  },
});
