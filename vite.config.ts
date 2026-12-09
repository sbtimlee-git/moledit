import { defineConfig } from 'vitest/config';

// Relative base so the build works at any path (e.g. GitHub Pages /moledit/).
export default defineConfig({
  base: './',
  test: {
    // RDKit's WASM takes a moment to start in the first test of each file.
    testTimeout: 20000,
  },
});
