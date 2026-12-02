import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    setupFiles: ['./tests/setup.js'],
    testTimeout: 15000,
    hookTimeout: 30000,
  },
});
