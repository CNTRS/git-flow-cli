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

describe('gfc Gitflow E2E', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await removeTempDir(dir);
      }
    }
  });

  async function makeGitflowRepo(): Promise<string> {
    const repo = await createTempRepo();
    tempDirs.push(repo);
    const init = await runGfc(repo, [
      'init',
      '--strategy',
      'gitflow',
      '--json',
    ]);
    expect(init.exitCode).toBe(0);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add gitflow config']);
    await runGit(repo, ['branch', 'develop']);
    return repo;
  }

  it('branches feature from develop and finishes into develop', async () => {
    const repo = await makeGitflowRepo();

    const start = await runGfc(repo, ['feature', 'start', 'search', '--json']);
    expect(start.exitCode).toBe(0);
    expect(start.json).toMatchObject({
      action: 'FEATURE_START',
      strategy: 'gitflow',
      baseBranch: 'develop',
      currentBranch: 'feature/search',
    });

    await writeAndCommit(repo, 'search.ts', 'export {};\n', 'Add search');

    const finish = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      action: 'FEATURE_FINISH',
      currentBranch: 'develop',
      deletedBranch: 'feature/search',
    });
    expect(await runGit(repo, ['branch', '--show-current'])).toBe('develop');
    expect(await runGit(repo, ['branch', '--list', 'feature/search'])).toBe('');
  });

  it('runs release start and finish with tag on main and back-merge into develop', async () => {
    const repo = await makeGitflowRepo();

    const start = await runGfc(repo, ['release', 'start', '1.0.0', '--json']);
    expect(start.exitCode).toBe(0);
    expect(start.json).toMatchObject({
      action: 'RELEASE_START',
      baseBranch: 'develop',
      currentBranch: 'release/1.0.0',
    });

    await writeAndCommit(repo, 'CHANGELOG.md', '1.0.0\n', 'Release 1.0.0');

    const finish = await runGfc(repo, ['release', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      action: 'RELEASE_FINISH',
      currentBranch: 'develop',
      createdTag: 'v1.0.0',
      deletedBranch: 'release/1.0.0',
    });

    const mainSha = await runGit(repo, ['rev-parse', 'main']);
    const tagSha = await runGit(repo, ['rev-parse', 'v1.0.0']);
    expect(tagSha).toBe(mainSha);
    expect(await runGit(repo, ['branch', '--list', 'release/1.0.0'])).toBe('');
  });

  it('runs hotfix start from main and keeps branch with --keep', async () => {
    const repo = await makeGitflowRepo();

    const start = await runGfc(repo, ['hotfix', 'start', '1.0.1', '--json']);
    expect(start.exitCode).toBe(0);
    expect(start.json).toMatchObject({
      action: 'HOTFIX_START',
      baseBranch: 'main',
      currentBranch: 'hotfix/1.0.1',
    });

    await writeAndCommit(repo, 'patch.txt', 'fix\n', 'Hotfix 1.0.1');

    const finish = await runGfc(repo, ['hotfix', 'finish', '--keep', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      action: 'HOTFIX_FINISH',
      currentBranch: 'develop',
      createdTag: 'v1.0.1',
    });
    expect(finish.json.deletedBranch).toBeUndefined();
    expect(await runGit(repo, ['tag', '--list', 'v1.0.1'])).toBe('v1.0.1');
    expect(await runGit(repo, ['branch', '--list', 'hotfix/1.0.1'])).toContain(
      'hotfix/1.0.1',
    );
  });

  it('handles conflict in 1st merge (main) and resumes through tag + develop merge', async () => {
    const repo = await makeGitflowRepo();

    await runGfc(repo, ['hotfix', 'start', '1.1.0', '--json']);
    await writeAndCommit(repo, 'file.txt', 'hotfix line\n', 'Hotfix edit');

    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main line\n', 'Main edit');
    await runGit(repo, ['checkout', 'hotfix/1.1.0']);

    const conflict = await runGfc(repo, ['hotfix', 'finish', '--json']);
    expect(conflict.exitCode).toBe(2);
    expect(conflict.json).toMatchObject({
      status: 'CONFLICT',
      exitCode: 2,
      action: 'HOTFIX_FINISH',
      conflictedFiles: ['file.txt'],
      completedSteps: [],
      remainingSteps: [
        'MERGE:main',
        'CREATE_TAG:v1.1.0',
        'MERGE:develop',
        'DELETE_LOCAL_BRANCH:hotfix/1.1.0',
      ],
    });

    await writeFile(path.join(repo, 'file.txt'), 'resolved main\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);

    const resumed = await runGfc(repo, ['continue', '--json']);
    expect(resumed.exitCode).toBe(0);
    expect(resumed.json).toMatchObject({
      status: 'SUCCESS',
      action: 'HOTFIX_FINISH',
      currentBranch: 'develop',
      createdTag: 'v1.1.0',
      deletedBranch: 'hotfix/1.1.0',
    });
    expect(await runGit(repo, ['tag', '--list', 'v1.1.0'])).toBe('v1.1.0');
  });

  it('handles conflict in 2nd merge (develop) and completes with continue preserving tag', async () => {
    const repo = await makeGitflowRepo();

    await runGfc(repo, ['release', 'start', '2.0.0', '--json']);
    await writeAndCommit(repo, 'file.txt', 'release 2.0.0\n', 'Release edit');

    await runGit(repo, ['checkout', 'develop']);
    await writeAndCommit(repo, 'file.txt', 'develop edit\n', 'Develop edit');
    await runGit(repo, ['checkout', 'release/2.0.0']);

    const conflict = await runGfc(repo, ['release', 'finish', '--json']);
    expect(conflict.exitCode).toBe(2);
    expect(conflict.json).toMatchObject({
      status: 'CONFLICT',
      exitCode: 2,
      action: 'RELEASE_FINISH',
      conflictedFiles: ['file.txt'],
      completedSteps: ['MERGE:main', 'CREATE_TAG:v2.0.0'],
      remainingSteps: ['MERGE:develop', 'DELETE_LOCAL_BRANCH:release/2.0.0'],
    });

    await writeFile(path.join(repo, 'file.txt'), 'resolved develop\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);

    const resumed = await runGfc(repo, ['continue', '--json']);
    expect(resumed.exitCode).toBe(0);
    expect(resumed.json).toMatchObject({
      status: 'SUCCESS',
      action: 'RELEASE_FINISH',
      currentBranch: 'develop',
      createdTag: 'v2.0.0',
      deletedBranch: 'release/2.0.0',
    });
    expect(await runGit(repo, ['tag', '--list', 'v2.0.0'])).toBe('v2.0.0');
    expect(await runGit(repo, ['branch', '--list', 'release/2.0.0'])).toBe('');
  });

  it('rolls back main, develop, and created tag completely on abort after 2nd merge conflict', async () => {
    const repo = await makeGitflowRepo();

    const mainShaBefore = await runGit(repo, ['rev-parse', 'main']);

    await runGfc(repo, ['hotfix', 'start', '1.2.1', '--json']);
    await writeAndCommit(repo, 'file.txt', 'hotfix 1.2.1\n', 'Hotfix edit');

    await runGit(repo, ['checkout', 'develop']);
    const developShaBefore = await writeAndCommit(
      repo,
      'file.txt',
      'develop diverged\n',
      'Develop edit',
    );
    await runGit(repo, ['checkout', 'hotfix/1.2.1']);

    const conflict = await runGfc(repo, ['hotfix', 'finish', '--json']);
    expect(conflict.exitCode).toBe(2);
    expect(conflict.json.completedSteps).toEqual([
      'MERGE:main',
      'CREATE_TAG:v1.2.1',
    ]);

    const aborted = await runGfc(repo, ['abort', '--json']);
    expect(aborted.exitCode).toBe(0);
    expect(aborted.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'ABORT',
      abortedAction: 'HOTFIX_FINISH',
      currentBranch: 'hotfix/1.2.1',
      restoredBranches: ['main', 'develop'],
      removedTag: 'v1.2.1',
    });

    expect(await runGit(repo, ['rev-parse', 'main'])).toBe(mainShaBefore);
    expect(await runGit(repo, ['rev-parse', 'develop'])).toBe(developShaBefore);
    expect(await runGit(repo, ['tag', '--list', 'v1.2.1'])).toBe('');
    expect(await runGit(repo, ['branch', '--show-current'])).toBe(
      'hotfix/1.2.1',
    );

    const status = await runGfc(repo, ['status', '--json']);
    expect(status.json.pendingFlow).toBeNull();
    expect(status.json.staleFlow).toBe(false);
  });

  it('squashes features into develop when squashOnFinish is true while keeping --no-ff ancestry for releases/hotfixes and rejecting explicit --squash', async () => {
    const repo = await createTempRepo();
    tempDirs.push(repo);
    const init = await runGfc(repo, [
      'init',
      '--strategy',
      'gitflow',
      '--squash',
      '--json',
    ]);
    expect(init.exitCode).toBe(0);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add gitflow squash config']);
    await runGit(repo, ['branch', 'develop']);

    // 1. Feature branch is squashed linearly into develop by default
    await runGfc(repo, ['feature', 'start', 'checkout', '--json']);
    await writeAndCommit(repo, 'cart.ts', 'export const a = 1;\n', 'wip 1');
    await writeAndCommit(repo, 'pay.ts', 'export const b = 2;\n', 'wip 2');

    const devCountBefore = Number(
      await runGit(repo, ['rev-list', '--count', 'develop']),
    );
    const featFinish = await runGfc(repo, [
      'feature',
      'finish',
      '-m',
      'feat(checkout): add cart and pay',
      '--json',
    ]);
    expect(featFinish.exitCode).toBe(0);
    expect(Number(await runGit(repo, ['rev-list', '--count', 'develop']))).toBe(
      devCountBefore + 1,
    );

    // 2. Release branch rejects explicit --squash, and uses --no-ff automatically without flags preserving merge-base
    await runGfc(repo, ['release', 'start', '1.0.0', '--json']);
    const releaseTipSha = await writeAndCommit(
      repo,
      'version.txt',
      '1.0.0\n',
      'chore: bump 1.0.0',
    );

    const rejectedSquash = await runGfc(repo, [
      'release',
      'finish',
      '--squash',
      '--json',
    ]);
    expect(rejectedSquash.exitCode).toBe(1);
    expect(rejectedSquash.json).toMatchObject({
      errorCode: 'UNSUPPORTED_WORK_TYPE',
      recommendedAction: 'gfc release finish --json',
    });

    const relFinish = await runGfc(repo, ['release', 'finish', '--json']);
    expect(relFinish.exitCode).toBe(0);
    expect(relFinish.json.createdTag).toBe('v1.0.0');

    // Verify both main and develop received 2-parent merge commits advancing merge-base to releaseTipSha
    const mainParents = await runGit(repo, [
      'rev-list',
      '--parents',
      '-n',
      '1',
      'main',
    ]);
    expect(mainParents.split(' ')).toHaveLength(3);
    expect(await runGit(repo, ['merge-base', 'main', 'develop'])).toBe(
      releaseTipSha,
    );
    expect(await runGit(repo, ['log', '--format=%s', 'main'])).toContain(
      'feat(checkout): add cart and pay',
    );
  });

  it('finishes release and deletes local branch even when upstream tracking ref is behind', async () => {
    const repo = await makeGitflowRepo();
    const remoteDir = await createTempDir('gfc-bare-');
    tempDirs.push(remoteDir);
    await runGit(remoteDir, ['init', '--bare']);
    await runGit(repo, ['remote', 'add', 'origin', remoteDir]);
    await runGit(repo, ['push', '-u', 'origin', 'main', 'develop']);

    await runGfc(repo, ['release', 'start', '1.0.0', '--json']);
    await writeAndCommit(repo, 'notes.txt', 'v1.0.0\n', 'Release notes');
    await runGit(repo, ['push', '-u', 'origin', 'release/1.0.0']);
    const tipSha = await writeAndCommit(
      repo,
      'bump.txt',
      '1.0.0\n',
      'Final local bump',
    );

    const finish = await runGfc(repo, ['release', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      status: 'SUCCESS',
      action: 'RELEASE_FINISH',
      currentBranch: 'develop',
      createdTag: 'v1.0.0',
      deletedBranch: 'release/1.0.0',
    });
    expect(await runGit(repo, ['tag', '--list', 'v1.0.0'])).toBe('v1.0.0');
    expect(await runGit(repo, ['branch', '--list', 'release/1.0.0'])).toBe('');
    expect(
      await runGit(repo, ['show-ref', 'refs/remotes/origin/release/1.0.0']),
    ).toContain('refs/remotes/origin/release/1.0.0');
    await runGit(repo, ['merge-base', '--is-ancestor', tipSha, 'main']);
    await runGit(repo, ['merge-base', '--is-ancestor', tipSha, 'develop']);
  });
});
