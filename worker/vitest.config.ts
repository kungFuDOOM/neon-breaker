import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // `cloudflare:workers` only exists inside workerd; tests use a tiny stand-in so lobby.ts / match.ts / index.ts can be imported.
  resolve: { alias: { 'cloudflare:workers': fileURLToPath(new URL('./test/cf-workers-stub.ts', import.meta.url)) } },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
