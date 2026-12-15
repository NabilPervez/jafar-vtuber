/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

// Four pages: studio (control, runs tracking), output + captions (OBS Browser Sources), bench (budget test).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      input: {
        studio: resolve(root, 'index.html'),
        output: resolve(root, 'output.html'),
        captions: resolve(root, 'captions.html'),
        bench: resolve(root, 'bench.html'),
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
