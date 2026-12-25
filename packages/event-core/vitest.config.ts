import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// The official IOF XML 3.0 schema kept in the repository (datastandard-v3
// master). Read here because the package itself has no Node types; tests get
// it through `inject('iofXsd')`.
const iofXsd = readFileSync(
  fileURLToPath(new URL('../../docs/agent-context/IOF.xsd', import.meta.url)),
  'utf8'
);

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    provide: { iofXsd },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      reporter: ['text'],
      // The readout protocol must stay covered, the CRC completely (its only
      // missed branches are fallbacks for indexes that always exist).
      thresholds: {
        'src/sportident/**': { statements: 90, branches: 80, functions: 90, lines: 90 },
        'src/sportident/crc.ts': { statements: 100, functions: 100, lines: 100 },
      },
    },
  },
});
