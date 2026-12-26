import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createTempRepo,
  removeTempDir,
  runGit,
  writeAndCommit,
} from '../infrastructure/git-test-helper.js';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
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

describe('gfc Oneflow E2E', { timeout: 25_000 }, () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await removeTempDir(dir);
      }
    }
  });

  async function makeOneflowRepo(): Promise<string> {
    const repo = await createTempRepo();
    tempDirs.push(repo);
    const init = await runGfc(repo, [
      'init',
      '--strategy',
      'oneflow',
      '--json',
    ]);
    expect(init.exitCode).toBe(0);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add oneflow config']);
    return repo;
  }

  it('merges feature into main without creating a tag', async () => {
    const repo = await makeOneflowRepo();

    const start = await runGfc(repo, ['feature', 'start', 'docs', '--json']);
    expect(start.exitCode).toBe(0);
    expect(start.json).toMatchObject({
      action: 'FEATURE_START',
      strategy: 'oneflow',
      baseBranch: 'main',
      currentBranch: 'feature/docs',
    });

    await writeAndCommit(repo, 'docs.md', '# Docs\n', 'Add docs');

    const finish = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/docs',
    });
    expect(finish.json.createdTag).toBeUndefined();
    expect(await runGit(repo, ['tag', '--list'])).toBe('');
  });

  it('merges release into main and creates version tag', async () => {
    const repo = await makeOneflowRepo();

    await runGfc(repo, ['release', 'start', '1.0.0', '--json']);
    await writeAndCommit(repo, 'version.txt', '1.0.0\n', 'Bump version');

    const finish = await runGfc(repo, ['release', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      action: 'RELEASE_FINISH',
      currentBranch: 'main',
      createdTag: 'v1.0.0',
      deletedBranch: 'release/1.0.0',
    });
    expect(await runGit(repo, ['tag', '--list', 'v1.0.0'])).toBe('v1.0.0');
  });

  it('handles hotfix conflict with continue (creates tag) and abort (restores main without tag)', async () => {
    const repo = await makeOneflowRepo();

    // Case 1: conflict -> resolve -> continue
    await runGfc(repo, ['hotfix', 'start', '1.0.1', '--json']);
    await writeAndCommit(repo, 'file.txt', 'hotfix 1.0.1\n', 'Hotfix edit');

    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main edit\n', 'Main edit');
    await runGit(repo, ['checkout', 'hotfix/1.0.1']);

    const conflict = await runGfc(repo, ['hotfix', 'finish', '--json']);
    expect(conflict.exitCode).toBe(2);
    expect(conflict.json).toMatchObject({
      status: 'CONFLICT',
      action: 'HOTFIX_FINISH',
      completedSteps: [],
      remainingSteps: [
        'MERGE:main',
        'CREATE_TAG:v1.0.1',
        'DELETE_LOCAL_BRANCH:hotfix/1.0.1',
      ],
    });

    await writeFile(path.join(repo, 'file.txt'), 'resolved 1.0.1\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);

    const resumed = await runGfc(repo, ['continue', '--json']);
    expect(resumed.exitCode).toBe(0);
    expect(resumed.json).toMatchObject({
      action: 'HOTFIX_FINISH',
      currentBranch: 'main',
      createdTag: 'v1.0.1',
      deletedBranch: 'hotfix/1.0.1',
    });
    expect(await runGit(repo, ['tag', '--list', 'v1.0.1'])).toBe('v1.0.1');

    // Case 2: conflict -> abort
    const mainShaBeforeAbort = await runGit(repo, ['rev-parse', 'main']);
    await runGfc(repo, ['hotfix', 'start', '1.0.2', '--json']);
    await writeAndCommit(repo, 'file.txt', 'hotfix 1.0.2\n', 'Hotfix 2 edit');

    await runGit(repo, ['checkout', 'main']);
    const mainUpdatedSha = await writeAndCommit(
      repo,
      'file.txt',
      'main updated\n',
      'Main updated',
    );
    expect(mainUpdatedSha).not.toBe(mainShaBeforeAbort);
    await runGit(repo, ['checkout', 'hotfix/1.0.2']);

    const secondConflict = await runGfc(repo, ['hotfix', 'finish', '--json']);
    expect(secondConflict.exitCode).toBe(2);

    const aborted = await runGfc(repo, ['abort', '--json']);
    expect(aborted.exitCode).toBe(0);
    expect(aborted.json).toMatchObject({
      action: 'ABORT',
      abortedAction: 'HOTFIX_FINISH',
      currentBranch: 'hotfix/1.0.2',
      restoredBranches: ['main'],
    });
    expect(aborted.json.removedTag).toBeUndefined();
    expect(await runGit(repo, ['rev-parse', 'main'])).toBe(mainUpdatedSha);
    expect(await runGit(repo, ['tag', '--list', 'v1.0.2'])).toBe('');
  });
});
