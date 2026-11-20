import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works under the GitHub Pages project path (/bonkers/).
  base: './',
  build: {
    target: 'es2022',
    // rapier3d-compat inlines its WASM as base64, so the main chunk is ~5 MB (~1.8 MB gzipped).
    chunkSizeWarningLimit: 6000,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
