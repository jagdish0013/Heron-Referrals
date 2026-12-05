import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
    hookTimeout: 30000,
    testTimeout: 30000,
    fileParallelism: false,
  },
});
