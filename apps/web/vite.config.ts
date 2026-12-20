import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: {
    open: false,
    watch: { usePolling: true, interval: 500 },
    proxy: {
      '/api': 'http://localhost:8090',
      '/mcp': 'http://localhost:8090',
      '/.well-known': 'http://localhost:8090',
    },
  },
});
