import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// `npm run test:fixtures`: runs keyboard detection on the pictures in fixtures/keyboards.
// Kept apart from `npm test` because real photos can be slow to search.
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  test: { include: ['fixtures/**/*.fixture.ts'], testTimeout: 120_000 },
});
