import { defineConfig } from 'vite';
import { fabdemServerPlugin } from './server/fabdem-server.js';

export default defineConfig({
  base: '/',
  plugins: [fabdemServerPlugin()],
  server: {
    host: '127.0.0.1',
    strictPort: true
  },
  preview: {
    host: '127.0.0.1',
    strictPort: true
  },
  build: {
    sourcemap: false,
    target: 'es2022'
  }
});
