import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-output/playwright',
  timeout: 60_000,
  projects: [{ name: 'cli', use: {} }],
});
