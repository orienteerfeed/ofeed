import react from '@vitejs/plugin-react-swc';
import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],

  test: {
    globals: true,
    environment: 'jsdom',
    passWithNoTests: true,
    setupFiles: './tests/setup.ts',
    // jsdom flows through portalled pickers and dialogs take ~0.5 s locally
    // but several seconds on shared CI runners, so the 5 s default flakes.
    testTimeout: 15_000,

    // Test files OUTSIDE src
    include: [
      'tests/**/*.{test,spec}.{js,ts,tsx}',
      '**/__tests__/**/*.{js,ts,tsx}',
    ],
    exclude: [
      'src/**', // Explicitly exclude src
      'node_modules/**',
      'dist/**',
    ],

    coverage: {
      reporter: ['text', 'html', 'lcov'],
      // Measure every source file, not only those a test happens to import.
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/routeTree.gen.ts',
        'src/generated/**',
        'src/i18n/pending/**',
        'src/**/*.d.ts',
        'src/main.tsx',
        'src/vite-env.d.ts',
        'tests/**',
        '**/*.config.*',
      ],
    },
  },

  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@/test-utils': resolve(__dirname, './tests/utils'),
    },
  },
});
