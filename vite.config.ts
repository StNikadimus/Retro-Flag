import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built game works from Capacitor's local file server.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: true, port: 5173 },
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as never);
