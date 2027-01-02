import type { WorkType } from '../domain/config.model.js';
import { AppError } from '../domain/errors.js';
import type { FlowState } from '../domain/flow-state.model.js';
import { createStrategy } from '../domain/strategy/strategy.factory.js';
import {
  buildConflictResponse,
  buildFinishSuccessResponse,
  formatPendingStateFile,
} from './finish-response.helper.js';
import type { ConfigRepositoryPort } from './ports/config.repository.port.js';
import type { GitPort } from './ports/git.port.js';
import type { StateRepositoryPort } from './ports/state.repository.port.js';
import type { ConflictResponse, FinishSuccessResponse } from './responses.js';
import { buildDefaultSquashCommitMessage } from './squash-message.helper.js';
import { StepRunner } from './step-runner.js';

export interface FinishWorkInput {
  workType: WorkType;
  keepBranch?: boolean;
  squash?: boolean;
  message?: string;
}

export class FinishWorkUseCase {
  private readonly stepRunner: StepRunner;

  constructor(
    private readonly git: GitPort,
    private readonly configRepo: ConfigRepositoryPort,
    private readonly stateRepo: StateRepositoryPort,
  ) {
    this.stepRunner = new StepRunner(git, stateRepo);
  }

  async execute(
    input: FinishWorkInput,
  ): Promise<FinishSuccessResponse | ConflictResponse> {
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
        `Cannot finish '${input.workType}' from a detached HEAD state.`,
      );
    }

    const plan = strategy.planFinish(input.workType, currentBranch, {
      ...(input.keepBranch !== undefined
        ? { keepBranch: input.keepBranch }
        : {}),
      ...(input.squash !== undefined ? { squash: input.squash } : {}),
      ...(input.message !== undefined ? { message: input.message } : {}),
    });

    if (!(await this.git.isWorkingTreeClean())) {
      throw new AppError(
        'DIRTY_WORKING_TREE',
        'Working tree has uncommitted tracked changes. Commit or stash them before finishing a branch.',
      );
    }

    const snapshots: Record<string, string> = {};
    for (const targetBranch of plan.targetBranches) {
      if (!(await this.git.branchExists(targetBranch))) {
        throw new AppError(
          'BRANCH_NOT_FOUND',
          `Target branch '${targetBranch}' does not exist.`,
        );
      }
      snapshots[targetBranch] = await this.git.getBranchCommit(targetBranch);
    }

    if (plan.tagName && (await this.git.tagExists(plan.tagName))) {
      throw new AppError(
        'GIT_COMMAND_FAILED',
        `Tag '${plan.tagName}' already exists.`,
      );
    }

    let commitMessage: string | undefined;
    if (plan.operation === 'SQUASH') {
      if (input.message !== undefined) {
        commitMessage = input.message.trim();
      } else {
        const commits = await this.git.getBranchCommitMessages(
          plan.finalBranch,
          plan.workBranch,
        );
        commitMessage = buildDefaultSquashCommitMessage(
          plan.workBranch,
          plan.finalBranch,
          commits,
        );
      }
    }

    const initialState: FlowState = {
      version: 1,
      pendingAction: plan.pendingAction,
      strategy: config.strategy,
      workBranch: plan.workBranch,
      originalBranch: currentBranch,
      operation: plan.operation,
      ...(commitMessage ? { commitMessage } : {}),
      ...(plan.tagName ? { tagName: plan.tagName } : {}),
      snapshots,
      completedSteps: [],
      remainingSteps: plan.steps,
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

    return buildFinishSuccessResponse(result);
  }
}
