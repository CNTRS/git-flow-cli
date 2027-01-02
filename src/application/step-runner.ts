import { AppError } from '../domain/errors.js';
import type { FlowState, FlowStep } from '../domain/flow-state.model.js';
import type { GitPort } from './ports/git.port.js';
import type { StateRepositoryPort } from './ports/state.repository.port.js';

export type StepRunnerResult =
  | {
      status: 'SUCCESS';
      state: FlowState;
      currentBranch: string;
      deletedBranch?: string;
      createdTag?: string;
    }
  | {
      status: 'CONFLICT';
      state: FlowState;
      statePath: string;
      conflictedFiles: string[];
      conflictTargetBranch: string;
      conflictSourceBranch?: string;
    };

export class StepRunner {
  constructor(
    private readonly git: GitPort,
    private readonly stateRepo: StateRepositoryPort,
  ) {}

  private async prepareAndVerifyBranchDeletion(
    state: FlowState,
    completedSteps: FlowStep[],
    branch: string,
  ): Promise<void> {
    const integratedTargets = [
      ...new Set(
        completedSteps
          .filter(
            (step): step is Extract<FlowStep, { type: 'MERGE' }> =>
              step.type === 'MERGE' &&
              (step.sourceBranch ?? state.workBranch) === branch,
          )
          .map((step) => step.targetBranch),
      ),
    ];

    let currentBranch = await this.git.getCurrentBranch();
    if (currentBranch === branch && integratedTargets.length > 0) {
      const lastTarget = integratedTargets[integratedTargets.length - 1]!;
      await this.git.checkout(lastTarget);
      currentBranch = lastTarget;
    }

    if (state.operation !== 'SQUASH') {
      const targetsToCheck =
        integratedTargets.length > 0
          ? integratedTargets
          : currentBranch && currentBranch !== branch
            ? [currentBranch]
            : [];

      if (targetsToCheck.length === 0) {
        throw new AppError(
          'GIT_COMMAND_FAILED',
          `Cannot delete local branch '${branch}': no target branch available to verify merge ancestry.`,
        );
      }

      for (const targetBranch of targetsToCheck) {
        if (!(await this.git.isAncestor(branch, targetBranch))) {
          throw new AppError(
            'GIT_COMMAND_FAILED',
            `Cannot delete local branch '${branch}': it is not fully merged into '${targetBranch}'.`,
          );
        }
      }
    }

    await this.git.deleteLocalBranch(branch, { force: true });
  }

  async execute(initialState: FlowState): Promise<StepRunnerResult> {
    const { pauseReason: _initialPauseReason, ...baseState } = initialState;
    const completedSteps: FlowStep[] = [...initialState.completedSteps];
    const remainingSteps: FlowStep[] = [...initialState.remainingSteps];

    while (remainingSteps.length > 0) {
      const step = remainingSteps[0];
      if (!step) {
        break;
      }

      try {
        if (step.type === 'MERGE') {
          const previousBranch = await this.git.getCurrentBranch();
          if (previousBranch !== step.targetBranch) {
            await this.git.checkout(step.targetBranch);
          }

          const sourceRef = step.sourceBranch ?? baseState.workBranch;

          if (baseState.operation === 'SQUASH') {
            const commitMessage =
              baseState.commitMessage ??
              `Squash merge branch '${sourceRef}' into '${step.targetBranch}'`;
            let mergeResult;
            try {
              mergeResult = await this.git.mergeSquash(
                sourceRef,
                commitMessage,
              );
            } catch (error) {
              if (
                completedSteps.length === 0 &&
                previousBranch &&
                previousBranch !== step.targetBranch &&
                !(await this.git.isSquashMergeInProgress())
              ) {
                await this.git.checkout(previousBranch);
              }
              throw error;
            }

            if (mergeResult.status === 'CONFLICT') {
              const updatedState: FlowState = {
                ...baseState,
                pauseReason: 'CONFLICT',
                completedSteps,
                remainingSteps,
              };
              const statePath = await this.stateRepo.save(updatedState);
              return {
                status: 'CONFLICT',
                state: updatedState,
                statePath,
                conflictedFiles: mergeResult.conflictedFiles,
                conflictTargetBranch: step.targetBranch,
              };
            }
          } else {
            const alreadyAncestor =
              step.sourceBranch !== undefined &&
              (await this.git.isAncestor(sourceRef, step.targetBranch));

            if (!alreadyAncestor) {
              let mergeResult;
              try {
                mergeResult = await this.git.mergeNoFf(sourceRef);
              } catch (error) {
                if (
                  completedSteps.length === 0 &&
                  previousBranch &&
                  previousBranch !== step.targetBranch &&
                  !(await this.git.isMergeInProgress())
                ) {
                  await this.git.checkout(previousBranch);
                }
                throw error;
              }

              if (mergeResult.status === 'CONFLICT') {
                const updatedState: FlowState = {
                  ...baseState,
                  pauseReason: 'CONFLICT',
                  completedSteps,
                  remainingSteps,
                };
                const statePath = await this.stateRepo.save(updatedState);
                return {
                  status: 'CONFLICT',
                  state: updatedState,
                  statePath,
                  conflictedFiles: mergeResult.conflictedFiles,
                  conflictTargetBranch: step.targetBranch,
                  ...(step.sourceBranch
                    ? { conflictSourceBranch: step.sourceBranch }
                    : {}),
                };
              }
            }
          }
        } else if (step.type === 'CREATE_TAG') {
          await this.git.createTag(step.tagName);
        } else if (step.type === 'DELETE_LOCAL_BRANCH') {
          await this.prepareAndVerifyBranchDeletion(
            baseState,
            completedSteps,
            step.branch,
          );
        }
      } catch (error) {
        if (completedSteps.length > 0) {
          const [mergeInProgress, squashInProgress] = await Promise.all([
            this.git.isMergeInProgress(),
            this.git.isSquashMergeInProgress(),
          ]);

          if (!mergeInProgress && !squashInProgress) {
            const pausedState: FlowState = {
              ...baseState,
              pauseReason: 'ERROR',
              completedSteps,
              remainingSteps,
            };
            await this.stateRepo.save(pausedState);

            if (
              error instanceof AppError &&
              error.recommendedAction === undefined
            ) {
              throw new AppError(error.code, error.message, {
                recommendedAction: 'gfc continue --json',
                cause: error,
              });
            }
          }
        }

        throw error;
      }

      remainingSteps.shift();
      completedSteps.push(step);
    }

    await this.stateRepo.delete();

    const finalState: FlowState = {
      ...baseState,
      completedSteps,
      remainingSteps: [],
    };
    const deletedStep = completedSteps.find(
      (step): step is Extract<FlowStep, { type: 'DELETE_LOCAL_BRANCH' }> =>
        step.type === 'DELETE_LOCAL_BRANCH',
    );
    const tagStep = completedSteps.find(
      (step): step is Extract<FlowStep, { type: 'CREATE_TAG' }> =>
        step.type === 'CREATE_TAG',
    );
    const currentBranch =
      (await this.git.getCurrentBranch()) ?? baseState.originalBranch;

    return {
      status: 'SUCCESS',
      state: finalState,
      currentBranch,
      ...(deletedStep ? { deletedBranch: deletedStep.branch } : {}),
      ...(tagStep ? { createdTag: tagStep.tagName } : {}),
    };
  }
}
