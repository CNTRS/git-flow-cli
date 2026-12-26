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
        await this.git.checkout(step.targetBranch);
        const mergeResult = await this.git.mergeNoFf(initialState.workBranch);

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
      } else if (step.type === 'CREATE_TAG') {
        await this.git.createTag(step.tagName);
      } else if (step.type === 'DELETE_LOCAL_BRANCH') {
        await this.git.deleteLocalBranch(step.branch);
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
