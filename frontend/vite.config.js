import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API_TARGET = process.env.API_TARGET || 'http://127.0.0.1:5180';

export default defineConfig({
  plugins: [react()],
  server: {
    // 绑双栈：localhost(::1) 与 127.0.0.1 都能访问，避免某些工具连不上
    host: '::',
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
