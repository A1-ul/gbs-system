import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5201,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5200',
        changeOrigin: true
      }
    }
  },
  preview: {
    port: 5201,
    host: '127.0.0.1'
  },
  build: {
    outDir: 'dist',
    sourcemap: false
  }
});
