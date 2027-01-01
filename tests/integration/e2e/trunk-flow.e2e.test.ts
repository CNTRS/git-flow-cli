import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { afterEach, describe, expect, it } from 'bun:test';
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

describe('gfc Trunk-Based E2E', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await removeTempDir(dir);
      }
    }
  });

  async function makeRepo(): Promise<string> {
    const dir = await createTempRepo();
    tempDirs.push(dir);
    return dir;
  }

  it('runs full lifecycle: status -> init -> feature start -> commit -> status -> feature finish', async () => {
    const repo = await makeRepo();

    const initialStatus = await runGfc(repo, ['status', '--json']);
    expect(initialStatus.exitCode).toBe(0);
    expect(initialStatus.stderr).toBe('');
    expect(initialStatus.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'STATUS',
      initialized: false,
      strategy: null,
      currentBranch: 'main',
      workType: null,
      isDirty: false,
      pendingFlow: null,
      staleFlow: false,
    });

    const init = await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    expect(init.exitCode).toBe(0);
    expect(init.stderr).toBe('');
    expect(init.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'INIT',
      configPath: '.gfc.json',
      strategy: 'trunk',
    });

    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add gfc config']);

    const start = await runGfc(repo, [
      'feature',
      'start',
      'auth-jwt',
      '--json',
    ]);
    expect(start.exitCode).toBe(0);
    expect(start.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'FEATURE_START',
      strategy: 'trunk',
      baseBranch: 'main',
      currentBranch: 'feature/auth-jwt',
    });

    await writeAndCommit(
      repo,
      'auth.ts',
      'export const auth = true;\n',
      'Add auth',
    );

    const featureStatus = await runGfc(repo, ['--json', 'status']);
    expect(featureStatus.exitCode).toBe(0);
    expect(featureStatus.json).toMatchObject({
      initialized: true,
      strategy: 'trunk',
      currentBranch: 'feature/auth-jwt',
      workType: 'feature',
      isDirty: false,
      pendingFlow: null,
      staleFlow: false,
      recommendedAction: 'gfc feature finish --json',
    });

    const finish = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/auth-jwt',
    });

    expect(await runGit(repo, ['branch', '--show-current'])).toBe('main');
    const branches = await runGit(repo, [
      'branch',
      '--list',
      'feature/auth-jwt',
    ]);
    expect(branches).toBe('');

    const parents = await runGit(repo, [
      'rev-list',
      '--parents',
      '-n',
      '1',
      'HEAD',
    ]);
    expect(parents.split(' ')).toHaveLength(3);
  });

  it('keeps local branch when --keep is passed', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    await runGfc(repo, ['feature', 'start', 'keep-me', '--json']);
    await writeAndCommit(repo, 'keep.txt', 'keep\n', 'Keep commit');

    const finish = await runGfc(repo, [
      'feature',
      'finish',
      '--keep',
      '--json',
    ]);
    expect(finish.exitCode).toBe(0);
    expect(finish.json.deletedBranch).toBeUndefined();
    expect(
      await runGit(repo, ['branch', '--list', 'feature/keep-me']),
    ).toContain('feature/keep-me');
  });

  it('supports hotfix start and finish lifecycle', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    const start = await runGfc(repo, ['hotfix', 'start', '1.0.1', '--json']);
    expect(start.exitCode).toBe(0);
    expect(start.json).toMatchObject({
      action: 'HOTFIX_START',
      currentBranch: 'hotfix/1.0.1',
    });

    await writeAndCommit(repo, 'fix.txt', 'fixed\n', 'Hotfix');

    const finish = await runGfc(repo, ['hotfix', 'finish', '--json']);
    expect(finish.exitCode).toBe(0);
    expect(finish.json).toMatchObject({
      action: 'HOTFIX_FINISH',
      currentBranch: 'main',
      deletedBranch: 'hotfix/1.0.1',
    });
  });

  it('returns structured JSON errors for invalid operations', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    const missingArg = await runGfc(repo, ['feature', 'start', '--json']);
    expect(missingArg.exitCode).toBe(1);
    expect(missingArg.stderr).toBe('');
    expect(missingArg.json).toMatchObject({
      status: 'ERROR',
      exitCode: 1,
      errorCode: 'MISSING_REQUIRED_ARGUMENT',
    });

    const releaseStart = await runGfc(repo, [
      'release',
      'start',
      '1.0.0',
      '--json',
    ]);
    expect(releaseStart.exitCode).toBe(1);
    expect(releaseStart.json).toMatchObject({
      status: 'ERROR',
      exitCode: 1,
      errorCode: 'UNSUPPORTED_WORK_TYPE',
    });

    await runGfc(repo, ['feature', 'start', 'auth', '--json']);
    const mismatch = await runGfc(repo, ['hotfix', 'finish', '--json']);
    expect(mismatch.exitCode).toBe(1);
    expect(mismatch.json).toMatchObject({
      status: 'ERROR',
      exitCode: 1,
      errorCode: 'BRANCH_TYPE_MISMATCH',
      recommendedAction: 'gfc feature finish --json',
    });

    await writeFile(path.join(repo, 'file.txt'), 'dirty\n', 'utf8');
    const dirty = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(dirty.exitCode).toBe(1);
    expect(dirty.json).toMatchObject({
      status: 'ERROR',
      exitCode: 1,
      errorCode: 'DIRTY_WORKING_TREE',
    });
  });

  it('handles merge conflict, rejects unresolved continue, and completes after resolution', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    await runGfc(repo, ['feature', 'start', 'conflict', '--json']);
    await writeAndCommit(repo, 'file.txt', 'feature version\n', 'Feature edit');

    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main version\n', 'Main edit');
    await runGit(repo, ['checkout', 'feature/conflict']);

    const finish = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(finish.exitCode).toBe(2);
    expect(finish.stderr).toBe('');
    expect(finish.json).toMatchObject({
      status: 'CONFLICT',
      exitCode: 2,
      action: 'FEATURE_FINISH',
      pendingStateFile: '.git/gfc-state',
      conflictedFiles: ['file.txt'],
      completedSteps: [],
      remainingSteps: ['MERGE:main', 'DELETE_LOCAL_BRANCH:feature/conflict'],
      recommendedAction: 'gfc continue --json',
    });

    const prematureContinue = await runGfc(repo, ['continue', '--json']);
    expect(prematureContinue.exitCode).toBe(2);
    expect(prematureContinue.json).toMatchObject({
      status: 'CONFLICT',
      exitCode: 2,
      conflictedFiles: ['file.txt'],
    });

    await writeFile(path.join(repo, 'file.txt'), 'resolved\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);

    const resumed = await runGfc(repo, ['continue', '--json']);
    expect(resumed.exitCode).toBe(0);
    expect(resumed.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'FEATURE_FINISH',
      currentBranch: 'main',
      deletedBranch: 'feature/conflict',
    });

    const status = await runGfc(repo, ['status', '--json']);
    expect(status.json.pendingFlow).toBeNull();
    expect(status.json.staleFlow).toBe(false);
  });

  it('reconciles manual git commit and finishes remaining steps with continue', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    await runGfc(repo, ['feature', 'start', 'manual-commit', '--json']);
    await writeAndCommit(repo, 'file.txt', 'feature edit\n', 'Feature edit');
    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main edit\n', 'Main edit');
    await runGit(repo, ['checkout', 'feature/manual-commit']);

    const conflict = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(conflict.exitCode).toBe(2);

    await writeFile(path.join(repo, 'file.txt'), 'manual resolution\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);
    await runGit(repo, ['commit', '--no-edit']);

    const status = await runGfc(repo, ['status', '--json']);
    expect(status.json.staleFlow).toBe(false);
    expect(status.json.recommendedAction).toBe('gfc continue --json');

    const resumed = await runGfc(repo, ['continue', '--json']);
    expect(resumed.exitCode).toBe(0);
    expect(resumed.json).toMatchObject({
      status: 'SUCCESS',
      currentBranch: 'main',
      deletedBranch: 'feature/manual-commit',
    });
  });

  it('rolls back completely with abort on conflict', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    await runGfc(repo, ['feature', 'start', 'abort-me', '--json']);
    await writeAndCommit(repo, 'file.txt', 'feature edit\n', 'Feature edit');
    await runGit(repo, ['checkout', 'main']);
    const mainShaBefore = await writeAndCommit(
      repo,
      'file.txt',
      'main edit\n',
      'Main edit',
    );
    await runGit(repo, ['checkout', 'feature/abort-me']);

    const conflict = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(conflict.exitCode).toBe(2);

    const aborted = await runGfc(repo, ['abort', '--json']);
    expect(aborted.exitCode).toBe(0);
    expect(aborted.json).toMatchObject({
      status: 'SUCCESS',
      exitCode: 0,
      action: 'ABORT',
      abortedAction: 'FEATURE_FINISH',
      currentBranch: 'feature/abort-me',
      restoredBranches: ['main'],
    });

    expect(await runGit(repo, ['branch', '--show-current'])).toBe(
      'feature/abort-me',
    );
    expect(await runGit(repo, ['rev-parse', 'main'])).toBe(mainShaBefore);

    const status = await runGfc(repo, ['status', '--json']);
    expect(status.json.pendingFlow).toBeNull();
    expect(status.json.staleFlow).toBe(false);
  });

  it('detects stale flow after manual git merge --abort and cleans up with abort', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    await runGfc(repo, ['feature', 'start', 'stale', '--json']);
    await writeAndCommit(repo, 'file.txt', 'feature edit\n', 'Feature edit');
    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main edit\n', 'Main edit');
    await runGit(repo, ['checkout', 'feature/stale']);

    const conflict = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(conflict.exitCode).toBe(2);

    await runGit(repo, ['merge', '--abort']);

    const status = await runGfc(repo, ['status', '--json']);
    expect(status.exitCode).toBe(0);
    expect(status.json.staleFlow).toBe(true);
    expect(status.json.recommendedAction).toBe('gfc abort --json');

    const cont = await runGfc(repo, ['continue', '--json']);
    expect(cont.exitCode).toBe(1);
    expect(cont.json).toMatchObject({
      status: 'ERROR',
      exitCode: 1,
      errorCode: 'STALE_FLOW_STATE',
      recommendedAction: 'gfc abort --json',
    });

    const aborted = await runGfc(repo, ['abort', '--json']);
    expect(aborted.exitCode).toBe(0);
    expect(aborted.json.action).toBe('ABORT');
  });

  it('squashes single-commit, synced multi-commit, and init --squash default with --no-squash override', async () => {
    const repo = await makeRepo();
    const init = await runGfc(repo, [
      'init',
      '--strategy',
      'trunk',
      '--squash',
      '--json',
    ]);
    expect(init.exitCode).toBe(0);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add trunk squash config']);

    // 1. Single-commit branch + gfc sync -> preserves original single commit message linearly (1 parent)
    await runGfc(repo, ['feature', 'start', 'single', '--json']);
    await writeAndCommit(
      repo,
      'single.ts',
      'export const single = 1;\n',
      'feat(single): clean single commit\n\nBody preserved',
    );
    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'upstream.txt', 'up\n', 'chore: upstream');
    await runGit(repo, ['checkout', 'feature/single']);

    const synced = await runGfc(repo, ['sync', '--json']);
    expect(synced.exitCode).toBe(0);

    const mainCountBefore = Number(
      await runGit(repo, ['rev-list', '--count', 'main']),
    );
    const finishSingle = await runGfc(repo, ['feature', 'finish', '--json']);
    expect(finishSingle.exitCode).toBe(0);
    expect(finishSingle.json.message).toContain('Squashed and merged');
    expect(await runGit(repo, ['branch', '--list', 'feature/single'])).toBe('');
    expect(Number(await runGit(repo, ['rev-list', '--count', 'main']))).toBe(
      mainCountBefore + 1,
    );
    const singleParents = await runGit(repo, [
      'rev-list',
      '--parents',
      '-n',
      '1',
      'HEAD',
    ]);
    expect(singleParents.split(' ')).toHaveLength(2);
    expect(await runGit(repo, ['log', '-1', '--format=%B', 'main'])).toBe(
      'feat(single): clean single commit\n\nBody preserved',
    );

    // 2. Multi-commit branch with explicit -m message
    await runGfc(repo, ['feature', 'start', 'multi', '--json']);
    await writeAndCommit(repo, 'm1.txt', '1\n', 'wip 1');
    await writeAndCommit(repo, 'm2.txt', '2\n', 'wip 2');
    const finishMulti = await runGfc(repo, [
      'feature',
      'finish',
      '-m',
      'feat(multi): collapsed feature',
      '--json',
    ]);
    expect(finishMulti.exitCode).toBe(0);
    expect(await runGit(repo, ['log', '-1', '--format=%B', 'main'])).toBe(
      'feat(multi): collapsed feature',
    );

    // 3. Override squashOnFinish: true with --no-squash -> creates 2-parent merge commit
    await runGfc(repo, ['feature', 'start', 'preserve-history', '--json']);
    await writeAndCommit(repo, 'p1.txt', '1\n', 'feat: atomic 1');
    const finishMerge = await runGfc(repo, [
      'feature',
      'finish',
      '--no-squash',
      '--json',
    ]);
    expect(finishMerge.exitCode).toBe(0);
    expect(finishMerge.json.message).toContain(
      "Merged 'feature/preserve-history'",
    );
    const mergeParents = await runGit(repo, [
      'rev-list',
      '--parents',
      '-n',
      '1',
      'HEAD',
    ]);
    expect(mergeParents.split(' ')).toHaveLength(3);
  });

  it('recovers from squash conflicts via continue (preserving -m), abort, and blocks data loss after manual git reset HEAD', async () => {
    const repo = await makeRepo();
    await runGfc(repo, ['init', '--strategy', 'trunk', '--json']);
    await runGit(repo, ['add', '.gfc.json']);
    await runGit(repo, ['commit', '-m', 'Add config']);

    // 1. Conflict with --squash -m -> status (not stale) -> resolve -> continue preserves -m
    await runGfc(repo, ['feature', 'start', 'sq-conflict', '--json']);
    await writeAndCommit(repo, 'file.txt', 'feature side\n', 'wip 1');
    await writeAndCommit(repo, 'extra.txt', 'extra\n', 'wip 2');

    await runGit(repo, ['checkout', 'main']);
    await writeAndCommit(repo, 'file.txt', 'main side\n', 'Main edit');
    await runGit(repo, ['checkout', 'feature/sq-conflict']);

    const conflict = await runGfc(repo, [
      'feature',
      'finish',
      '--squash',
      '-m',
      'feat: squashed after conflict',
      '--json',
    ]);
    expect(conflict.exitCode).toBe(2);
    expect(conflict.json).toMatchObject({
      status: 'CONFLICT',
      remainingSteps: [
        'SQUASH:main',
        'DELETE_LOCAL_BRANCH:feature/sq-conflict',
      ],
    });

    const activeStatus = await runGfc(repo, ['status', '--json']);
    expect(activeStatus.json.staleFlow).toBe(false);
    expect(activeStatus.json.recommendedAction).toBe('gfc continue --json');

    await writeFile(path.join(repo, 'file.txt'), 'resolved squash\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);

    const continued = await runGfc(repo, ['continue', '--json']);
    expect(continued.exitCode).toBe(0);
    expect(await runGit(repo, ['log', '-1', '--format=%B', 'main'])).toBe(
      'feat: squashed after conflict',
    );
    expect(
      await runGit(repo, ['branch', '--list', 'feature/sq-conflict']),
    ).toBe('');

    // 2. Manual `git reset HEAD && git checkout -- .` leaving orphan SQUASH_MSG -> STALE_FLOW_STATE protects branch!
    await runGfc(repo, ['feature', 'start', 'sq-reset-guard', '--json']);
    await writeAndCommit(repo, 'file.txt', 'guard feature\n', 'guard commit');
    await runGit(repo, ['checkout', 'main']);
    const mainShaBefore = await writeAndCommit(
      repo,
      'file.txt',
      'guard main\n',
      'guard main commit',
    );
    await runGit(repo, ['checkout', 'feature/sq-reset-guard']);

    const guardConflict = await runGfc(repo, [
      'feature',
      'finish',
      '--squash',
      '--json',
    ]);
    expect(guardConflict.exitCode).toBe(2);

    // User manually clears index & working tree without `git reset --merge`, leaving .git/SQUASH_MSG behind
    await runGit(repo, ['reset', 'HEAD', 'file.txt']);
    await runGit(repo, ['checkout', '--', 'file.txt']);

    const staleStatus = await runGfc(repo, ['status', '--json']);
    expect(staleStatus.json.staleFlow).toBe(true);
    expect(staleStatus.json.recommendedAction).toBe('gfc abort --json');

    const blockedContinue = await runGfc(repo, ['continue', '--json']);
    expect(blockedContinue.exitCode).toBe(1);
    expect(blockedContinue.json.errorCode).toBe('STALE_FLOW_STATE');
    // Branch MUST still exist (no accidental git branch -D!)
    expect(
      await runGit(repo, ['branch', '--list', 'feature/sq-reset-guard']),
    ).toContain('feature/sq-reset-guard');

    const aborted = await runGfc(repo, ['abort', '--json']);
    expect(aborted.exitCode).toBe(0);
    expect(await runGit(repo, ['rev-parse', 'main'])).toBe(mainShaBefore);
    expect(await runGit(repo, ['branch', '--show-current'])).toBe(
      'feature/sq-reset-guard',
    );
  });
});
