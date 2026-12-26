import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/ui/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  fixedExtension: false,
  clean: true,
  sourcemap: true,
  banner: {
    js: '#!/usr/bin/env node',
  },
});
