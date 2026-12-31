import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5198,
    strictPort: false,
    // online play: the relay server (npm run server) runs on 8080
    proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
