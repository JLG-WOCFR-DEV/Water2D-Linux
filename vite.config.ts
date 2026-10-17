import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 8000 },
  build: { target: 'es2022', copyPublicDir: false },
});
