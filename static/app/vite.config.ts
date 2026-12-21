import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Custom UI is served from a sub-path, so every asset URL must be relative.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
});
