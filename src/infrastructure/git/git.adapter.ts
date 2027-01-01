import { access, rm } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import type {
  BranchCommitMessage,
  GitPort,
  MergeResult,
} from '../../application/ports/git.port.js';
import { AppError } from '../../domain/errors.js';

export class GitAdapter implements GitPort {
  constructor(private readonly cwd: string = process.cwd()) {}

  private async runGit(args: string[]) {
    return execa('git', args, { cwd: this.cwd, reject: false });
  }

  private async ensureValidBranchName(branch: string): Promise<void> {
    if (!(await this.isValidBranchName(branch))) {
      throw new AppError(
        'INVALID_BRANCH_NAME',
        `Invalid branch name '${branch}'.`,
      );
    }
  }

  private ensureValidTagName(tagName: string): void {
    if (!tagName || tagName.startsWith('-') || tagName.trim() !== tagName) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        `Invalid tag name '${tagName}'.`,
      );
    }
  }

  private ensureValidRemoteName(remote: string): void {
    if (
      !remote ||
      remote.startsWith('-') ||
      remote.trim() !== remote ||
      /\s/.test(remote)
    ) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        `Invalid remote name '${remote}'.`,
      );
    }
  }

  private formatGitFailure(
    args: string[],
    stderr: string,
    stdout: string,
  ): string {
    const details = (stderr || stdout).trim();
    const command = `git ${args.join(' ')}`;
    return details
      ? `Command '${command}' failed: ${details}`
      : `Command '${command}' failed.`;
  }

  async isGitRepo(): Promise<boolean> {
    const result = await this.runGit(['rev-parse', '--is-inside-work-tree']);
    return result.exitCode === 0 && result.stdout.trim() === 'true';
  }

  async getRepoRoot(): Promise<string> {
    const result = await this.runGit(['rev-parse', '--show-toplevel']);
    if (result.exitCode !== 0) {
      throw new AppError(
        'NOT_A_GIT_REPO',
        'Current directory is not inside a Git repository.',
      );
    }
    return result.stdout.trim();
  }

  async getGitPath(relativePath: string): Promise<string> {
    const result = await this.runGit(['rev-parse', '--git-path', relativePath]);
    if (result.exitCode !== 0) {
      throw new AppError(
        'NOT_A_GIT_REPO',
        'Current directory is not inside a Git repository.',
      );
    }
    return path.resolve(this.cwd, result.stdout.trim());
  }

  async getCurrentBranch(): Promise<string | null> {
    const result = await this.runGit(['branch', '--show-current']);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['branch', '--show-current'],
          result.stderr,
          result.stdout,
        ),
      );
    }
    const branch = result.stdout.trim();
    return branch.length > 0 ? branch : null;
  }

  async isValidBranchName(name: string): Promise<boolean> {
    if (!name || name.startsWith('-') || name.trim() !== name) {
      return false;
    }
    const result = await this.runGit(['check-ref-format', '--branch', name]);
    return result.exitCode === 0;
  }

  async branchExists(branch: string): Promise<boolean> {
    if (!(await this.isValidBranchName(branch))) {
      return false;
    }
    const result = await this.runGit([
      'show-ref',
      '--verify',
      '--quiet',
      `refs/heads/${branch}`,
    ]);
    return result.exitCode === 0;
  }

  async tagExists(tag: string): Promise<boolean> {
    if (!tag || tag.startsWith('-') || tag.trim() !== tag) {
      return false;
    }
    const result = await this.runGit([
      'show-ref',
      '--verify',
      '--quiet',
      `refs/tags/${tag}`,
    ]);
    return result.exitCode === 0;
  }

  async isWorkingTreeClean(): Promise<boolean> {
    const result = await this.runGit([
      'status',
      '--porcelain',
      '--untracked-files=no',
    ]);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['status', '--porcelain', '--untracked-files=no'],
          result.stderr,
          result.stdout,
        ),
      );
    }
    return result.stdout.trim().length === 0;
  }

  async hasStagedChanges(): Promise<boolean> {
    const args = ['diff', '--cached', '--quiet'];
    const result = await this.runGit(args);
    if (result.exitCode === 0) {
      return false;
    }
    if (result.exitCode === 1) {
      return true;
    }
    throw new AppError(
      'GIT_COMMAND_FAILED',
      this.formatGitFailure(args, result.stderr, result.stdout),
    );
  }

  async getBranchCommit(branch: string): Promise<string> {
    await this.ensureValidBranchName(branch);
    const result = await this.runGit([
      'rev-parse',
      '--verify',
      `refs/heads/${branch}^{commit}`,
    ]);
    if (result.exitCode !== 0) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch '${branch}' not found.`);
    }
    return result.stdout.trim();
  }

  async getBranchCommitMessages(
    baseBranch: string,
    headBranch: string,
  ): Promise<BranchCommitMessage[]> {
    await this.ensureValidBranchName(baseBranch);
    await this.ensureValidBranchName(headBranch);
    const args = [
      'log',
      '--no-merges',
      '--reverse',
      '--format=%s%x1f%b%x1e',
      `${baseBranch}..${headBranch}`,
    ];
    const result = await this.runGit(args);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(args, result.stderr, result.stdout),
      );
    }

    return result.stdout
      .split('\x1e')
      .map((record) => record.trim())
      .filter((record) => record.length > 0)
      .map((record) => {
        const separatorIdx = record.indexOf('\x1f');
        if (separatorIdx === -1) {
          return { subject: record.trim(), body: '' };
        }
        return {
          subject: record.slice(0, separatorIdx).trim(),
          body: record.slice(separatorIdx + 1).trim(),
        };
      });
  }

  async isMergeInProgress(): Promise<boolean> {
    const result = await this.runGit([
      'rev-parse',
      '--verify',
      '--quiet',
      'MERGE_HEAD',
    ]);
    return result.exitCode === 0;
  }

  async isSquashMergeInProgress(): Promise<boolean> {
    const squashMsgPath = await this.getGitPath('SQUASH_MSG');
    try {
      await access(squashMsgPath);
      return true;
    } catch {
      return false;
    }
  }

  async getConflictedFiles(): Promise<string[]> {
    const result = await this.runGit([
      'diff',
      '--name-only',
      '--diff-filter=U',
    ]);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['diff', '--name-only', '--diff-filter=U'],
          result.stderr,
          result.stdout,
        ),
      );
    }
    return result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

  async checkout(branch: string): Promise<void> {
    await this.ensureValidBranchName(branch);
    const result = await this.runGit(['checkout', branch]);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['checkout', branch],
          result.stderr,
          result.stdout,
        ),
      );
    }
  }

  async createAndCheckoutBranch(
    branch: string,
    baseBranch: string,
  ): Promise<void> {
    await this.ensureValidBranchName(branch);
    await this.ensureValidBranchName(baseBranch);
    const result = await this.runGit(['checkout', '-b', branch, baseBranch]);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['checkout', '-b', branch, baseBranch],
          result.stderr,
          result.stdout,
        ),
      );
    }
  }

  async mergeNoFf(sourceBranch: string): Promise<MergeResult> {
    await this.ensureValidBranchName(sourceBranch);
    const result = await this.runGit([
      'merge',
      '--no-ff',
      '--no-edit',
      sourceBranch,
    ]);
    if (result.exitCode === 0) {
      return { status: 'MERGED' };
    }

    const [conflictedFiles, mergeInProgress] = await Promise.all([
      this.getConflictedFiles(),
      this.isMergeInProgress(),
    ]);

    if (conflictedFiles.length > 0 || mergeInProgress) {
      return { status: 'CONFLICT', conflictedFiles };
    }

    throw new AppError(
      'GIT_COMMAND_FAILED',
      this.formatGitFailure(
        ['merge', '--no-ff', '--no-edit', sourceBranch],
        result.stderr,
        result.stdout,
      ),
    );
  }

  async mergeSquash(
    sourceBranch: string,
    commitMessage: string,
  ): Promise<MergeResult> {
    await this.ensureValidBranchName(sourceBranch);
    const mergeArgs = ['merge', '--squash', sourceBranch];
    const result = await this.runGit(mergeArgs);

    if (result.exitCode !== 0) {
      const [conflictedFiles, squashInProgress] = await Promise.all([
        this.getConflictedFiles(),
        this.isSquashMergeInProgress(),
      ]);

      if (conflictedFiles.length > 0 || squashInProgress) {
        return { status: 'CONFLICT', conflictedFiles };
      }

      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(mergeArgs, result.stderr, result.stdout),
      );
    }

    if (!(await this.hasStagedChanges())) {
      const squashMsgPath = await this.getGitPath('SQUASH_MSG');
      await rm(squashMsgPath, { force: true });
      return { status: 'MERGED' };
    }

    const commitArgs = ['commit', '-m', commitMessage];
    const commitResult = await this.runGit(commitArgs);
    if (commitResult.exitCode !== 0) {
      await this.runGit(['reset', '--merge']);
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          commitArgs,
          commitResult.stderr,
          commitResult.stdout,
        ),
      );
    }

    return { status: 'MERGED' };
  }

  async commitMerge(): Promise<void> {
    const result = await this.runGit(['commit', '--no-edit']);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['commit', '--no-edit'],
          result.stderr,
          result.stdout,
        ),
      );
    }
  }

  async commitSquashMerge(commitMessage?: string): Promise<void> {
    const args =
      commitMessage !== undefined
        ? ['commit', '-m', commitMessage]
        : ['commit', '--no-edit'];
    const result = await this.runGit(args);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(args, result.stderr, result.stdout),
      );
    }
  }

  async abortMerge(): Promise<void> {
    const result = await this.runGit(['merge', '--abort']);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['merge', '--abort'],
          result.stderr,
          result.stdout,
        ),
      );
    }
  }

  async abortSquashMerge(): Promise<void> {
    const args = ['reset', '--merge'];
    const result = await this.runGit(args);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(args, result.stderr, result.stdout),
      );
    }
  }

  async createTag(tagName: string): Promise<void> {
    this.ensureValidTagName(tagName);
    const result = await this.runGit(['tag', '--', tagName]);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['tag', '--', tagName],
          result.stderr,
          result.stdout,
        ),
      );
    }
  }

  async deleteTag(tagName: string): Promise<void> {
    this.ensureValidTagName(tagName);
    const result = await this.runGit(['tag', '-d', '--', tagName]);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(
          ['tag', '-d', '--', tagName],
          result.stderr,
          result.stdout,
        ),
      );
    }
  }

  async deleteLocalBranch(
    branch: string,
    options: { force?: boolean } = {},
  ): Promise<void> {
    await this.ensureValidBranchName(branch);
    const flag = options.force ? '-D' : '-d';
    const args = ['branch', flag, '--', branch];
    const result = await this.runGit(args);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(args, result.stderr, result.stdout),
      );
    }
  }

  async resetBranchToCommit(branch: string, sha: string): Promise<void> {
    await this.ensureValidBranchName(branch);
    const currentBranch = await this.getCurrentBranch();
    const args =
      currentBranch === branch
        ? ['reset', '--hard', sha]
        : ['branch', '-f', '--', branch, sha];
    const result = await this.runGit(args);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(args, result.stderr, result.stdout),
      );
    }
  }

  async isAncestor(
    ancestorRef: string,
    descendantRef: string,
  ): Promise<boolean> {
    await this.ensureValidBranchName(ancestorRef);
    await this.ensureValidBranchName(descendantRef);
    const args = ['merge-base', '--is-ancestor', ancestorRef, descendantRef];
    const result = await this.runGit(args);
    if (result.exitCode === 0) {
      return true;
    }
    if (result.exitCode === 1) {
      return false;
    }
    throw new AppError(
      'GIT_COMMAND_FAILED',
      this.formatGitFailure(args, result.stderr, result.stdout),
    );
  }

  async remoteExists(remote: string): Promise<boolean> {
    if (
      !remote ||
      remote.startsWith('-') ||
      remote.trim() !== remote ||
      /\s/.test(remote)
    ) {
      return false;
    }
    const result = await this.runGit(['remote', 'get-url', '--', remote]);
    return result.exitCode === 0;
  }

  async remoteBranchExists(remote: string, branch: string): Promise<boolean> {
    if (!(await this.remoteExists(remote))) {
      return false;
    }
    if (!(await this.isValidBranchName(branch))) {
      return false;
    }
    const result = await this.runGit([
      'show-ref',
      '--verify',
      '--quiet',
      `refs/remotes/${remote}/${branch}`,
    ]);
    return result.exitCode === 0;
  }

  async fetchRemote(remote: string): Promise<void> {
    this.ensureValidRemoteName(remote);
    const args = ['fetch', '--prune', '--', remote];
    const result = await this.runGit(args);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(args, result.stderr, result.stdout),
      );
    }
  }

  async pullBranchWithoutCheckout(
    remote: string,
    branch: string,
  ): Promise<void> {
    this.ensureValidRemoteName(remote);
    await this.ensureValidBranchName(branch);

    const currentBranch = await this.getCurrentBranch();
    if (currentBranch === branch) {
      await this.fetchRemote(remote);
      const mergeArgs = [
        'merge',
        '--ff-only',
        `refs/remotes/${remote}/${branch}`,
      ];
      const mergeResult = await this.runGit(mergeArgs);
      if (mergeResult.exitCode !== 0) {
        throw new AppError(
          'GIT_COMMAND_FAILED',
          this.formatGitFailure(
            mergeArgs,
            mergeResult.stderr,
            mergeResult.stdout,
          ),
        );
      }
      return;
    }

    const args = [
      'fetch',
      '--',
      remote,
      `refs/heads/${branch}:refs/heads/${branch}`,
    ];
    const result = await this.runGit(args);
    if (result.exitCode !== 0) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        this.formatGitFailure(args, result.stderr, result.stdout),
      );
    }
  }
}
