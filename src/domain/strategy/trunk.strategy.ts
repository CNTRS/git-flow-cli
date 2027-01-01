import type { TrunkConfig, WorkType } from '../config.model.js';
import { AppError } from '../errors.js';
import type { FlowStep } from '../flow-state.model.js';
import {
  type FinishOptions,
  type FinishPlan,
  type GitStrategy,
  type StartPlan,
  type SyncPlan,
  validateFinishMessageOption,
} from './git-strategy.interface.js';

export class TrunkStrategy implements GitStrategy {
  readonly name = 'trunk' as const;

  constructor(private readonly config: TrunkConfig) {}

  detectWorkType(branchName: string): WorkType | null {
    if (branchName.startsWith(this.config.prefixes.feature)) {
      return 'feature';
    }
    if (branchName.startsWith(this.config.prefixes.hotfix)) {
      return 'hotfix';
    }
    return null;
  }

  planStart(workType: WorkType, name: string): StartPlan {
    if (workType === 'release') {
      throw new AppError(
        'UNSUPPORTED_WORK_TYPE',
        "Work type 'release' is not supported by strategy 'trunk'.",
      );
    }

    const prefix =
      workType === 'feature'
        ? this.config.prefixes.feature
        : this.config.prefixes.hotfix;

    return {
      workType,
      baseBranch: this.config.mainBranch,
      branchName: `${prefix}${name}`,
    };
  }

  planFinish(
    workType: WorkType,
    currentBranch: string,
    options: FinishOptions = {},
  ): FinishPlan {
    if (workType === 'release') {
      throw new AppError(
        'UNSUPPORTED_WORK_TYPE',
        "Work type 'release' is not supported by strategy 'trunk'.",
      );
    }

    const detected = this.detectWorkType(currentBranch);
    if (detected !== workType) {
      throw new AppError(
        'BRANCH_TYPE_MISMATCH',
        `Current branch '${currentBranch}' is not a '${workType}' branch.`,
        detected
          ? { recommendedAction: `gfc ${detected} finish --json` }
          : undefined,
      );
    }

    const operation =
      (options.squash ?? this.config.squashOnFinish) ? 'SQUASH' : 'MERGE';
    validateFinishMessageOption(workType, operation, options.message);

    const shouldDelete =
      this.config.deleteBranchOnFinish && !options.keepBranch;
    const steps: FlowStep[] = [
      { type: 'MERGE', targetBranch: this.config.mainBranch },
    ];
    if (shouldDelete) {
      steps.push({ type: 'DELETE_LOCAL_BRANCH', branch: currentBranch });
    }

    return {
      pendingAction:
        workType === 'feature' ? 'FEATURE_FINISH' : 'HOTFIX_FINISH',
      workType,
      workBranch: currentBranch,
      targetBranches: [this.config.mainBranch],
      finalBranch: this.config.mainBranch,
      operation,
      steps,
    };
  }

  planSync(currentBranch: string): SyncPlan {
    const workType = this.detectWorkType(currentBranch);
    if (!workType) {
      throw new AppError(
        'BRANCH_TYPE_MISMATCH',
        `Current branch '${currentBranch}' is not an active work branch for strategy 'trunk'.`,
      );
    }

    const sourceBranch = this.config.mainBranch;
    return {
      pendingAction: 'SYNC',
      workType,
      workBranch: currentBranch,
      sourceBranch,
      steps: [
        {
          type: 'MERGE',
          targetBranch: currentBranch,
          sourceBranch,
        },
      ],
    };
  }
}
