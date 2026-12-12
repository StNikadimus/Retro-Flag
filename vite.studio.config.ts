import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { studioApi } from './studio/server/api.ts';

/**
 * RETRO FLAG STUDIO: the internal art/asset editor. Separate from the game:
 * its own entry (studio/index.html), its own port, never part of `npm run build`.
 * Run with `npm run studio`. The server only listens on this computer.
 */
export default defineConfig({
  root: 'studio',
  base: './',
  plugins: [react(), studioApi()],
  server: { host: 'localhost', port: 5174, strictPort: true },
  build: { outDir: '../dist-studio', emptyOutDir: true },
});
