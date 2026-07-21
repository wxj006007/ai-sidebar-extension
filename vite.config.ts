import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, 'src/sidepanel/index.html'),
        'service-worker': resolve(__dirname, 'src/background/service-worker.ts'),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'service-worker') return 'background/service-worker.js';
          return 'assets/[name]-[hash].js';
        },
        // Move sidepanel/index.html to root level
        assetFileNames: (assetInfo) => {
          if (assetInfo.name === 'index.html') return 'sidepanel/index.html';
          return 'assets/[name]-[hash].[ext]';
        },
      },
    },
    outDir: 'dist',
    emptyDirOnBuild: true,
  },
  publicDir: 'public',
});
