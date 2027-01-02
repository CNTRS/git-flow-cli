import type { GfcConfig, WorkType } from '../domain/config.model.js';
import { AppError } from '../domain/errors.js';
import { type FlowState, formatFlowStep } from '../domain/flow-state.model.js';
import { createStrategy } from '../domain/strategy/strategy.factory.js';
import type { ConfigRepositoryPort } from './ports/config.repository.port.js';
import type { GitPort } from './ports/git.port.js';
import type { StateRepositoryPort } from './ports/state.repository.port.js';
import type { StatusResponse } from './responses.js';

function detectWorkTypeFromPrefixes(
  config: GfcConfig,
  branch: string,
): WorkType | null {
  try {
    return createStrategy(config).detectWorkType(branch);
  } catch {
    if (branch.startsWith(config.prefixes.feature)) {
      return 'feature';
    }
    if (branch.startsWith(config.prefixes.hotfix)) {
      return 'hotfix';
    }
    if (
      'release' in config.prefixes &&
      branch.startsWith(config.prefixes.release)
    ) {
      return 'release';
    }
    return null;
  }
}

export class StatusUseCase {
  constructor(
    private readonly git: GitPort,
    private readonly configRepo: ConfigRepositoryPort,
    private readonly stateRepo: StateRepositoryPort,
  ) {}

  private async isStaleFlow(pendingFlow: FlowState): Promise<boolean> {
    if (pendingFlow.pauseReason === 'ERROR') {
      return false;
    }

    const nextStep = pendingFlow.remainingSteps[0];
    if (nextStep?.type !== 'MERGE') {
      return false;
    }

    if (pendingFlow.operation === 'SQUASH') {
      if (await this.git.isSquashMergeInProgress()) {
        const [conflictedFiles, staged] = await Promise.all([
          this.git.getConflictedFiles(),
          this.git.hasStagedChanges(),
        ]);
        if (conflictedFiles.length > 0 || staged) {
          return false;
        }
      }
    } else if (await this.git.isMergeInProgress()) {
      return false;
    }

    const snapshotSha = pendingFlow.snapshots[nextStep.targetBranch];
    if (!snapshotSha) {
      return true;
    }

    const currentSha = await this.git.getBranchCommit(nextStep.targetBranch);
    return currentSha === snapshotSha;
  }

  async execute(): Promise<StatusResponse> {
    if (!(await this.git.isGitRepo())) {
      throw new AppError(
        'NOT_A_GIT_REPO',
        'Current directory is not inside a Git repository.',
      );
    }

    const [currentBranch, isClean, initialized] = await Promise.all([
      this.git.getCurrentBranch(),
      this.git.isWorkingTreeClean(),
      this.configRepo.exists(),
    ]);

    const config = initialized ? await this.configRepo.load() : null;
    const pendingFlow = await this.stateRepo.load();
    const staleFlow = pendingFlow ? await this.isStaleFlow(pendingFlow) : false;

    const workType =
      config && currentBranch
        ? detectWorkTypeFromPrefixes(config, currentBranch)
        : null;

    let recommendedAction: string | null = null;
    if (!initialized) {
      recommendedAction = 'gfc init --strategy trunk --json';
    } else if (staleFlow) {
      recommendedAction = 'gfc abort --json';
    } else if (pendingFlow) {
      recommendedAction = 'gfc continue --json';
    } else if (workType) {
      recommendedAction = `gfc ${workType} finish --json`;
    }

    return {
      status: 'SUCCESS',
      exitCode: 0,
      action: 'STATUS',
      initialized,
      strategy: config ? config.strategy : null,
      currentBranch,
      workType,
      isDirty: !isClean,
      pendingFlow: pendingFlow
        ? {
            action: pendingFlow.pendingAction,
            workBranch: pendingFlow.workBranch,
            completedSteps: pendingFlow.completedSteps.map((step) =>
              formatFlowStep(step, pendingFlow.operation),
            ),
            remainingSteps: pendingFlow.remainingSteps.map((step) =>
              formatFlowStep(step, pendingFlow.operation),
            ),
          }
        : null,
      staleFlow,
      recommendedAction,
    };
  }
}
