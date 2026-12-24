import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/packages/workflow',
  test: {
    name: 'workflow',
    watch: false,
    globals: true,
    environment: 'node',
    // The command line tests start many processes, and CI machines are slower.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
    },
  },
}));
