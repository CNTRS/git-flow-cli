import { AppError } from '../domain/errors.js';
import type { FlowState } from '../domain/flow-state.model.js';
import {
  buildConflictResponse,
  buildFinishSuccessResponse,
  formatPendingStateFile,
} from './finish-response.helper.js';
import type { GitPort } from './ports/git.port.js';
import type { StateRepositoryPort } from './ports/state.repository.port.js';
import type { ConflictResponse, FinishSuccessResponse } from './responses.js';
import { StepRunner } from './step-runner.js';

export class ContinueUseCase {
  private readonly stepRunner: StepRunner;

  constructor(
    private readonly git: GitPort,
    private readonly stateRepo: StateRepositoryPort,
  ) {
    this.stepRunner = new StepRunner(git, stateRepo);
  }

  async execute(): Promise<FinishSuccessResponse | ConflictResponse> {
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
        'There is no pending flow to continue.',
      );
    }

    const { pauseReason, ...baseState } = state;
    let nextState: FlowState = baseState;
    const currentStep = state.remainingSteps[0];

    if (pauseReason !== 'ERROR' && currentStep?.type === 'MERGE') {
      if (state.operation === 'SQUASH') {
        const squashInProgress = await this.git.isSquashMergeInProgress();

        if (squashInProgress) {
          const conflictedFiles = await this.git.getConflictedFiles();
          if (conflictedFiles.length > 0) {
            const statePath = await this.stateRepo.getStatePath();
            const pendingStateFile = await formatPendingStateFile(
              this.git,
              statePath,
            );
            return buildConflictResponse(
              state,
              pendingStateFile,
              conflictedFiles,
              currentStep.targetBranch,
              currentStep.sourceBranch,
            );
          }

          if (!(await this.git.hasStagedChanges())) {
            const snapshotSha = state.snapshots[currentStep.targetBranch];
            const currentSha = await this.git.getBranchCommit(
              currentStep.targetBranch,
            );
            if (!snapshotSha || currentSha === snapshotSha) {
              throw new AppError(
                'STALE_FLOW_STATE',
                `Pending squash flow into '${currentStep.targetBranch}' has no staged changes to commit (it may have been reset manually).`,
                { recommendedAction: 'gfc abort --json' },
              );
            }
          } else {
            await this.git.commitSquashMerge(state.commitMessage);
          }
        } else {
          const snapshotSha = state.snapshots[currentStep.targetBranch];
          const currentSha = await this.git.getBranchCommit(
            currentStep.targetBranch,
          );

          if (!snapshotSha || currentSha === snapshotSha) {
            throw new AppError(
              'STALE_FLOW_STATE',
              `Pending flow state is stale: squash merge into '${currentStep.targetBranch}' is neither in progress nor committed.`,
              { recommendedAction: 'gfc abort --json' },
            );
          }
        }
      } else {
        const mergeInProgress = await this.git.isMergeInProgress();

        if (mergeInProgress) {
          const conflictedFiles = await this.git.getConflictedFiles();
          if (conflictedFiles.length > 0) {
            const statePath = await this.stateRepo.getStatePath();
            const pendingStateFile = await formatPendingStateFile(
              this.git,
              statePath,
            );
            return buildConflictResponse(
              state,
              pendingStateFile,
              conflictedFiles,
              currentStep.targetBranch,
              currentStep.sourceBranch,
            );
          }

          await this.git.commitMerge();
        } else {
          const snapshotSha = state.snapshots[currentStep.targetBranch];
          const currentSha = await this.git.getBranchCommit(
            currentStep.targetBranch,
          );

          if (!snapshotSha || currentSha === snapshotSha) {
            throw new AppError(
              'STALE_FLOW_STATE',
              `Pending flow state is stale: merge into '${currentStep.targetBranch}' is neither in progress nor committed.`,
              { recommendedAction: 'gfc abort --json' },
            );
          }
        }
      }

      nextState = {
        ...baseState,
        completedSteps: [...baseState.completedSteps, currentStep],
        remainingSteps: baseState.remainingSteps.slice(1),
      };
    }

    const result = await this.stepRunner.execute(nextState);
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
