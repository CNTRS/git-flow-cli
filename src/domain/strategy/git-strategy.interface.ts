import type { StrategyType, WorkType } from '../config.model.js';
import type { FlowStep, PendingAction } from '../flow-state.model.js';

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
  tagName?: string;
  steps: FlowStep[];
}

export interface FinishOptions {
  keepBranch?: boolean;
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
