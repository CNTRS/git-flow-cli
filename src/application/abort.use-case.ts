import { AppError } from '../domain/errors.js';
import type { GitPort } from './ports/git.port.js';
import type { StateRepositoryPort } from './ports/state.repository.port.js';
import type { AbortResponse } from './responses.js';

export class AbortUseCase {
  constructor(
    private readonly git: GitPort,
    private readonly stateRepo: StateRepositoryPort,
  ) {}

  async execute(): Promise<AbortResponse> {
    if (!(await this.git.isGitRepo())) {
      throw new AppError(
        'NOT_A_GIT_REPO',
        'Current directory is not inside a Git repository.',
      );
    }

    const state = await this.stateRepo.load();
    if (!state) {
      throw new AppError(
        'NO_FLOW_IN_PROGRESS',
        'There is no pending flow to abort.',
      );
    }

    if (await this.git.isMergeInProgress()) {
      await this.git.abortMerge();
    } else if (await this.git.isSquashMergeInProgress()) {
      await this.git.abortSquashMerge();
    }

    const restoredBranches: string[] = [];
    for (const [branch, sha] of Object.entries(state.snapshots)) {
      if (await this.git.branchExists(branch)) {
        await this.git.resetBranchToCommit(branch, sha);
        restoredBranches.push(branch);
      }
    }

    let removedTag: string | undefined;
    const tagWasCreated =
      state.tagName !== undefined &&
      state.completedSteps.some(
        (step) => step.type === 'CREATE_TAG' && step.tagName === state.tagName,
      );
    if (
      tagWasCreated &&
      state.tagName &&
      (await this.git.tagExists(state.tagName))
    ) {
      await this.git.deleteTag(state.tagName);
      removedTag = state.tagName;
    }

    const currentBranch = await this.git.getCurrentBranch();
    if (
      currentBranch !== state.originalBranch &&
      (await this.git.branchExists(state.originalBranch))
    ) {
      await this.git.checkout(state.originalBranch);
    }

    await this.stateRepo.delete();

    const finalBranch = await this.git.getCurrentBranch();

    return {
      status: 'SUCCESS',
      exitCode: 0,
      action: 'ABORT',
      abortedAction: state.pendingAction,
      currentBranch: finalBranch,
      restoredBranches,
      ...(removedTag ? { removedTag } : {}),
      message: `Aborted '${state.pendingAction}' and restored repository to its previous state.`,
    };
  }
}
