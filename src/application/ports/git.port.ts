export type MergeResult =
  | { status: 'MERGED' }
  | { status: 'CONFLICT'; conflictedFiles: string[] };

export interface BranchCommitMessage {
  subject: string;
  body: string;
}

export interface GitPort {
  isGitRepo(): Promise<boolean>;
  getRepoRoot(): Promise<string>;
  getGitPath(relativePath: string): Promise<string>;
  getCurrentBranch(): Promise<string | null>;
  isValidBranchName(name: string): Promise<boolean>;
  branchExists(branch: string): Promise<boolean>;
  tagExists(tag: string): Promise<boolean>;
  isWorkingTreeClean(): Promise<boolean>;
  hasStagedChanges(): Promise<boolean>;
  getBranchCommit(branch: string): Promise<string>;
  getBranchCommitMessages(
    baseBranch: string,
    headBranch: string,
  ): Promise<BranchCommitMessage[]>;
  isMergeInProgress(): Promise<boolean>;
  isSquashMergeInProgress(): Promise<boolean>;
  getConflictedFiles(): Promise<string[]>;
  checkout(branch: string): Promise<void>;
  createAndCheckoutBranch(branch: string, baseBranch: string): Promise<void>;
  mergeNoFf(sourceBranch: string): Promise<MergeResult>;
  mergeSquash(
    sourceBranch: string,
    commitMessage: string,
  ): Promise<MergeResult>;
  commitMerge(): Promise<void>;
  commitSquashMerge(commitMessage?: string): Promise<void>;
  abortMerge(): Promise<void>;
  abortSquashMerge(): Promise<void>;
  createTag(tagName: string): Promise<void>;
  deleteTag(tagName: string): Promise<void>;
  deleteLocalBranch(
    branch: string,
    options?: { force?: boolean },
  ): Promise<void>;
  resetBranchToCommit(branch: string, sha: string): Promise<void>;
  isAncestor(ancestorRef: string, descendantRef: string): Promise<boolean>;
  remoteExists(remote: string): Promise<boolean>;
  remoteBranchExists(remote: string, branch: string): Promise<boolean>;
  fetchRemote(remote: string): Promise<void>;
  pullBranchWithoutCheckout(remote: string, branch: string): Promise<void>;
}
