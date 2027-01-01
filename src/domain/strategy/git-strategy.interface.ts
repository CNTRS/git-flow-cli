import type { StrategyType, WorkType } from '../config.model.js';
import { AppError } from '../errors.js';
import type {
  FlowOperation,
  FlowStep,
  PendingAction,
} from '../flow-state.model.js';

export interface StartPlan {
  workType: WorkType;
  baseBranch: string;
  branchName: string;
}

export interface FinishPlan {
  pendingAction: PendingAction;
  workType: WorkType;
  workBranch: string;
  targetBranches: string[];
  finalBranch: string;
  operation: 'MERGE' | 'SQUASH';
  tagName?: string;
  steps: FlowStep[];
}

export interface FinishOptions {
  keepBranch?: boolean;
  squash?: boolean;
  message?: string;
}

export function validateFinishMessageOption(
  workType: WorkType,
  operation: FlowOperation,
  message?: string,
): void {
  if (message === undefined) {
    return;
  }
  if (operation !== 'SQUASH') {
    throw new AppError(
      'MISSING_REQUIRED_ARGUMENT',
      "Flag '--message' is only supported when finishing with squash. Pass '--squash' or enable 'squashOnFinish' in .gfc.json.",
      { recommendedAction: `gfc ${workType} finish --squash --json` },
    );
  }
  if (message.trim().length === 0) {
    throw new AppError(
      'MISSING_REQUIRED_ARGUMENT',
      "Commit message passed via '--message' cannot be empty.",
    );
  }
}

export interface SyncPlan {
  pendingAction: 'SYNC';
  workType: WorkType;
  workBranch: string;
  sourceBranch: string;
  steps: FlowStep[];
}

export interface GitStrategy {
  readonly name: StrategyType;
  detectWorkType(branchName: string): WorkType | null;
  planStart(workType: WorkType, name: string): StartPlan;
  planFinish(
    workType: WorkType,
    currentBranch: string,
    options?: FinishOptions,
  ): FinishPlan;
  planSync(currentBranch: string): SyncPlan;
}
