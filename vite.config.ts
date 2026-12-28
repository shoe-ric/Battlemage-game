import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // works at any path, including /Battlemage-game/ on Pages
  build: { chunkSizeWarningLimit: 2000 }, // Phaser is one large chunk
});
