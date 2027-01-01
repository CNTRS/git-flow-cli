import type { GitflowConfig, WorkType } from '../config.model.js';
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

export class GitflowStrategy implements GitStrategy {
  readonly name = 'gitflow' as const;

  constructor(private readonly config: GitflowConfig) {}

  detectWorkType(branchName: string): WorkType | null {
    if (branchName.startsWith(this.config.prefixes.feature)) {
      return 'feature';
    }
    if (branchName.startsWith(this.config.prefixes.hotfix)) {
      return 'hotfix';
    }
    if (branchName.startsWith(this.config.prefixes.release)) {
      return 'release';
    }
    return null;
  }

  planStart(workType: WorkType, name: string): StartPlan {
    if (workType === 'feature') {
      return {
        workType,
        baseBranch: this.config.developBranch,
        branchName: `${this.config.prefixes.feature}${name}`,
      };
    }

    if (workType === 'release') {
      return {
        workType,
        baseBranch: this.config.developBranch,
        branchName: `${this.config.prefixes.release}${name}`,
      };
    }

    return {
      workType,
      baseBranch: this.config.mainBranch,
      branchName: `${this.config.prefixes.hotfix}${name}`,
    };
  }

  planFinish(
    workType: WorkType,
    currentBranch: string,
    options: FinishOptions = {},
  ): FinishPlan {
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

    const shouldDelete =
      this.config.deleteBranchOnFinish && !options.keepBranch;

    if (workType === 'feature') {
      const operation =
        (options.squash ?? this.config.squashOnFinish) ? 'SQUASH' : 'MERGE';
      validateFinishMessageOption(workType, operation, options.message);

      const steps: FlowStep[] = [
        { type: 'MERGE', targetBranch: this.config.developBranch },
      ];
      if (shouldDelete) {
        steps.push({ type: 'DELETE_LOCAL_BRANCH', branch: currentBranch });
      }
      return {
        pendingAction: 'FEATURE_FINISH',
        workType,
        workBranch: currentBranch,
        targetBranches: [this.config.developBranch],
        finalBranch: this.config.developBranch,
        operation,
        steps,
      };
    }

    if (options.squash === true) {
      throw new AppError(
        'UNSUPPORTED_WORK_TYPE',
        `Squash finish is not supported for '${workType}' branches in strategy 'gitflow' because dual-branch merges into '${this.config.mainBranch}' and '${this.config.developBranch}' require merge ancestry.`,
        { recommendedAction: `gfc ${workType} finish --json` },
      );
    }
    validateFinishMessageOption(workType, 'MERGE', options.message);

    const prefix =
      workType === 'release'
        ? this.config.prefixes.release
        : this.config.prefixes.hotfix;
    const version = currentBranch.slice(prefix.length);
    const tagName = `${this.config.versionTagPrefix}${version}`;

    const steps: FlowStep[] = [
      { type: 'MERGE', targetBranch: this.config.mainBranch },
      { type: 'CREATE_TAG', tagName },
      { type: 'MERGE', targetBranch: this.config.developBranch },
    ];
    if (shouldDelete) {
      steps.push({ type: 'DELETE_LOCAL_BRANCH', branch: currentBranch });
    }

    return {
      pendingAction:
        workType === 'release' ? 'RELEASE_FINISH' : 'HOTFIX_FINISH',
      workType,
      workBranch: currentBranch,
      targetBranches: [this.config.mainBranch, this.config.developBranch],
      finalBranch: this.config.developBranch,
      operation: 'MERGE',
      tagName,
      steps,
    };
  }

  planSync(currentBranch: string): SyncPlan {
    const workType = this.detectWorkType(currentBranch);
    if (!workType) {
      throw new AppError(
        'BRANCH_TYPE_MISMATCH',
        `Current branch '${currentBranch}' is not an active work branch for strategy 'gitflow'.`,
      );
    }

    const sourceBranch =
      workType === 'feature'
        ? this.config.developBranch
        : this.config.mainBranch;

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
