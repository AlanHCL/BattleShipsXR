import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // The Rust server owns the game socket during development.
    proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } },
  },
});
