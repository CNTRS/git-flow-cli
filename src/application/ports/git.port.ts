export type MergeResult =
  | { status: 'MERGED' }
  | { status: 'CONFLICT'; conflictedFiles: string[] };

export interface GitPort {
  isGitRepo(): Promise<boolean>;
  getRepoRoot(): Promise<string>;
  getGitPath(relativePath: string): Promise<string>;
  getCurrentBranch(): Promise<string | null>;
  isValidBranchName(name: string): Promise<boolean>;
  branchExists(branch: string): Promise<boolean>;
  tagExists(tag: string): Promise<boolean>;
  isWorkingTreeClean(): Promise<boolean>;
  getBranchCommit(branch: string): Promise<string>;
  isMergeInProgress(): Promise<boolean>;
  getConflictedFiles(): Promise<string[]>;
  checkout(branch: string): Promise<void>;
  createAndCheckoutBranch(branch: string, baseBranch: string): Promise<void>;
  mergeNoFf(sourceBranch: string): Promise<MergeResult>;
  commitMerge(): Promise<void>;
  abortMerge(): Promise<void>;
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
