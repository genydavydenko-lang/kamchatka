import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS === 'true' ? '/kamchatka/' : '/',
  build: {
    sourcemap: true,
    target: 'es2022'
  }
});
