import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { AppError } from '../../../src/domain/errors.js';
import { GitAdapter } from '../../../src/infrastructure/git/git.adapter.js';
import {
  createTempDir,
  createTempRepo,
  removeTempDir,
  runGit,
  writeAndCommit,
} from './git-test-helper.js';

describe('GitAdapter (integration)', () => {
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

  async function makeDir(): Promise<string> {
    const dir = await createTempDir();
    tempDirs.push(dir);
    return dir;
  }

  it('detects non-git directories and throws NOT_A_GIT_REPO', async () => {
    const dir = await makeDir();
    const git = new GitAdapter(dir);

    expect(await git.isGitRepo()).toBe(false);
    await expect(git.getRepoRoot()).rejects.toMatchObject({
      code: 'NOT_A_GIT_REPO',
      exitCode: 1,
    });
    await expect(git.getGitPath('gfc-state')).rejects.toBeInstanceOf(AppError);
  });

  it('resolves repo root and git paths from subdirectories', async () => {
    const repo = await makeRepo();
    const subDir = path.join(repo, 'src', 'nested');
    await mkdir(subDir, { recursive: true });

    const git = new GitAdapter(subDir);

    expect(await git.isGitRepo()).toBe(true);
    expect(await realpath(await git.getRepoRoot())).toBe(repo);
    expect(await git.getGitPath('gfc-state')).toBe(
      path.join(repo, '.git', 'gfc-state'),
    );
  });

  it('isolates gfc-state paths across git worktrees', async () => {
    const repo = await makeRepo();
    const worktreeParent = await makeDir();
    const worktreeDir = path.join(worktreeParent, 'wt-feature');
    await runGit(repo, ['worktree', 'add', '-b', 'feature/wt', worktreeDir]);

    try {
      const mainGit = new GitAdapter(repo);
      const wtGit = new GitAdapter(worktreeDir);

      const mainStatePath = await mainGit.getGitPath('gfc-state');
      const wtStatePath = await wtGit.getGitPath('gfc-state');

      expect(mainStatePath).toBe(path.join(repo, '.git', 'gfc-state'));
      expect(wtStatePath).not.toBe(mainStatePath);
      expect(path.basename(wtStatePath)).toBe('gfc-state');
    } finally {
      await runGit(repo, ['worktree', 'remove', '--force', worktreeDir]);
    }
  });

  it('validates branch names safely including leading dashes', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    expect(await git.isValidBranchName('feature/auth-jwt')).toBe(true);
    expect(await git.isValidBranchName('')).toBe(false);
    expect(await git.isValidBranchName('-bad')).toBe(false);
    expect(await git.isValidBranchName('--force')).toBe(false);
    expect(await git.isValidBranchName(' feature/space')).toBe(false);
    expect(await git.isValidBranchName('bad..name')).toBe(false);
    expect(await git.isValidBranchName('bad name')).toBe(false);

    await expect(git.checkout('-bad')).rejects.toMatchObject({
      code: 'INVALID_BRANCH_NAME',
    });
  });

  it('creates, inspects, checks out, resets, and deletes branches and tags', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);
    const initialSha = await git.getBranchCommit('main');

    expect(await git.getCurrentBranch()).toBe('main');
    expect(await git.branchExists('main')).toBe(true);
    expect(await git.branchExists('feature/new')).toBe(false);

    await git.createAndCheckoutBranch('feature/new', 'main');
    expect(await git.getCurrentBranch()).toBe('feature/new');
    expect(await git.branchExists('feature/new')).toBe(true);

    const featureSha = await writeAndCommit(
      repo,
      'file.txt',
      'feature change\n',
      'Feature commit',
    );
    expect(await git.getBranchCommit('feature/new')).toBe(featureSha);

    await git.createTag('v1.0.0');
    expect(await git.tagExists('v1.0.0')).toBe(true);
    expect(await git.tagExists('v9.9.9')).toBe(false);

    await git.resetBranchToCommit('feature/new', initialSha);
    expect(await git.getBranchCommit('feature/new')).toBe(initialSha);

    await git.checkout('main');
    await git.resetBranchToCommit('feature/new', featureSha);
    expect(await git.getBranchCommit('feature/new')).toBe(featureSha);

    await git.deleteTag('v1.0.0');
    expect(await git.tagExists('v1.0.0')).toBe(false);

    await git.deleteLocalBranch('feature/new', { force: true });
    expect(await git.branchExists('feature/new')).toBe(false);

    await expect(git.getBranchCommit('missing')).rejects.toMatchObject({
      code: 'BRANCH_NOT_FOUND',
    });
  });

  it('reports working tree cleanliness ignoring untracked files', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    expect(await git.isWorkingTreeClean()).toBe(true);

    await writeFile(path.join(repo, 'untracked.txt'), 'temp\n', 'utf8');
    expect(await git.isWorkingTreeClean()).toBe(true);

    await writeFile(path.join(repo, 'file.txt'), 'modified\n', 'utf8');
    expect(await git.isWorkingTreeClean()).toBe(false);

    await runGit(repo, ['add', 'file.txt']);
    expect(await git.isWorkingTreeClean()).toBe(false);

    await runGit(repo, ['commit', '-m', 'Commit tracked change']);
    expect(await git.isWorkingTreeClean()).toBe(true);
  });

  it('performs clean merge --no-ff', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    await git.createAndCheckoutBranch('feature/clean', 'main');
    await writeAndCommit(repo, 'feature.txt', 'hello\n', 'Add feature file');
    await git.checkout('main');

    const result = await git.mergeNoFf('feature/clean');
    expect(result).toEqual({ status: 'MERGED' });
    expect(await git.isMergeInProgress()).toBe(false);
    expect(await git.getConflictedFiles()).toEqual([]);
  });

  it('detects conflicts, aborts merge cleanly, and supports resolve + commitMerge', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    await git.createAndCheckoutBranch('feature/conflict', 'main');
    await writeAndCommit(repo, 'file.txt', 'feature line\n', 'Feature edit');

    await git.checkout('main');
    await writeAndCommit(repo, 'file.txt', 'main line\n', 'Main edit');

    const firstAttempt = await git.mergeNoFf('feature/conflict');
    expect(firstAttempt).toEqual({
      status: 'CONFLICT',
      conflictedFiles: ['file.txt'],
    });
    expect(await git.isMergeInProgress()).toBe(true);
    expect(await git.getConflictedFiles()).toEqual(['file.txt']);

    await git.abortMerge();
    expect(await git.isMergeInProgress()).toBe(false);
    expect(await git.getConflictedFiles()).toEqual([]);
    expect(await git.isWorkingTreeClean()).toBe(true);

    const secondAttempt = await git.mergeNoFf('feature/conflict');
    expect(secondAttempt.status).toBe('CONFLICT');

    await writeFile(path.join(repo, 'file.txt'), 'resolved line\n', 'utf8');
    await runGit(repo, ['add', 'file.txt']);
    expect(await git.getConflictedFiles()).toEqual([]);

    await git.commitMerge();
    expect(await git.isMergeInProgress()).toBe(false);
    expect(await git.isWorkingTreeClean()).toBe(true);
  });

  it('rejects tag names starting with a dash', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    expect(await git.tagExists('-bad')).toBe(false);
    await expect(git.createTag('-bad')).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
    });
    await expect(git.deleteTag('-bad')).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
    });
  });
});
