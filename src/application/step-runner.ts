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

  async execute(initialState: FlowState): Promise<StepRunnerResult> {
    const completedSteps: FlowStep[] = [...initialState.completedSteps];
    const remainingSteps: FlowStep[] = [...initialState.remainingSteps];

    while (remainingSteps.length > 0) {
      const step = remainingSteps[0];
      if (!step) {
        break;
      }

      if (step.type === 'MERGE') {
        const previousBranch = await this.git.getCurrentBranch();
        if (previousBranch !== step.targetBranch) {
          await this.git.checkout(step.targetBranch);
        }

        const sourceRef = step.sourceBranch ?? initialState.workBranch;

        if (initialState.operation === 'SQUASH') {
          const commitMessage =
            initialState.commitMessage ??
            `Squash merge branch '${sourceRef}' into '${step.targetBranch}'`;
          let mergeResult;
          try {
            mergeResult = await this.git.mergeSquash(sourceRef, commitMessage);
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
              ...initialState,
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
                ...initialState,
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
        if (initialState.operation === 'SQUASH') {
          await this.git.deleteLocalBranch(step.branch, { force: true });
        } else {
          await this.git.deleteLocalBranch(step.branch);
        }
      }

      remainingSteps.shift();
      completedSteps.push(step);
    }

    await this.stateRepo.delete();

    const finalState: FlowState = {
      ...initialState,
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
      (await this.git.getCurrentBranch()) ?? initialState.originalBranch;

    return {
      status: 'SUCCESS',
      state: finalState,
      currentBranch,
      ...(deletedStep ? { deletedBranch: deletedStep.branch } : {}),
      ...(tagStep ? { createdTag: tagStep.tagName } : {}),
    };
  }
}
