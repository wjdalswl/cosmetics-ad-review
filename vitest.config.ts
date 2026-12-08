import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [cloudflareTest({
    wrangler: { configPath: './wrangler.jsonc' },
    miniflare: { bindings: { UPLOAD_API_KEY: 'synthetic-test-key-at-least-32-characters' } },
  })],
  test: { include: ['tests/**/*.test.ts'] },
});
