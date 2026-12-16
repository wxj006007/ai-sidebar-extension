import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, 'src/sidepanel/index.html'),
        options: resolve(__dirname, 'src/options/index.html'),
      },
    },
    outDir: 'dist',
    // 已加载的扩展和打开的侧栏可能仍在访问上一版产物。
    emptyOutDir: false,
  },
  publicDir: 'public',
});
