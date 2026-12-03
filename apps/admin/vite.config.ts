import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API serves the built console at /admin, so all asset URLs use that base.
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/health': 'http://localhost:3000',
      '/v1': 'http://localhost:3000',
    },
  },
});
