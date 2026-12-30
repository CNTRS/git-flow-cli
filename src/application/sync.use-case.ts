import { AppError } from '../domain/errors.js';
import type { FlowState, FlowStep } from '../domain/flow-state.model.js';
import { createStrategy } from '../domain/strategy/strategy.factory.js';
import {
  buildConflictResponse,
  formatPendingStateFile,
} from './finish-response.helper.js';
import type { ConfigRepositoryPort } from './ports/config.repository.port.js';
import type { GitPort } from './ports/git.port.js';
import type { StateRepositoryPort } from './ports/state.repository.port.js';
import type { ConflictResponse, SyncSuccessResponse } from './responses.js';
import { StepRunner } from './step-runner.js';

const DEFAULT_REMOTE = 'origin';

export interface SyncWorkInput {
  pull?: boolean;
  pullSource?: boolean;
}

export class SyncUseCase {
  private readonly stepRunner: StepRunner;

  constructor(
    private readonly git: GitPort,
    private readonly configRepo: ConfigRepositoryPort,
    private readonly stateRepo: StateRepositoryPort,
  ) {
    this.stepRunner = new StepRunner(git, stateRepo);
  }

  async execute(
    input: SyncWorkInput = {},
  ): Promise<SyncSuccessResponse | ConflictResponse> {
    if (!(await this.git.isGitRepo())) {
      throw new AppError(
        'NOT_A_GIT_REPO',
        'Current directory is not inside a Git repository.',
      );
    }

    const existingState = await this.stateRepo.load();
    if (existingState) {
      throw new AppError(
        'FLOW_IN_PROGRESS',
        `A '${existingState.pendingAction}' flow is already in progress.`,
        { recommendedAction: 'gfc continue --json' },
      );
    }

    const config = await this.configRepo.load();
    const strategy = createStrategy(config);

    const currentBranch = await this.git.getCurrentBranch();
    if (!currentBranch) {
      throw new AppError(
        'BRANCH_TYPE_MISMATCH',
        'Cannot sync from a detached HEAD state.',
      );
    }

    const plan = strategy.planSync(currentBranch);

    if (!(await this.git.isWorkingTreeClean())) {
      throw new AppError(
        'DIRTY_WORKING_TREE',
        'Working tree has uncommitted tracked changes. Commit or stash them before syncing a branch.',
      );
    }

    if (!(await this.git.branchExists(plan.sourceBranch))) {
      throw new AppError(
        'BRANCH_NOT_FOUND',
        `Source branch '${plan.sourceBranch}' does not exist.`,
      );
    }

    const shouldPullCurrent = Boolean(input.pull);
    const shouldPullSource = Boolean(input.pullSource);

    if (shouldPullCurrent || shouldPullSource) {
      if (!(await this.git.remoteExists(DEFAULT_REMOTE))) {
        throw new AppError(
          'GIT_COMMAND_FAILED',
          `Remote '${DEFAULT_REMOTE}' is not configured.`,
        );
      }
    }

    const workBranchSnapshot = await this.git.getBranchCommit(plan.workBranch);

    let pulledSourceBranch = false;
    if (shouldPullSource) {
      await this.git.pullBranchWithoutCheckout(
        DEFAULT_REMOTE,
        plan.sourceBranch,
      );
      pulledSourceBranch = true;
    }

    let pulledCurrentBranch = false;
    const stepsToRun: FlowStep[] = [];

    if (shouldPullCurrent) {
      await this.git.fetchRemote(DEFAULT_REMOTE);
      if (await this.git.remoteBranchExists(DEFAULT_REMOTE, plan.workBranch)) {
        pulledCurrentBranch = true;
        const remoteRef = `${DEFAULT_REMOTE}/${plan.workBranch}`;
        if (!(await this.git.isAncestor(remoteRef, plan.workBranch))) {
          stepsToRun.push({
            type: 'MERGE',
            targetBranch: plan.workBranch,
            sourceBranch: remoteRef,
          });
        }
      }
    }

    const hasCurrentPullStep = stepsToRun.length > 0;
    if (
      hasCurrentPullStep ||
      !(await this.git.isAncestor(plan.sourceBranch, plan.workBranch))
    ) {
      stepsToRun.push({
        type: 'MERGE',
        targetBranch: plan.workBranch,
        sourceBranch: plan.sourceBranch,
      });
    }

    if (stepsToRun.length === 0) {
      return {
        status: 'SUCCESS',
        exitCode: 0,
        action: 'SYNC',
        strategy: config.strategy,
        workType: plan.workType,
        sourceBranch: plan.sourceBranch,
        currentBranch: plan.workBranch,
        pulledCurrentBranch,
        pulledSourceBranch,
        upToDate: true,
        message: `Branch '${plan.workBranch}' is already up to date with '${plan.sourceBranch}'.`,
      };
    }

    const initialState: FlowState = {
      version: 1,
      pendingAction: 'SYNC',
      strategy: config.strategy,
      workBranch: plan.workBranch,
      originalBranch: currentBranch,
      sourceBranch: plan.sourceBranch,
      operation: 'MERGE',
      snapshots: {
        [plan.workBranch]: workBranchSnapshot,
      },
      completedSteps: [],
      remainingSteps: stepsToRun,
    };

    const result = await this.stepRunner.execute(initialState);
    if (result.status === 'CONFLICT') {
      const pendingStateFile = await formatPendingStateFile(
        this.git,
        result.statePath,
      );
      return buildConflictResponse(
        result.state,
        pendingStateFile,
        result.conflictedFiles,
        result.conflictTargetBranch,
        result.conflictSourceBranch,
      );
    }

    return {
      status: 'SUCCESS',
      exitCode: 0,
      action: 'SYNC',
      strategy: config.strategy,
      workType: plan.workType,
      sourceBranch: plan.sourceBranch,
      currentBranch: result.currentBranch,
      pulledCurrentBranch,
      pulledSourceBranch,
      upToDate: false,
      message: `Synced '${result.currentBranch}' with changes from '${plan.sourceBranch}'.`,
    };
  }
}
