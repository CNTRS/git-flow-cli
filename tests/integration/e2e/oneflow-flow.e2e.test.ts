import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'bun:test';
import {
  createTempDir,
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

describe('gfc Oneflow E2E', () => {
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

  it('supports release and hotfix finish --squash tagging the linear squashed commit and zero-commit releases', async () => {
    const repo = await makeOneflowRepo();

    // 1. Multi-commit release squashed into 1 linear commit tagged v1.1.0
    await runGfc(repo, ['release', 'start', '1.1.0', '--json']);
    await writeAndCommit(repo, 'version.txt', '1.1.0\n', 'chore: bump version');
    await writeAndCommit(
      repo,
      'CHANGELOG.md',
      '## 1.1.0\n',
      'docs: update changelog',
    );

    const mainCountBefore = Number(
      await runGit(repo, ['rev-list', '--count', 'main']),
    );
    const releaseFinish = await runGfc(repo, [
      'release',
      'finish',
      '--squash',
      '-m',
      'chore(release): prepare v1.1.0',
      '--json',
    ]);
    expect(releaseFinish.exitCode).toBe(0);
    expect(releaseFinish.json).toMatchObject({
      action: 'RELEASE_FINISH',
      currentBranch: 'main',
      createdTag: 'v1.1.0',
      deletedBranch: 'release/1.1.0',
    });
    expect(Number(await runGit(repo, ['rev-list', '--count', 'main']))).toBe(
      mainCountBefore + 1,
    );
    const mainSha = await runGit(repo, ['rev-parse', 'main']);
    const tagSha = await runGit(repo, ['rev-parse', 'v1.1.0']);
    expect(tagSha).toBe(mainSha);
    expect(await runGit(repo, ['log', '-1', '--format=%B', 'main'])).toBe(
      'chore(release): prepare v1.1.0',
    );

    // 2. Zero-commit release branch (tag-only release) with --squash
    await runGfc(repo, ['release', 'start', '1.1.1', '--json']);
    const zeroCommitRelease = await runGfc(repo, [
      'release',
      'finish',
      '--squash',
      '--json',
    ]);
    expect(zeroCommitRelease.exitCode).toBe(0);
    expect(zeroCommitRelease.json.createdTag).toBe('v1.1.1');
    expect(await runGit(repo, ['rev-parse', 'v1.1.1'])).toBe(mainSha);
  });

  it('deletes local feature branch even when upstream tracking ref is behind local commits', async () => {
    const repo = await makeOneflowRepo();
    const remoteDir = await createTempDir('gfc-bare-');
    tempDirs.push(remoteDir);
    await runGit(remoteDir, ['init', '--bare']);
    await runGit(repo, ['remote', 'add', 'origin', remoteDir]);
    await runGit(repo, ['push', '-u', 'origin', 'main']);

    await runGfc(repo, ['feature', 'start', 'stale-upstream', '--json']);
    await writeAndCommit(repo, 'a.txt', 'first\n', 'First feature commit');
    await runGit(repo, ['push', '-u', 'origin', 'feature/stale-upstream']);
    const secondSha = await writeAndCommit(
      repo,
      'b.txt',
      'second\n',
      'Second local commit without push',
    );

    const finish = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      status: 'SUCCESS',
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/stale-upstream',
    });
    expect(
      await runGit(repo, ['branch', '--list', 'feature/stale-upstream']),
    ).toBe('');
    expect(
      await runGit(repo, [
        'show-ref',
        'refs/remotes/origin/feature/stale-upstream',
      ]),
    ).toContain('refs/remotes/origin/feature/stale-upstream');
    await runGit(repo, ['merge-base', '--is-ancestor', secondSha, 'main']);
  });

  it('fails pre-flight when release tag already exists without mutating main or leaving gfc-state', async () => {
    const repo = await makeOneflowRepo();
    const mainShaBefore = await runGit(repo, ['rev-parse', 'main']);
    await runGit(repo, ['tag', 'v1.0.0']);

    await runGfc(repo, ['release', 'start', '1.0.0', '--json']);
    await writeAndCommit(repo, 'version.txt', '1.0.0\n', 'Bump version');

    const finish = await runGfc(repo, ['release', 'finish', '--json']);
    expect(finish.exitCode).toBe(1);
    expect(finish.json).toMatchObject({
      status: 'ERROR',
      exitCode: 1,
      errorCode: 'GIT_COMMAND_FAILED',
    });
    expect(finish.json.message).toContain('v1.0.0');
    expect(await runGit(repo, ['rev-parse', 'main'])).toBe(mainShaBefore);
    expect(await runGit(repo, ['branch', '--show-current'])).toBe(
      'release/1.0.0',
    );

    const status = await runGfc(repo, ['status', '--json']);
    expect(status.json.pendingFlow).toBeNull();
  });
});
