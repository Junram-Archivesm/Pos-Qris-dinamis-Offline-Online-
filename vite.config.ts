import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const previewHost = process.env.PREVIEW_HOST;

export default defineConfig({
  plugins: [react()],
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
