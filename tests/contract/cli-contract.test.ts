import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'bun:test';
import pkg from '../../package.json' with { type: 'json' };
import {
  ConflictResponseSchema,
  ErrorResponseSchema,
  FinishSuccessResponseSchema,
  InitResponseSchema,
  StartWorkResponseSchema,
  StatusResponseSchema,
  SyncSuccessResponseSchema,
} from '../../src/application/responses.js';
import { ERROR_CODES } from '../../src/domain/errors.js';
import {
  createTempRepo,
  removeTempDir,
  runGit,
  writeAndCommit,
} from '../integration/infrastructure/git-test-helper.js';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const cliPath = path.resolve(repoRoot, 'dist/cli.js');

async function runGfc(cwd: string, args: string[]) {
  const result = await execa('node', [cliPath, ...args], {
    cwd,
    reject: false,
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    json: result.stdout.trim() ? JSON.parse(result.stdout) : null,
  };
}

describe('CLI agentic contract & anti-drift', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await removeTempDir(dir);
      }
    }
  });

  it('emits complete API specification via --describe with Zod JSON Schemas', async () => {
    const result = await runGfc(repoRoot, ['--describe']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');

    const spec = result.json;
    expect(spec.tool).toBe('gfc');
    expect(spec.version).toBe(pkg.version);
    expect(spec.globalFlags.map((flag: { name: string }) => flag.name)).toEqual(
      ['json', 'yes', 'describe'],
    );
    expect(spec.errorCodes).toEqual([...ERROR_CODES]);
    expect(spec.commands).toHaveLength(11);

    const initCommand = spec.commands.find(
      (cmd: { name: string }) => cmd.name === 'init',
    );
    expect(
      initCommand.flags.map((flag: { name: string }) => flag.name),
    ).toContain('squash');

    for (const finishName of [
      'feature finish',
      'hotfix finish',
      'release finish',
    ]) {
      const finishCmd = spec.commands.find(
        (cmd: { name: string }) => cmd.name === finishName,
      );
      expect(
        finishCmd.flags.map((flag: { name: string }) => flag.name),
      ).toEqual(['keep', 'squash', 'no-squash', 'message']);
    }

    for (const command of spec.commands) {
      expect(command.exitCodes['0'].schema.type).toBe('object');
      expect(command.exitCodes['0'].schema.properties).toBeTypeOf('object');
      expect(command.exitCodes['1'].schema.type).toBe('object');
      expect(command.exitCodes['1'].schema.properties).toBeTypeOf('object');

      if (command.name.endsWith('start')) {
        expect(command.exitCodes['2']).toBeUndefined();
      }
      if (
        command.name.endsWith('finish') ||
        command.name === 'continue' ||
        command.name === 'sync'
      ) {
        expect(command.exitCodes['2'].status).toBe('CONFLICT');
        expect(command.exitCodes['2'].schema.type).toBe('object');
      }
    }
  });

  it('keeps AI.md and skills/gfc docs aligned with --describe and ERROR_CODES', async () => {
    const describeResult = await runGfc(repoRoot, ['--describe']);
    const commandNames: string[] = describeResult.json.commands.map(
      (cmd: { name: string }) => cmd.name,
    );

    const [aiMd, skillMd, commandsMd] = await Promise.all([
      readFile(path.join(repoRoot, 'AI.md'), 'utf8'),
      readFile(path.join(repoRoot, 'skills/gfc/SKILL.md'), 'utf8'),
      readFile(
        path.join(repoRoot, 'skills/gfc/references/COMMANDS.md'),
        'utf8',
      ),
    ]);

    // AI.md must be plain Markdown without YAML frontmatter
    expect(aiMd.startsWith('---')).toBe(false);

    // SKILL.md must start with Agent Skills YAML frontmatter
    expect(skillMd.startsWith('---\n')).toBe(true);
    expect(skillMd).toContain('name: gfc');
    expect(skillMd).toContain('description:');
    expect(skillMd).toContain('references/COMMANDS.md');

    // Every command and errorCode must appear in AI.md and COMMANDS.md
    for (const name of commandNames) {
      expect(aiMd).toContain(name);
      expect(commandsMd).toContain(name);
    }
    for (const code of ERROR_CODES) {
      expect(aiMd).toContain(code);
      expect(commandsMd).toContain(code);
    }
  });

  it('keeps website reference docs aligned with --describe and isolated from npm package', async () => {
    const describeResult = await runGfc(repoRoot, ['--describe']);
    const commandNames: string[] = describeResult.json.commands.map(
      (cmd: { name: string }) => cmd.name,
    );

    const [webCommandsDoc, webErrorsDoc, installScript] = await Promise.all([
      readFile(
        path.join(
          repoRoot,
          'website/src/content/docs/docs/reference/commands.mdx',
        ),
        'utf8',
      ),
      readFile(
        path.join(
          repoRoot,
          'website/src/content/docs/docs/reference/error-codes.mdx',
        ),
        'utf8',
      ),
      readFile(path.join(repoRoot, 'website/public/install.sh'), 'utf8'),
    ]);

    for (const name of commandNames) {
      expect(webCommandsDoc).toContain(`gfc ${name}`);
    }
    for (const code of ERROR_CODES) {
      expect(webErrorsDoc).toContain(code);
    }

    expect(installScript.startsWith('#!/usr/bin/env sh')).toBe(true);
    expect(pkg.files).not.toContain('website');
  });

  it('validates all live agentic responses against the Zod schemas', async () => {
    const repo = await createTempRepo();
    tempDirs.push(repo);

    // 1. Discover API
    const describeRes = await runGfc(repo, ['--describe']);
    expect(describeRes.exitCode).toBe(0);
    expect(describeRes.stderr).toBe('');

    // 2. Check status (uninitialized)
    const statusRes = await runGfc(repo, ['status', '--json']);
    expect(statusRes.exitCode).toBe(0);
    expect(StatusResponseSchema.parse(statusRes.json).initialized).toBe(false);

    // 3. Init trunk strategy
    const initRes = await runGfc(repo, [
      'init',
      '--strategy',
      'trunk',
      '--json',
    ]);
    expect(initRes.exitCode).toBe(0);
    expect(InitResponseSchema.parse(initRes.json).strategy).toBe('trunk');
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    // 4. Clean feature lifecycle (including sync)
    const start1 = await runGfc(repo, ['feature', 'start', 'alpha', '--json']);
    expect(start1.exitCode).toBe(0);
    expect(StartWorkResponseSchema.parse(start1.json).currentBranch).toBe(
      'feature/alpha',
    );
    await writeAndCommit(repo, 'alpha.txt', 'alpha\n', 'Add alpha');

    const sync1 = await runGfc(repo, ['sync', '--json']);
    expect(sync1.exitCode).toBe(0);
    expect(SyncSuccessResponseSchema.parse(sync1.json).upToDate).toBe(true);

    const finish1 = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(finish1.exitCode).toBe(0);
    expect(FinishSuccessResponseSchema.parse(finish1.json).deletedBranch).toBe(
      'feature/alpha',
    );

    // 5. Conflicting feature lifecycle -> resolve -> continue
    const start2 = await runGfc(repo, ['feature', 'start', 'beta', '--json']);
    expect(start2.exitCode).toBe(0);
    StartWorkResponseSchema.parse(start2.json);
    await writeAndCommit(repo, 'file.txt', 'beta\n', 'Beta edit');
    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main\n', 'Main edit');
    await runGit(repo, ['checkout', 'feature/beta']);

    const conflictRes = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(conflictRes.exitCode).toBe(2);
    expect(
      ConflictResponseSchema.parse(conflictRes.json).conflictedFiles,
    ).toEqual(['file.txt']);

    await writeFile(path.join(repo, 'file.txt'), 'resolved\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);

    const contRes = await runGfc(repo, ['continue', '--json']);
    expect(contRes.exitCode).toBe(0);
    expect(FinishSuccessResponseSchema.parse(contRes.json).currentBranch).toBe(
      'main',
    );

    // 6. Error response schema check (abort with no flow)
    const errRes = await runGfc(repo, ['abort', '--json']);
    expect(errRes.exitCode).toBe(1);
    expect(ErrorResponseSchema.parse(errRes.json).errorCode).toBe(
      'NO_FLOW_IN_PROGRESS',
    );
  });
});
