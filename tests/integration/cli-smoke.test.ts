import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { describe, expect, it } from 'bun:test';
import pkg from '../../package.json' with { type: 'json' };

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const cliPath = resolve(repoRoot, 'dist/cli.js');

describe('gfc CLI smoke tests', () => {
  it('prints the package version with --version', async () => {
    const result = await execa('node', [cliPath, '--version']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe(pkg.version);
  });

  it('prints help output mentioning gfc with --help', async () => {
    const result = await execa('node', [cliPath, '--help']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('gfc');
  });
});
