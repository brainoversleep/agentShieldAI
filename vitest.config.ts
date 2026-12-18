import { defineConfig } from 'vitest/config';

// Unit tests + evaluation run in Node; e2e tests run under Playwright.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['tests/**/*.test.ts', 'eval/**/*.test.ts'],
    environment: 'node',
  },
});
