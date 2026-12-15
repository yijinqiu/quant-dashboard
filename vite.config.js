import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
  server: { port: 5189, strictPort: true, proxy: { '/api': 'http://127.0.0.1:5188' } },
  build: { outDir: process.env.BUILD_DIR || 'dist', chunkSizeWarningLimit: 1100 },
});
