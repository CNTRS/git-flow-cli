import { chmod, mkdir, realpath, writeFile } from 'node:fs/promises';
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

  it('checks commit ancestry accurately across local and remote-tracking refs', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    await git.createAndCheckoutBranch('feature/ancestry', 'main');
    expect(await git.isAncestor('main', 'feature/ancestry')).toBe(true);
    expect(await git.isAncestor('feature/ancestry', 'main')).toBe(true);

    await writeAndCommit(repo, 'feature.txt', 'v1\n', 'Feature commit');
    expect(await git.isAncestor('main', 'feature/ancestry')).toBe(true);
    expect(await git.isAncestor('feature/ancestry', 'main')).toBe(false);

    await git.checkout('main');
    await writeAndCommit(repo, 'main.txt', 'v1\n', 'Main commit');
    expect(await git.isAncestor('main', 'feature/ancestry')).toBe(false);
    expect(await git.isAncestor('feature/ancestry', 'main')).toBe(false);

    await expect(git.isAncestor('-bad', 'main')).rejects.toMatchObject({
      code: 'INVALID_BRANCH_NAME',
    });
    await expect(git.isAncestor('missing-ref', 'main')).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
    });
  });

  it('fetches remotes and fast-forwards non-checked-out branches without switching HEAD', async () => {
    const bareRemote = await makeDir();
    await runGit(bareRemote, ['init', '--bare', '-b', 'main']);

    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    expect(await git.remoteExists('origin')).toBe(false);
    expect(await git.remoteExists('-bad')).toBe(false);

    await runGit(repo, ['remote', 'add', 'origin', bareRemote]);
    expect(await git.remoteExists('origin')).toBe(true);
    await runGit(repo, ['push', '-u', 'origin', 'main']);

    // Clone a peer repo to push upstream commits to origin/main and origin/feature/team
    const peerDir = await makeDir();
    const peerRepo = path.join(peerDir, 'peer');
    await runGit(peerDir, ['clone', bareRemote, peerRepo]);
    await runGit(peerRepo, ['config', 'user.name', 'Peer User']);
    await runGit(peerRepo, ['config', 'user.email', 'peer@example.com']);

    await git.createAndCheckoutBranch('feature/team', 'main');
    await runGit(repo, ['push', '-u', 'origin', 'feature/team']);

    // Peer advances both main and feature/team on origin
    const remoteMainSha = await writeAndCommit(
      peerRepo,
      'upstream.txt',
      'from peer main\n',
      'Upstream main update',
    );
    await runGit(peerRepo, ['push', 'origin', 'main']);

    await runGit(peerRepo, ['fetch', 'origin']);
    await runGit(peerRepo, ['checkout', 'feature/team']);
    const remoteFeatureSha = await writeAndCommit(
      peerRepo,
      'peer-feature.txt',
      'from peer feature\n',
      'Upstream feature update',
    );
    await runGit(peerRepo, ['push', 'origin', 'feature/team']);

    // While staying on feature/team in local repo, pull main without checkout
    expect(await git.getCurrentBranch()).toBe('feature/team');
    await git.pullBranchWithoutCheckout('origin', 'main');
    expect(await git.getCurrentBranch()).toBe('feature/team');
    expect(await git.getBranchCommit('main')).toBe(remoteMainSha);

    // Fetch origin and inspect remote-tracking branches
    await git.fetchRemote('origin');
    expect(await git.remoteBranchExists('origin', 'feature/team')).toBe(true);
    expect(await git.remoteBranchExists('origin', 'feature/local-only')).toBe(
      false,
    );
    expect(await git.isAncestor('origin/feature/team', 'feature/team')).toBe(
      false,
    );

    const mergeRemote = await git.mergeNoFf('origin/feature/team');
    expect(mergeRemote).toEqual({ status: 'MERGED' });
    expect(await git.isAncestor('origin/feature/team', 'feature/team')).toBe(
      true,
    );
    expect(await runGit(repo, ['rev-parse', 'origin/feature/team'])).toBe(
      remoteFeatureSha,
    );

    // Diverge local main and remote main to ensure non-fast-forward is safely rejected
    await git.checkout('main');
    await writeAndCommit(repo, 'local-main.txt', 'local only\n', 'Local main');
    await git.checkout('feature/team');

    await runGit(peerRepo, ['checkout', 'main']);
    await writeAndCommit(
      peerRepo,
      'remote-main-2.txt',
      'remote diverged\n',
      'Diverged remote main',
    );
    await runGit(peerRepo, ['push', 'origin', 'main']);

    await expect(
      git.pullBranchWithoutCheckout('origin', 'main'),
    ).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
    });
    expect(await git.getCurrentBranch()).toBe('feature/team');
  });

  it('collects non-merge commit messages in chronological order ignoring sync merges', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    await git.createAndCheckoutBranch('feature/commits', 'main');
    await writeAndCommit(
      repo,
      'a.txt',
      '1\n',
      'feat(a): first step\n\nDetailed body line 1\nDetailed body line 2',
    );

    // Advance main and merge main into feature/commits (simulating gfc sync)
    await git.checkout('main');
    await writeAndCommit(repo, 'main.txt', 'upstream\n', 'chore: upstream');
    await git.checkout('feature/commits');
    await git.mergeNoFf('main');

    await writeAndCommit(repo, 'b.txt', '2\n', 'test(a): cover edge case');

    const commits = await git.getBranchCommitMessages(
      'main',
      'feature/commits',
    );
    expect(commits).toEqual([
      {
        subject: 'feat(a): first step',
        body: 'Detailed body line 1\nDetailed body line 2',
      },
      {
        subject: 'test(a): cover edge case',
        body: '',
      },
    ]);
  });

  it('performs clean mergeSquash collapsing multiple commits into one single-parent commit', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);
    const baseCount = Number(
      await runGit(repo, ['rev-list', '--count', 'main']),
    );

    await git.createAndCheckoutBranch('feature/squash-clean', 'main');
    await writeAndCommit(repo, 'one.txt', '1\n', 'wip 1');
    await writeAndCommit(repo, 'two.txt', '2\n', 'wip 2');
    await git.checkout('main');

    const result = await git.mergeSquash(
      'feature/squash-clean',
      'feat: add one and two',
    );
    expect(result).toEqual({ status: 'MERGED' });
    expect(await git.isSquashMergeInProgress()).toBe(false);
    expect(await git.isMergeInProgress()).toBe(false);
    expect(await git.hasStagedChanges()).toBe(false);
    expect(await git.isWorkingTreeClean()).toBe(true);

    const newCount = Number(
      await runGit(repo, ['rev-list', '--count', 'main']),
    );
    expect(newCount).toBe(baseCount + 1);
    expect(await runGit(repo, ['log', '-1', '--format=%B', 'main'])).toBe(
      'feat: add one and two',
    );
  });

  it('handles zero-commit and commit+revert branches cleanly in mergeSquash without leaving SQUASH_MSG', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);
    const initialSha = await git.getBranchCommit('main');

    // 1. Branch with 0 commits ahead of main
    await git.createAndCheckoutBranch('feature/empty', 'main');
    await git.checkout('main');
    expect(await git.mergeSquash('feature/empty', 'feat: empty')).toEqual({
      status: 'MERGED',
    });
    expect(await git.isSquashMergeInProgress()).toBe(false);
    expect(await git.getBranchCommit('main')).toBe(initialSha);

    // 2. Branch with commit + revert resulting in empty net diff
    await git.createAndCheckoutBranch('feature/revert', 'main');
    await writeAndCommit(repo, 'file.txt', 'changed\n', 'temp edit');
    await writeAndCommit(repo, 'file.txt', 'initial\n', 'revert edit');
    await git.checkout('main');

    expect(await git.mergeSquash('feature/revert', 'feat: reverted')).toEqual({
      status: 'MERGED',
    });
    expect(await git.isSquashMergeInProgress()).toBe(false);
    expect(await git.hasStagedChanges()).toBe(false);
    expect(await git.isWorkingTreeClean()).toBe(true);
  });

  it('rolls back staged index and SQUASH_MSG via reset --merge when a Git commit hook rejects mergeSquash', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    await git.createAndCheckoutBranch('feature/hook-fail', 'main');
    await writeAndCommit(repo, 'hook.txt', 'payload\n', 'wip');
    await git.checkout('main');

    const hookPath = path.join(repo, '.git', 'hooks', 'commit-msg');
    await writeFile(
      hookPath,
      '#!/usr/bin/env sh\necho "commitlint rejected message" >&2\nexit 1\n',
      'utf8',
    );
    await chmod(hookPath, 0o755);

    await expect(
      git.mergeSquash('feature/hook-fail', 'bad message'),
    ).rejects.toMatchObject({
      code: 'GIT_COMMAND_FAILED',
    });

    expect(await git.isSquashMergeInProgress()).toBe(false);
    expect(await git.hasStagedChanges()).toBe(false);
    expect(await git.isWorkingTreeClean()).toBe(true);
  });

  it('detects squash conflicts (including inside git worktree), aborts with reset --merge, and commits resolved squash', async () => {
    const repo = await makeRepo();
    const git = new GitAdapter(repo);

    await git.createAndCheckoutBranch('feature/squash-conflict', 'main');
    await writeAndCommit(repo, 'file.txt', 'feature side\n', 'feature edit');
    await git.checkout('main');
    await writeAndCommit(repo, 'file.txt', 'main side\n', 'main edit');

    const attempt1 = await git.mergeSquash(
      'feature/squash-conflict',
      'feat: resolve conflict',
    );
    expect(attempt1).toEqual({
      status: 'CONFLICT',
      conflictedFiles: ['file.txt'],
    });
    expect(await git.isSquashMergeInProgress()).toBe(true);
    expect(await git.isMergeInProgress()).toBe(false);

    // Abort via git reset --merge clears conflict and SQUASH_MSG
    await git.abortSquashMerge();
    expect(await git.isSquashMergeInProgress()).toBe(false);
    expect(await git.getConflictedFiles()).toEqual([]);
    expect(await git.isWorkingTreeClean()).toBe(true);

    // Verify worktree isolation for SQUASH_MSG detection too
    const wtParent = await makeDir();
    const wtDir = path.join(wtParent, 'wt-squash');
    await runGit(repo, [
      'worktree',
      'add',
      '-b',
      'hotfix/wt-target',
      wtDir,
      'main',
    ]);
    try {
      const wtGit = new GitAdapter(wtDir);
      const wtConflict = await wtGit.mergeSquash(
        'feature/squash-conflict',
        'fix: wt squash',
      );
      expect(wtConflict.status).toBe('CONFLICT');
      expect(await wtGit.isSquashMergeInProgress()).toBe(true);
      expect(await git.isSquashMergeInProgress()).toBe(false);

      await writeFile(path.join(wtDir, 'file.txt'), 'resolved wt\n', 'utf8');
      await runGit(wtDir, ['add', 'file.txt']);
      expect(await wtGit.hasStagedChanges()).toBe(true);

      await wtGit.commitSquashMerge('fix: wt squash committed');
      expect(await wtGit.isSquashMergeInProgress()).toBe(false);
      expect(await wtGit.isWorkingTreeClean()).toBe(true);
      expect(await runGit(wtDir, ['log', '-1', '--format=%B'])).toBe(
        'fix: wt squash committed',
      );
    } finally {
      await runGit(repo, ['worktree', 'remove', '--force', wtDir]);
    }
  });
});
